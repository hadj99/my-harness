"use client";

import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy, MonitorSmartphone, TriangleAlert } from "lucide-react";
import type { ChatMessage } from "@/lib/types";

export function MessageBubble({ message }: { message: ChatMessage }) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === "user";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  if (isUser) {
    return (
      <div className="flex justify-end gap-2">
        <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-br-md bg-sky-600 px-4 py-2.5 text-[15px] leading-relaxed text-white shadow-sm">
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
          {message.remote ? (
            <span className="mt-1 flex items-center gap-1 text-[11px] text-sky-200">
              <MonitorSmartphone className="h-3 w-3" /> from Android
            </span>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="group flex gap-3">
      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-[11px] font-bold text-emerald-300">
        AI
      </div>
      <div className="min-w-0 flex-1">
        {message.content ? (
          <div
            className={`md text-[15px] text-slate-200 ${message.streaming ? "streaming-cursor" : ""}`}
          >
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
          </div>
        ) : message.streaming ? (
          <p className="streaming-cursor text-[15px] text-slate-400">Thinking…</p>
        ) : null}
        {message.error ? (
          <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{message.error}</span>
          </p>
        ) : null}
        {!message.streaming && message.content ? (
          <button
            onClick={copy}
            className="mt-1.5 flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-500 opacity-0 transition hover:bg-white/5 hover:text-slate-300 group-hover:opacity-100"
            aria-label="Copy message"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
