"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Square } from "lucide-react";
import { useChat } from "@/state/chat-store";

export function Composer({ big = false }: { big?: boolean }) {
  const { send, stop, isGenerating, modelLoading, remoteMode, currentModelId } = useChat();
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  const submit = () => {
    const value = text.trim();
    if (!value || isGenerating) return;
    setText("");
    void send(value);
  };

  const canSend = text.trim().length > 0 && !isGenerating;
  const hint = remoteMode
    ? "Message via your Windows PC…"
    : currentModelId
      ? "Message the local model…"
      : "Pick a model, then say hello…";

  return (
    <div className="flex items-end gap-2">
      <textarea
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
        rows={1}
        placeholder={hint}
        className={`max-h-40 flex-1 resize-none rounded-2xl border border-white/10 bg-white/[0.04] px-4 text-[15px] text-slate-100 placeholder:text-slate-500 focus:border-sky-500/60 focus:outline-none ${
          big ? "py-3.5" : "py-3"
        }`}
        aria-label="Message"
      />
      {isGenerating ? (
        <button
          onClick={() => void stop()}
          className={`flex shrink-0 items-center justify-center rounded-full bg-red-500 text-white shadow hover:bg-red-400 ${
            big ? "h-12 w-12" : "h-11 w-11"
          }`}
          aria-label="Stop generating"
        >
          <Square className="h-4 w-4 fill-current" />
        </button>
      ) : (
        <button
          onClick={submit}
          disabled={!canSend || modelLoading}
          className={`flex shrink-0 items-center justify-center rounded-full bg-sky-600 text-white shadow transition enabled:hover:bg-sky-500 disabled:opacity-40 ${
            big ? "h-12 w-12" : "h-11 w-11"
          }`}
          aria-label="Send message"
        >
          <ArrowUp className={big ? "h-5 w-5" : "h-4.5 w-4.5"} />
        </button>
      )}
    </div>
  );
}
