// Windows-side relay glue. The Rust layer (src-tauri) opens a WebSocket server on
// the LAN and forwards chat requests to this webview via Tauri events. This module
// bridges those events to the local WebLLM engine so Android (or any client) can
// use the models running on the Windows laptop. No-op outside of Tauri.
import { generate, getCurrentModel, interrupt, type GenerateOptions } from "./webllm";
import type { ChatCompletionMessageParam } from "@mlc-ai/web-llm";

export interface RelayInfo {
  ip: string;
  port: number;
  token: string;
}

export interface IncomingChat {
  sessionId: string;
  /** Per-request id chosen by the remote client */
  requestId: string;
  messages: ChatCompletionMessageParam[];
  opts: GenerateOptions;
}

let started = false;

function inTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function startRelay(): Promise<RelayInfo | null> {
  if (!inTauri()) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  const info = (await invoke("start_relay")) as RelayInfo;
  started = true;
  return info;
}

export async function stopRelay(): Promise<void> {
  if (!inTauri()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("stop_relay");
  started = false;
}

export function isRelayStarted(): boolean {
  return started;
}

/** Subscribe to incoming chat requests from remote clients. */
export async function onRelayIncoming(
  handler: (chat: IncomingChat) => void,
): Promise<() => void> {
  const { listen } = await import("@tauri-apps/api/event");
  const un = await listen<IncomingChat>("relay://incoming", (e) => handler(e.payload));
  return () => un();
}

/** Subscribe to interrupt requests from remote clients. */
export async function onRelayInterrupt(handler: (sessionId: string) => void): Promise<() => void> {
  const { listen } = await import("@tauri-apps/api/event");
  const un = await listen<{ sessionId: string }>("relay://interrupt", (e) =>
    handler(e.payload.sessionId),
  );
  return () => un();
}

async function relaySend(payload: {
  sessionId: string;
  requestId: string;
  kind: "token" | "done" | "error";
  delta?: string;
  text?: string;
  message?: string;
}): Promise<void> {
  if (!inTauri()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("relay_send", payload);
}

export async function relayToken(sessionId: string, requestId: string, delta: string): Promise<void> {
  await relaySend({ sessionId, requestId, kind: "token", delta });
}

export async function relayDone(sessionId: string, requestId: string, text: string): Promise<void> {
  await relaySend({ sessionId, requestId, kind: "done", text });
}

export async function relayError(sessionId: string, requestId: string, message: string): Promise<void> {
  await relaySend({ sessionId, requestId, kind: "error", message });
}

export interface RunRelayOptions {
  onToken?: (delta: string, full: string) => void;
  onError?: (message: string) => void;
}

/**
 * Run a single remote chat request through the local engine, streaming tokens
 * back to the phone (and, optionally, to a local mirror conversation).
 * Resolves with the full generated text.
 */
export async function runRelayChat(chat: IncomingChat, local?: RunRelayOptions): Promise<string> {
  if (!getCurrentModel()) {
    const message = "No model is loaded on Windows yet. Open the Windows app, pick a model, then try again.";
    local?.onError?.(message);
    await relayError(chat.sessionId, chat.requestId, message);
    return "";
  }

  // Serialize token IPC calls so frames arrive in order.
  let chain: Promise<void> = Promise.resolve();
  let full = "";
  try {
    full = await generate(chat.messages, chat.opts ?? {}, {
      onToken: (delta, fullText) => {
        full = fullText;
        local?.onToken?.(delta, fullText);
        chain = chain.then(() => relayToken(chat.sessionId, chat.requestId, delta)).catch(() => undefined);
      },
      onError: (message) => {
        local?.onError?.(message);
      },
    });
  } catch (e) {
    await chain;
    // generate() already reported via onError when available; make sure the
    // phone gets a terminal frame.
    const message = e instanceof Error ? e.message : String(e);
    await relayError(chat.sessionId, chat.requestId, message);
    throw e;
  }
  await chain;
  await relayDone(chat.sessionId, chat.requestId, full);
  return full;
}

export async function relayInterrupt(): Promise<void> {
  await interrupt();
}
