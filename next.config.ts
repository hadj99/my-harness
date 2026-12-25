import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Tauri loads the app from its own asset protocol — a fully static export is
  // required for both the Windows and Android builds.
  output: "export",
  images: { unoptimized: true },
  trailingSlash: true,
  // WebLLM and pdfjs are browser-only. Keep them out of the server bundle; the
  // client imports them lazily (WebLLM runs inside a Web Worker).
  serverExternalPackages: ["@mlc-ai/web-llm", "pdfjs-dist"],
};

export default nextConfig;
