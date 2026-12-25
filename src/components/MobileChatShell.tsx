"use client";

/**
 * Android-only UI variant.
 *
 * The desktop UI (Sidebar + ChatView) is completely untouched by this file.
 * On a phone we swap in a touch-first layout:
 *  - a compact top bar with a slide-in chat drawer,
 *  - a big "where do answers come from?" switch: This phone vs Windows PC,
 *  - bottom-sheet panels for connecting to Windows (QR scan first, manual
 *    paste as fallback) and for picking an on-device model,
 *  - larger tap targets and safe-area padding for notches/gesture bars.
 */

import { useState } from "react";
import {
  Bot,
  ChevronRight,
  Cpu,
  Link2Off,
  Menu,
  MonitorSmartphone,
  Plus,
  QrCode,
  Smartphone,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import { useChat } from "@/state/chat-store";
import { ChatView } from "./ChatView";
import { ModelPicker } from "./ModelPicker";
import { parseConnection } from "@/lib/relay-client";
import { scanQr } from "@/lib/platform";

type Sheet = "none" | "chats" | "model" | "connect";

export function MobileChatShell() {
  const {
    conversations,
    activeId,
    selectConversation,
    newConversation,
    removeConversation,
    remoteMode,
    remoteStatus,
    savedConnection,
    connectRemote,
    disconnectRemote,
    webgpu,
    currentModelId,
  } = useChat();

  const [sheet, setSheet] = useState<Sheet>("none");
  const [manualCode, setManualCode] = useState("");
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  const connected = remoteStatus === "connected";

  // If the saved pairing drops, surface it in the connect sheet (derived, not
  // stored, so it appears/disappears with the connection status itself).
  const displayedError =
    connectError ??
    (remoteStatus === "closed" && savedConnection
      ? "Connection to Windows closed. Make sure the Windows app is open with pairing on, then reconnect."
      : null);

  const tryConnect = async (raw: string) => {
    const conn = parseConnection(raw) ?? (() => {
      try {
        return JSON.parse(raw) as { ip: string; port: number; token: string };
      } catch {
        return null;
      }
    })();
    if (!conn?.ip || !conn?.token) {
      setConnectError("That code doesn't look right. Scan the QR shown in the Windows app again.");
      return;
    }
    setConnecting(true);
    setConnectError(null);
    const ok = await connectRemote({ ip: conn.ip, port: conn.port || 54321, token: conn.token });
    setConnecting(false);
    if (ok) setSheet("none");
    else setConnectError("Couldn't reach your PC. Check both devices are on the same Wi‑Fi and that pairing is on in the Windows app.");
  };

  const handleScan = async () => {
    setConnectError(null);
    const scanned = await scanQr();
    if (scanned) void tryConnect(scanned);
    else setConnectError("Camera scan didn't return a code. You can paste the pairing code instead.");
  };

  const pickSource = (source: "phone" | "windows") => {
    if (source === "windows") {
      if (connected) return; // already streaming from the PC
      setConnectError(null);
      setSheet("connect");
    } else {
      // "This phone" — just close sheets; send() routes locally when not in remote mode.
      if (remoteMode) disconnectRemote();
      setSheet("none");
    }
  };

  const sourceIsWindows = (remoteMode || sheet === "connect") && (connected || sheet === "connect");

  return (
    <div className="flex h-dvh flex-col bg-[#0b0e13]">
      {/* Top bar */}
      <header className="pt-safe flex items-center gap-2 border-b border-white/[0.06] bg-[#0d1117] px-3 py-2.5">
        <button
          onClick={() => setSheet("chats")}
          className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-300 hover:bg-white/5"
          aria-label="Open chats"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Bot className="h-5 w-5 shrink-0 text-sky-300" />
          <span className="truncate text-[15px] font-semibold text-slate-100">Local LLM</span>
        </div>
        <button
          onClick={() => setSheet("connect")}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${
            connected
              ? "bg-emerald-500/15 text-emerald-300"
              : savedConnection
                ? "bg-amber-500/15 text-amber-300"
                : "bg-white/[0.06] text-slate-300"
          }`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-emerald-400" : savedConnection ? "bg-amber-400" : "bg-slate-500"}`} />
          {connected ? "Windows PC" : savedConnection ? "Reconnect" : "Connect PC"}
        </button>
      </header>

      {/* Source switch: phone-local models vs the Windows PC's models */}
      <div className="border-b border-white/[0.06] bg-[#0d1117] px-3 py-2.5">
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-white/[0.04] p-1" role="tablist" aria-label="Answer source">
          <button
            role="tab"
            aria-selected={!remoteMode}
            onClick={() => pickSource("phone")}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-medium transition ${
              !remoteMode ? "bg-emerald-500/20 text-emerald-200 shadow" : "text-slate-400"
            }`}
          >
            <Smartphone className="h-4 w-4" /> This phone
          </button>
          <button
            role="tab"
            aria-selected={sourceIsWindows}
            onClick={() => pickSource("windows")}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-medium transition ${
              sourceIsWindows ? "bg-sky-500/20 text-sky-200 shadow" : "text-slate-400"
            }`}
          >
            <MonitorSmartphone className="h-4 w-4" /> Windows PC
          </button>
        </div>
        <p className="mt-1.5 px-1 text-[11px] text-slate-500">
          {!remoteMode
            ? webgpu === false
              ? "On-device models need WebGPU, which most Android phones don't expose yet — Windows PC mode is recommended."
              : "Models run on this phone. Downloads and inference happen locally."
            : connected
              ? "Answers come from the model running on your Windows PC."
              : "Not connected — tap Connect PC to pair by QR code."}
        </p>
      </div>

      {/* Chat */}
      <ChatView variant="mobile" />

      {/* ---------- Sheets ---------- */}
      {sheet !== "none" ? (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/60" onClick={() => setSheet("none")}>
          <div
            className="pb-safe max-h-[85dvh] overflow-y-auto rounded-t-3xl bg-[#12161d] px-4 pt-3 pb-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-white/15" />
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-100">
                {sheet === "chats" ? "Chats" : sheet === "model" ? "On-device model" : "Connect to Windows"}
              </h3>
              <button
                onClick={() => setSheet("none")}
                className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-white/5"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {sheet === "chats" ? (
              <>
                <button
                  onClick={() => {
                    newConversation();
                    setSheet("none");
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 py-3 text-sm font-medium text-white"
                >
                  <Plus className="h-4 w-4" /> New chat
                </button>
                <ul className="mt-3 flex flex-col gap-1">
                  {conversations.length === 0 ? (
                    <li className="px-1 py-3 text-sm text-slate-500">No chats yet.</li>
                  ) : (
                    conversations.map((c) => (
                      <li key={c.id} className="flex items-center gap-1 rounded-xl hover:bg-white/[0.04]">
                        <button
                          onClick={() => {
                            selectConversation(c.id);
                            setSheet("none");
                          }}
                          className={`min-w-0 flex-1 truncate px-3 py-3 text-left text-[15px] ${
                            c.id === activeId ? "font-medium text-sky-200" : "text-slate-200"
                          }`}
                        >
                          {c.title}
                        </button>
                        <button
                          onClick={() => void removeConversation(c.id)}
                          className="rounded-lg p-2.5 text-slate-500 hover:text-red-300"
                          aria-label="Delete chat"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    ))
                  )}
                </ul>
                <button
                  onClick={() => setSheet("model")}
                  className="mt-4 flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3.5 text-left"
                >
                  <span className="flex items-center gap-2 text-sm text-slate-200">
                    <Cpu className="h-4 w-4 text-emerald-400" />
                    On-device model
                    <span className="text-xs text-slate-500">{currentModelId ? "loaded" : "none loaded"}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-slate-500" />
                </button>
              </>
            ) : null}

            {sheet === "model" ? (
              <div className="pb-2">
                <ModelPicker compact />
                <p className="mt-3 text-xs leading-relaxed text-slate-500">
                  On-device models download to this phone and run with WebGPU. If loading fails or is
                  very slow, switch to <strong className="text-slate-300">Windows PC</strong> above —
                  your computer&apos;s model does the work and streams answers here.
                </p>
              </div>
            ) : null}

            {sheet === "connect" ? (
              <div className="pb-2">
                {connected && savedConnection ? (
                  <>
                    <p className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-3 text-sm text-emerald-200">
                      <Wifi className="h-4 w-4 shrink-0" />
                      Connected to {savedConnection.ip}:{savedConnection.port}
                    </p>
                    <button
                      onClick={() => {
                        disconnectRemote();
                        setSheet("none");
                      }}
                      className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 py-3 text-sm font-medium text-red-300"
                    >
                      <Link2Off className="h-4 w-4" /> Disconnect from Windows
                    </button>
                  </>
                ) : (
                  <>
                    <p className="text-sm leading-relaxed text-slate-400">
                      On your PC, open the Windows app → <strong className="text-slate-200">Pair Android</strong> →
                      Start pairing, then scan this QR code.
                    </p>
                    <button
                      onClick={handleScan}
                      disabled={connecting}
                      className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 py-3.5 text-[15px] font-medium text-white disabled:opacity-50"
                    >
                      <QrCode className="h-5 w-5" /> Scan QR from Windows app
                    </button>
                    <div className="my-3 flex items-center gap-3 text-[11px] tracking-wide text-slate-500 uppercase">
                      <span className="h-px flex-1 bg-white/10" /> or paste code <span className="h-px flex-1 bg-white/10" />
                    </div>
                    <textarea
                      value={manualCode}
                      onChange={(e) => setManualCode(e.target.value)}
                      rows={2}
                      placeholder="myllm://connect?h=192.168.1.20&p=54321&t=…"
                      className="w-full resize-none rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500/60 focus:outline-none"
                    />
                    <button
                      onClick={() => void tryConnect(manualCode)}
                      disabled={connecting || !manualCode.trim()}
                      className="mt-2 w-full rounded-xl border border-sky-500/40 bg-sky-500/10 py-3 text-sm font-medium text-sky-200 disabled:opacity-40"
                    >
                      {connecting ? "Connecting…" : "Connect with pasted code"}
                    </button>
                    {displayedError ? (
                      <p className="mt-3 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2.5 text-sm leading-relaxed text-red-200">
                        {displayedError}
                      </p>
                    ) : null}
                    <ul className="mt-3 list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-500">
                      <li>Both devices must be on the same Wi‑Fi network.</li>
                      <li>Keep the Windows app open with pairing on while you chat.</li>
                      <li>Load a model in the Windows app before sending a message.</li>
                      <li>If it still won&apos;t connect, allow the app through Windows Firewall (private network).</li>
                    </ul>
                  </>
                )}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
