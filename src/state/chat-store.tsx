"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ChatCompletionMessageParam } from "@mlc-ai/web-llm";
import type { Conversation, ChatMessage } from "@/lib/types";
import {
  deleteConversation as dbDelete,
  listConversations,
  putConversation,
} from "@/lib/db";
import {
  generate,
  getCurrentModel,
  interrupt,
  isWebGPUSupported,
  loadModel,
  type GenerateOptions,
  type InitProgressReport,
} from "@/lib/webllm";
import {
  onRelayIncoming,
  onRelayInterrupt,
  relayInterrupt as hostInterrupt,
  runRelayChat,
  startRelay,
  stopRelay,
  type RelayInfo,
} from "@/lib/relay-host";
import { RelayClient, parseConnection, type ParsedConnection, type RelayStatus } from "@/lib/relay-client";

const RELAY_STORAGE_KEY = "myllm.relay.conn";

const SYSTEM_PROMPT =
  "You are a helpful assistant running entirely on the user's device. Be concise and clear.";

interface ChatContextValue {
  conversations: Conversation[];
  activeId: string | null;
  active: Conversation | null;
  currentModelId: string | null;
  modelLoading: boolean;
  loadProgress: number;
  loadText: string;
  webgpu: boolean | null;
  relayServer: RelayInfo | null;
  remoteMode: boolean;
  remoteStatus: RelayStatus;
  savedConnection: ParsedConnection | null;
  isGenerating: boolean;
  ready: boolean;

  init: () => Promise<void>;
  newConversation: () => void;
  selectConversation: (id: string) => void;
  removeConversation: (id: string) => Promise<void>;
  renameConversation: (id: string, title: string) => Promise<void>;
  setModel: (modelId: string) => Promise<void>;
  send: (text: string) => Promise<void>;
  stop: () => Promise<void>;

  // Windows host
  startHost: () => Promise<void>;
  stopHost: () => Promise<void>;
  // Android remote
  connectRemote: (conn: ParsedConnection) => Promise<boolean>;
  disconnectRemote: () => void;
}

const ChatContext = createContext<ChatContextValue | null>(null);

function uid(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
}

function toApiMessages(conv: Conversation): ChatCompletionMessageParam[] {
  const msgs: ChatCompletionMessageParam[] = [
    { role: "system", content: SYSTEM_PROMPT },
  ];
  for (const m of conv.messages) {
    if (m.role === "system") continue;
    if (m.streaming) continue; // skip in-progress assistant placeholder
    if (!m.content && m.role === "assistant") continue;
    msgs.push({ role: m.role, content: m.content });
  }
  return msgs;
}

