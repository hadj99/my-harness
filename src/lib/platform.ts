import type { PlatformName } from "./types";

/**
 * Lightweight platform detection. Tauri injects `window.__TAURI_INTERNALS__`
 * into every webview, so we use that to tell a browser from a packaged app and
 * the user-agent to tell which OS the webview is running on (the Tauri v2 JS
 * `os` module no longer ships in @tauri-apps/api).
 */
let cached: PlatformName | null = null;

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function detectFromUserAgent(): PlatformName {
  const ua = navigator.userAgent || "";
  if (/Android/i.test(ua)) return "android";
  if (/Windows NT/i.test(ua)) return "windows";
  if (/Macintosh|Mac OS X/i.test(ua)) return "macos";
  if (/Linux/i.test(ua)) return "linux";
  return "web";
}

export async function getPlatform(): Promise<PlatformName> {
  if (cached) return cached;
  if (typeof window === "undefined") return (cached = "web");
  if (!isTauri()) return (cached = "web");
  return (cached = detectFromUserAgent());
}

export async function isAndroid(): Promise<boolean> {
  return (await getPlatform()) === "android";
}

export async function isWindowsApp(): Promise<boolean> {
  return (await getPlatform()) === "windows";
}

/** The Tauri barcode-scanner plugin (used by Android to scan the Windows QR). */
export async function scanQr(): Promise<string | null> {
  try {
    const mod = await import("@tauri-apps/plugin-barcode-scanner");
    if ((await mod.checkPermissions()) !== "granted") {
      if ((await mod.requestPermissions()) !== "granted") return null;
    }
    const scanned = await mod.scan({ formats: [mod.Format.QRCode] });
    return scanned.content || null;
  } catch {
    return null;
  }
}
