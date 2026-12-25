"use client";

import { useState, useSyncExternalStore } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Copy, QrCode, Square, Wifi } from "lucide-react";
import { useChat } from "@/state/chat-store";
import { connectionPayload } from "@/lib/relay-client";
import { isTauri } from "@/lib/platform";

/** Windows side: turn this PC into a model server for the Android app. */
export function PairPanel() {
  const { relayServer, startHost, stopHost, currentModelId } = useChat();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  // Hydration-safe Tauri detection: false during prerender, real value on client.
  const inTauri = useSyncExternalStore(
    () => () => undefined,
    () => isTauri(),
    () => false,
  );

  const payload = relayServer ? connectionPayload(relayServer) : "";

  const toggle = async () => {
    setBusy(true);
    try {
      if (relayServer) await stopHost();
      else await startHost();
    } finally {
      setBusy(false);
    }
  };

  if (!inTauri) {
    return (
      <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs leading-relaxed text-slate-400">
        Pairing with Android is available in the <strong className="text-slate-200">Windows app</strong>.
        Open it, load a model, then scan the QR code from your phone.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-medium text-slate-100">
          <QrCode className="h-4 w-4 text-sky-400" />
          Pair Android
        </span>
        <span
          className={`h-2 w-2 rounded-full ${relayServer ? "bg-emerald-400" : "bg-slate-600"}`}
          title={relayServer ? "Pairing is on" : "Pairing is off"}
        />
      </div>

      {!relayServer ? (
        <>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            Let the Android app chat using this PC&apos;s models over your home Wi‑Fi. Load a model first,
            then start pairing and scan the QR code with your phone.
          </p>
          <button
            onClick={toggle}
            disabled={busy}
            className="mt-2.5 w-full rounded-lg bg-sky-600 py-2 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-50"
          >
            {busy ? "Starting…" : "Start pairing"}
          </button>
        </>
      ) : (
        <>
          <div className="mt-3 flex justify-center rounded-lg bg-white p-3">
            <QRCodeSVG value={payload} size={168} includeMargin={false} />
          </div>
          <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-xs text-slate-300">
            <Wifi className="h-3.5 w-3.5 text-emerald-400" />
            {relayServer.ip}:{relayServer.port}
          </p>
          <p className="mt-1 text-center text-[11px] leading-relaxed text-slate-500">
            {currentModelId
              ? "Scan with the Android app (Connect → Scan QR). Keep this window open while you chat."
              : "Load a model above first — your phone will use it. You can still scan now."}
          </p>
          <div className="mt-2.5 flex gap-2">
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(payload);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                } catch {
                  /* clipboard unavailable */
                }
              }}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/10 py-2 text-xs text-slate-200 hover:bg-white/5"
            >
              <Copy className="h-3.5 w-3.5" /> {copied ? "Copied!" : "Copy code"}
            </button>
            <button
              onClick={toggle}
              disabled={busy}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 py-2 text-xs text-red-300 hover:bg-red-500/20 disabled:opacity-50"
            >
              <Square className="h-3.5 w-3.5" /> Stop pairing
            </button>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-600">
            If your phone can&apos;t connect, allow this app through Windows Firewall on your private
            network, and make sure both devices are on the same Wi‑Fi.
          </p>
        </>
      )}
    </div>
  );
}
