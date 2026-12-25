// Android-side relay client. Connects to the Windows app's LAN WebSocket server
// and streams chat completions back. Used when the phone either has no WebGPU or
// the user chooses to use the more powerful models running on the laptop.
import type { ChatCompletionMessageParam } from "@mlc-ai/web-llm";
import type { GenerateOptions, GenerateCallbacks } from "./webllm";

export type RelayStatus = "idle" | "connecting" | "connected" | "error" | "closed";

export interface ParsedConnection {
  ip: string;
  port: number;
  token: string;
}

/** Parse the QR payload produced by the Windows app. */
export function parseConnection(raw: string): ParsedConnection | null {
  const text = raw.trim();
  try {
    if (text.startsWith("myllm://")) {
      const url = new URL(text);
      const h = url.searchParams.get("h") || "";
      const p = Number(url.searchParams.get("p") || url.port || "54321");
      const t = url.searchParams.get("t") || "";
      if (h && t) return { ip: h, port: p, token: t };
    }
    if (text.startsWith("ws://") || text.startsWith("wss://")) {
      const url = new URL(text);
      const t = url.searchParams.get("token") || "";
      if (url.hostname && t) {
        return { ip: url.hostname, port: Number(url.port || "54321"), token: t };
      }
    }
    // Bare "ip:port:token" fallback (also lets users type it by hand).
    const parts = text.split(":");
    if (parts.length === 3 && parts[0] && parts[2]) {
      const port = Number(parts[1]);
      if (!Number.isNaN(port)) return { ip: parts[0], port, token: parts[2] };
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function connectionPayload(c: ParsedConnection): string {
  return `myllm://connect?h=${encodeURIComponent(c.ip)}&p=${c.port}&t=${encodeURIComponent(c.token)}`;
}

export function connectionUrl(c: ParsedConnection): string {
  return `ws://${c.ip}:${c.port}/?token=${encodeURIComponent(c.token)}`;
}

interface Pending {
  cb: GenerateCallbacks;
  full: string;
  resolve: (text: string) => void;
  reject: (err: Error) => void;
}

interface IncomingFrame {
  type: "token" | "done" | "error";
  id: string;
  delta?: string;
  text?: string;
  message?: string;
}

export class RelayClient {
  private ws: WebSocket | null = null;
  private status: RelayStatus = "idle";
  private statusListeners = new Set<(s: RelayStatus) => void>();
  private pending = new Map<string, Pending>();

  constructor(private conn: ParsedConnection) {}

  onStatus(fn: (s: RelayStatus) => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  private setStatus(s: RelayStatus) {
    this.status = s;
    this.statusListeners.forEach((fn) => fn(s));
  }

  getStatus(): RelayStatus {
    return this.status;
  }

  getConnection(): ParsedConnection {
    return this.conn;
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.setStatus("connecting");
      const ws = new WebSocket(connectionUrl(this.conn));
      this.ws = ws;
      ws.onopen = () => {
        this.setStatus("connected");
        resolve();
      };
      ws.onerror = () => {
        this.setStatus("error");
        reject(new Error("Could not connect to the Windows app. Is it on the same Wi‑Fi and is pairing on?"));
      };
      ws.onclose = () => {
        this.setStatus("closed");
        for (const p of this.pending.values()) {
          p.cb.onError?.("Connection to Windows closed.");
          p.reject(new Error("Connection to Windows closed."));
        }
        this.pending.clear();
      };
      ws.onmessage = (ev) => this.handleFrame(ev.data as string);
    });
  }

  private handleFrame(raw: string) {
    let msg: IncomingFrame;
    try {
      msg = JSON.parse(raw) as IncomingFrame;
    } catch {
      return;
    }
    const pending = this.pending.get(msg.id);
    if (!pending) return;
    if (msg.type === "token" && msg.delta) {
      pending.full += msg.delta;
      pending.cb.onToken(msg.delta, pending.full);
    } else if (msg.type === "done") {
      this.pending.delete(msg.id);
      pending.resolve(msg.text ?? pending.full);
    } else if (msg.type === "error") {
      this.pending.delete(msg.id);
      const message = msg.message || "Remote error";
      pending.cb.onError?.(message);
      pending.reject(new Error(message));
    }
  }

  /** Send one chat request and stream the response through `cb`. Resolves with the full text. */
  sendChat(
    id: string,
    messages: ChatCompletionMessageParam[],
    opts: GenerateOptions,
    cb: GenerateCallbacks,
  ): Promise<string> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      const message = "Not connected to the Windows app.";
      cb.onError?.(message);
      return Promise.reject(new Error(message));
    }
    return new Promise<string>((resolve, reject) => {
      this.pending.set(id, { cb, full: "", resolve, reject });
      this.ws?.send(JSON.stringify({ type: "chat", id, messages, opts }));
    });
  }

  interrupt(id: string): void {
    try {
      this.ws?.send(JSON.stringify({ type: "interrupt", id }));
    } catch {
      /* socket already closed */
    }
  }

  disconnect(): void {
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
    this.ws = null;
    this.setStatus("closed");
  }
}
