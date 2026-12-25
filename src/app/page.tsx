"use client";

import { useEffect, useState } from "react";
import { Bot } from "lucide-react";
import { useChat } from "@/state/chat-store";
import { getPlatform } from "@/lib/platform";
import { Sidebar } from "@/components/Sidebar";
import { ChatView } from "@/components/ChatView";
import { MobileChatShell } from "@/components/MobileChatShell";
import type { PlatformName } from "@/lib/types";

export default function Home() {
  const { init, ready } = useChat();
  const [platform, setPlatform] = useState<PlatformName | null>(null);
  // ?ui=mobile previews the Android layout in a desktop browser.
  const [forceMobile] = useState(
    () =>
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("ui") === "mobile",
  );

  useEffect(() => {
    void init();
    void getPlatform().then(setPlatform);
  }, [init]);

  if (!ready || platform === null) {
    return (
      <div className="flex h-dvh items-center justify-center bg-[#0b0e13]">
        <Bot className="h-8 w-8 animate-pulse text-sky-400" />
      </div>
    );
  }

  // The Android app gets its own touch-first layout; desktop keeps the
  // sidebar layout. (?ui=mobile previews the Android layout in a browser.)
  if (platform === "android" || forceMobile) {
    return <MobileChatShell />;
  }

  return (
    <div className="flex h-dvh overflow-hidden bg-[#0b0e13]">
      <Sidebar />
      <main className="flex min-w-0 flex-1 flex-col">
        <ChatView variant="desktop" />
      </main>
    </div>
  );
}
