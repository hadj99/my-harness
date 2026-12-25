"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown, Cpu, Star } from "lucide-react";
import { useChat } from "@/state/chat-store";
import { getModelList } from "@/lib/models";
import { shortModelName } from "@/lib/models";

export function ModelPicker({ compact = false }: { compact?: boolean }) {
  const { currentModelId, setModel, modelLoading, loadProgress, loadText, remoteMode } = useChat();
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const models = useMemo(() => getModelList(), []);

  const recommended = models.filter((m) => m.recommended);
  const visible = showAll ? models : recommended;

  if (remoteMode) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-sm text-slate-300">
        <Cpu className="h-4 w-4 text-sky-400" />
        <span>
          Running on your <strong className="text-slate-100">Windows PC</strong>
          {currentModelId ? (
            <span className="block text-xs text-slate-500">model: {shortModelName(currentModelId)}</span>
          ) : null}
        </span>
      </div>
    );
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        disabled={modelLoading}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-left hover:border-white/20 disabled:opacity-60"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Cpu className="h-4 w-4 shrink-0 text-emerald-400" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-slate-100">
              {currentModelId ? shortModelName(currentModelId) : "Select a model"}
            </span>
            <span className="block text-xs text-slate-500">
              {modelLoading ? loadText || "Loading…" : "Runs locally via WebGPU"}
            </span>
          </span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${open ? "rotate-180" : ""}`} />
      </button>

      {modelLoading ? (
        <div className="mt-2">
          <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-emerald-400 transition-all"
              style={{ width: `${Math.round(loadProgress * 100)}%` }}
            />
          </div>
          <p className="mt-1 truncate text-xs text-slate-400">{loadText}</p>
        </div>
      ) : null}

      {open ? (
        <div className="absolute inset-x-0 top-full z-30 mt-2 max-h-80 overflow-y-auto rounded-xl border border-white/10 bg-[#12161d] p-1.5 shadow-2xl">
          {!showAll ? (
            <p className="px-2 py-1 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
              Recommended
            </p>
          ) : null}
          {visible.map((m) => (
            <button
              key={m.id}
              onClick={() => {
                setOpen(false);
                void setModel(m.id);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left hover:bg-white/5"
            >
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 truncate text-sm text-slate-100">
                  {shortModelName(m.id)}
                  {m.recommended ? <Star className="h-3.5 w-3.5 shrink-0 text-amber-400" /> : null}
                </span>
                <span className="block truncate text-xs text-slate-500">
                  {[m.size, m.vram ? `${m.vram} VRAM` : null].filter(Boolean).join(" · ")}
                </span>
              </span>
              {m.id === currentModelId ? <Check className="h-4 w-4 shrink-0 text-emerald-400" /> : null}
            </button>
          ))}
          <button
            onClick={() => setShowAll((v) => !v)}
            className="mt-1 w-full rounded-lg px-2 py-2 text-center text-xs font-medium text-sky-400 hover:bg-white/5"
          >
            {showAll ? "Show recommended only" : `Show all ${models.length} models`}
          </button>
          {compact ? null : (
            <p className="px-2 pt-1 pb-1.5 text-[11px] leading-relaxed text-slate-500">
              First load downloads the model to this device; larger models need more VRAM. Start with a
              ⭐ pick.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
