"use client";

import { useState } from "react";
import { Bot, Pencil, Plus, Trash2 } from "lucide-react";
import { useChat } from "@/state/chat-store";
import { ModelPicker } from "./ModelPicker";
import { PairPanel } from "./PairPanel";

export function Sidebar() {
  const {
    conversations,
    activeId,
    selectConversation,
    newConversation,
    removeConversation,
    renameConversation,
  } = useChat();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-r border-white/[0.06] bg-[#0d1117]">
      <div className="flex items-center gap-2.5 px-4 pt-4 pb-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15">
          <Bot className="h-5 w-5 text-sky-300" />
        </div>
        <div>
          <h1 className="text-[15px] font-semibold text-slate-100">Local LLM</h1>
          <p className="text-[11px] text-slate-500">private · on-device chat</p>
        </div>
      </div>

      <div className="px-3">
        <button
          onClick={newConversation}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 py-2.5 text-sm font-medium text-white transition hover:bg-sky-500"
        >
          <Plus className="h-4 w-4" /> New chat
        </button>
      </div>

      <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-3">
        <p className="px-1 pb-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
          Conversations
        </p>
        {conversations.length === 0 ? (
          <p className="px-1 py-2 text-sm text-slate-500">No chats yet — start one above.</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {conversations.map((c) => (
              <li
                key={c.id}
                className={`group flex items-center gap-1 rounded-lg px-2 py-2 ${
                  c.id === activeId ? "bg-white/[0.07]" : "hover:bg-white/[0.04]"
                }`}
              >
                {editingId === c.id ? (
                  <input
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => {
                      if (draft.trim()) void renameConversation(c.id, draft.trim());
                      setEditingId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                    }}
                    className="min-w-0 flex-1 rounded bg-[#151b24] px-1.5 py-0.5 text-sm text-slate-100 focus:outline-none"
                  />
                ) : (
                  <>
                    <button
                      onClick={() => selectConversation(c.id)}
                      className="min-w-0 flex-1 truncate text-left text-sm text-slate-200"
                      title={c.title}
                    >
                      {c.title}
                      {c.id.startsWith("relay-") ? (
                        <span className="ml-1.5 rounded bg-sky-500/15 px-1 py-0.5 text-[10px] font-medium text-sky-300">
                          Android
                        </span>
                      ) : null}
                    </button>
                    <button
                      onClick={() => {
                        setDraft(c.title);
                        setEditingId(c.id);
                      }}
                      className="rounded p-1 text-slate-500 opacity-0 transition group-hover:opacity-100 hover:text-slate-200"
                      aria-label="Rename chat"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => void removeConversation(c.id)}
                      className="rounded p-1 text-slate-500 opacity-0 transition group-hover:opacity-100 hover:text-red-300"
                      aria-label="Delete chat"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-3 border-t border-white/[0.06] p-3">
        <ModelPicker />
        <PairPanel />
      </div>
    </aside>
  );
}