export function ChatProvider({ children }: { children: React.ReactNode }) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [currentModelId, setCurrentModelId] = useState<string | null>(null);
  const [modelLoading, setModelLoading] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadText, setLoadText] = useState("");
  const [webgpu, setWebgpu] = useState<boolean | null>(null);
  const [relayServer, setRelayServer] = useState<RelayInfo | null>(null);
  const [remoteMode, setRemoteMode] = useState(false);
  const [remoteStatus, setRemoteStatus] = useState<RelayStatus>("idle");
  const [savedConnection, setSavedConnection] = useState<ParsedConnection | null>(null);
  const [ready, setReady] = useState(false);

  const remoteClientRef = useRef<RelayClient | null>(null);
  const stopRef = useRef(false);
  const convRef = useRef<Conversation[]>([]);
  // Latest-ref pattern: send()/finish() read convRef synchronously after a
  // state update, so it must be current before effects run.
  // eslint-disable-next-line react-hooks/refs
  convRef.current = conversations;

  const active = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? null,
    [conversations, activeId],
  );

  const persist = useCallback(async (conv: Conversation) => {
    await putConversation(conv);
  }, []);

  const upsert = useCallback((conv: Conversation) => {
    setConversations((prev) => {
      const idx = prev.findIndex((c) => c.id === conv.id);
      if (idx === -1) return [conv, ...prev];
      const next = [...prev];
      next[idx] = conv;
      return next;
    });
  }, []);

  const init = useCallback(async () => {
    setWebgpu(isWebGPUSupported());
    try {
      const list = await listConversations();
      setConversations(list);
      setActiveId(list[0]?.id ?? null);
    } catch {
      /* fresh start */
    }
    setReady(true);
    // Android: quietly reconnect to the last paired Windows app if we have one.
    try {
      const raw = localStorage.getItem(RELAY_STORAGE_KEY);
      if (raw) {
        const conn = parseConnection(raw) ?? (JSON.parse(raw) as ParsedConnection);
        if (conn?.ip && conn?.token) {
          setSavedConnection(conn);
          const { isAndroid } = await import("@/lib/platform");
          if (await isAndroid()) {
            const client = new RelayClient(conn);
            client.onStatus(setRemoteStatus);
            await client.connect().then(() => {
              remoteClientRef.current = client;
              setRemoteMode(true);
            }).catch(() => undefined);
          }
        }
      }
    } catch {
      /* no saved pairing */
    }
  }, []);

  const newConversation = useCallback(() => {
    const conv: Conversation = {
      id: uid(),
      title: "New chat",
      messages: [],
      modelId: currentModelId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    upsert(conv);
    setActiveId(conv.id);
  }, [currentModelId, upsert]);

  const selectConversation = useCallback((id: string) => setActiveId(id), []);

  const removeConversation = useCallback(
    async (id: string) => {
      await dbDelete(id);
      setConversations((prev) => {
        const next = prev.filter((c) => c.id !== id);
        if (activeId === id) setActiveId(next[0]?.id ?? null);
        return next;
      });
    },
    [activeId],
  );

  const renameConversation = useCallback(
    async (id: string, title: string) => {
      const conv = convRef.current.find((c) => c.id === id);
      if (!conv) return;
      const updated = { ...conv, title, updatedAt: Date.now() };
      upsert(updated);
      await persist(updated);
    },
    [upsert, persist],
  );

  const setModel = useCallback(
    async (modelId: string) => {
      if (modelId === currentModelId) return;
      setModelLoading(true);
      setLoadProgress(0);
      setLoadText("Loading model…");
      try {
        await loadModel(modelId, (r: InitProgressReport) => {
          setLoadProgress(r.progress);
          setLoadText(r.text);
        });
        setCurrentModelId(modelId);
        setLoadText("Ready");
      } catch (e) {
        setLoadText(e instanceof Error ? e.message : String(e));
      } finally {
        setModelLoading(false);
      }
    },
    [currentModelId],
  );

  const stop = useCallback(async () => {
    stopRef.current = true;
    remoteClientRef.current?.interrupt("current");
    await interrupt();
  }, []);

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      // Ensure a conversation exists.
      let conv = convRef.current.find((c) => c.id === activeId) ?? null;
      if (!conv) {
        conv = {
          id: uid(),
          title: trimmed.slice(0, 40),
          messages: [],
          modelId: currentModelId,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        upsert(conv);
        setActiveId(conv.id);
      }

      const userMsg: ChatMessage = {
        id: uid(),
        role: "user",
        content: trimmed,
        createdAt: Date.now(),
      };
      const assistantId = uid();
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        createdAt: Date.now(),
        streaming: true,
      };
      const base = {
        ...conv,
        title: conv.messages.length === 0 ? trimmed.slice(0, 40) : conv.title,
        messages: [...conv.messages, userMsg, assistantMsg],
        updatedAt: Date.now(),
      };
      upsert(base);

      const opts: GenerateOptions = { temperature: 0.7, maxTokens: 2048 };

      const appendToken = (delta: string) => {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === base.id
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantId ? { ...m, content: m.content + delta } : m,
                  ),
                }
              : c,
          ),
        );
      };

      const finish = async (errored = false) => {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === base.id
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantId
                      ? { ...m, streaming: false, error: errored ? m.error : undefined }
                      : m,
                  ),
                }
              : c,
          ),
        );
        const finalConv = convRef.current.find((c) => c.id === base.id);
        if (finalConv) await persist(finalConv);
      };

      stopRef.current = false;

      // ----- Remote (Android → Windows models) -----
      if (remoteMode && remoteClientRef.current) {
        const client = remoteClientRef.current;
        const apiMessages = toApiMessages(base);
        try {
          await client.sendChat(assistantId, apiMessages, opts, {
            onToken: (delta) => appendToken(delta),
            onError: (message) =>
              setConversations((prev) =>
                prev.map((c) =>
                  c.id === base.id
                    ? {
                        ...c,
                        messages: c.messages.map((m) =>
                          m.id === assistantId ? { ...m, error: message } : m,
                        ),
                      }
                    : c,
                ),
              ),
          });
        } catch {
          /* error already stored on the message via onError */
        }
        await finish(false);
        return;
      }

      // ----- Local (WebLLM) -----
      if (!currentModelId) {
        appendToken("⚠️ Load a model first (see the model picker).");
        await finish(false);
        return;
      }
      const apiMessages = toApiMessages(base);
      try {
        await generate(apiMessages, opts, {
          onToken: (delta) => {
            if (stopRef.current) return;
            appendToken(delta);
          },
          onError: (message) => {
            setConversations((prev) =>
              prev.map((c) =>
                c.id === base.id
                  ? {
                      ...c,
                      messages: c.messages.map((m) =>
                        m.id === assistantId ? { ...m, error: message } : m,
                      ),
                    }
                  : c,
              ),
            );
          },
        });
      } catch {
        /* error already stored */
      }
      await finish(stopRef.current);
    },
    [activeId, currentModelId, remoteMode, upsert, persist],
  );

  // ----- Windows host relay -----
  const startHost = useCallback(async () => {
    const info = await startRelay();
    if (!info) return;
    setRelayServer(info);
  }, []);

  const stopHost = useCallback(async () => {
    await stopRelay();
    setRelayServer(null);
  }, []);

  useEffect(() => {
    if (!relayServer) return;
    const unsubs: Array<() => void> = [];
    (async () => {
      const offIncoming = await onRelayIncoming((chat) => {
        // Mirror the remote chat into a local "Android" conversation.
        const convId = `relay-${chat.sessionId}`;
        const existing = convRef.current.find((c) => c.id === convId);
        const lastUser = [...chat.messages].reverse().find((m) => m.role === "user");
        const userContent =
          (lastUser?.content as string) || "Message from Android";
        const newConv: Conversation = existing ?? {
          id: convId,
          title: `Android · ${chat.sessionId.slice(0, 6)}`,
          messages: [],
          modelId: getCurrentModel(),
          createdAt: Date.now(),
          updatedAt: Date.now(),
          // mark messages as remote
        };
        const userMsg: ChatMessage = {
          id: uid(),
          role: "user",
          content: userContent,
          createdAt: Date.now(),
          remote: true,
        };
        const assistantId = uid();
        const assistantMsg: ChatMessage = {
          id: assistantId,
          role: "assistant",
          content: "",
          createdAt: Date.now(),
          streaming: true,
          remote: true,
        };
        const updated = {
          ...newConv,
          messages: [...newConv.messages, userMsg, assistantMsg],
          updatedAt: Date.now(),
        };
        upsert(updated);
        const appendMirror = (patch: Partial<ChatMessage>) => {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === convId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantId ? { ...m, ...patch } : m,
                    ),
                  }
                : c,
            ),
          );
        };
        void runRelayChat(chat, {
          onToken: (delta) => {
            setConversations((prev) =>
              prev.map((c) =>
                c.id === convId
                  ? {
                      ...c,
                      messages: c.messages.map((m) =>
                        m.id === assistantId ? { ...m, content: m.content + delta } : m,
                      ),
                    }
                  : c,
              ),
            );
          },
          onError: (message) => appendMirror({ error: message }),
        })
          .catch(() => undefined)
          .finally(() => {
            appendMirror({ streaming: false });
            const finalConv = convRef.current.find((c) => c.id === convId);
            if (finalConv) void persist(finalConv);
          });
      });
      const offInterrupt = await onRelayInterrupt(() => {
        void hostInterrupt();
      });
      unsubs.push(offIncoming, offInterrupt);
    })();
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [relayServer, upsert, persist]);

  // ----- Android remote connection -----
  const connectRemote = useCallback(
    async (conn: ParsedConnection): Promise<boolean> => {
      remoteClientRef.current?.disconnect();
      const client = new RelayClient(conn);
      client.onStatus(setRemoteStatus);
      try {
        await client.connect();
        remoteClientRef.current = client;
        setRemoteMode(true);
        setSavedConnection(conn);
        try {
          localStorage.setItem(RELAY_STORAGE_KEY, JSON.stringify(conn));
        } catch {
          /* storage unavailable */
        }
        return true;
      } catch {
        setRemoteStatus("error");
        return false;
      }
    },
    [],
  );

  const disconnectRemote = useCallback(() => {
    remoteClientRef.current?.disconnect();
    remoteClientRef.current = null;
    setRemoteMode(false);
    setRemoteStatus("idle");
    setSavedConnection(null);
    try {
      localStorage.removeItem(RELAY_STORAGE_KEY);
    } catch {
      /* storage unavailable */
    }
  }, []);

  const isGenerating =
    modelLoading ||
    conversations.some((c) => c.messages.some((m) => m.streaming));

  const value: ChatContextValue = {
    conversations,
    activeId,
    active,
    currentModelId,
    modelLoading,
    loadProgress,
    loadText,
    webgpu,
    relayServer,
    remoteMode,
    remoteStatus,
    savedConnection,
    isGenerating,
    ready,
    init,
    newConversation,
    selectConversation,
    removeConversation,
    renameConversation,
    setModel,
    send,
    stop,
    startHost,
    stopHost,
    connectRemote,
    disconnectRemote,
  };

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChat(): ChatContextValue {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error("useChat must be used within ChatProvider");
  return ctx;
}
