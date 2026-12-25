import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ChatProvider } from "@/state/chat-store";

export const metadata: Metadata = {
  title: "Local LLM",
  description:
    "Chat with local AI models on your device — and, from Android, with the models running on your Windows PC.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ChatProvider>{children}</ChatProvider>
      </body>
    </html>
  );
}
