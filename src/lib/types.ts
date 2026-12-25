export type Role = "system" | "user" | "assistant";

export interface ChatMessage {
  id: string;
  role: Role;
  content: string;
  createdAt: number;
  streaming?: boolean;
  error?: string;
  /** True when this message originated from a remote (Android) session. */
  remote?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  modelId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ModelInfo {
  id: string;
  size?: string;
  vram?: string;
  /** true for models we recommend for on-device / low-VRAM use. */
  recommended?: boolean;
}

export type PlatformName = "web" | "windows" | "android" | "macos" | "linux";

export interface RemoteSession {
  id: string;
  device: string;
  connectedAt: number;
  lastSeen: number;
}
