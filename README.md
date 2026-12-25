# Local LLM

Chat with AI models that run **entirely on your own devices** — no account, no API key, no cloud.

- **Windows app** — chat with local models on your PC via [WebLLM](https://github.com/mlc-ai/web-llm) (WebGPU in a worker). It can also act as a model server for your phone.
- **Android app** — two modes:
  - *This phone*: run (small) models on-device via WebGPU, where the phone supports it.
  - *Windows PC*: connect to the Windows app over your home Wi-Fi and chat using the models running on your PC — setup is one QR-code scan.

Chats are stored locally (IndexedDB) on each device. Chats you send from Android also appear, mirrored, in the Windows app under an **Android** conversation.

---

## Get the installers

Releases are built by GitHub Actions (`.github/workflows/release-windows.yml` and `release-android.yml`):

- Push a version tag (e.g. `git tag v0.1.0 && git push origin v0.1.0`), or
- Run the **Release Windows** / **Release Android** workflow manually from the Actions tab.

Tag builds attach the files to a GitHub Release; manual runs leave them as workflow artifacts.

- **Windows**: `Local LLM_<version>_x64-setup.exe` (NSIS) or the `.msi`.
- **Android**: the universal `.apk` — enable *Install via unknown apps* for the Files app, then open it.

## Use it

### Windows

1. Open **Local LLM**, pick a model from the model picker (⭐ = recommended for laptop GPUs). The first load downloads it — needs internet once, and VRAM roughly shown next to each model.
2. Type and hit Enter. Everything runs locally.

### Pair Android with Windows (QR scan)

1. On Windows: load a model, then in the sidebar press **Pair Android → Start pairing**. A QR code plus `IP:port` appears. (Windows may ask to allow the app through Firewall — allow it on *Private* networks.)
2. On Android: install the APK, open it, tap **Windows PC** (or the **Connect PC** pill), then **Scan QR from Windows app** and point the camera at the QR. That's it — future launches reconnect automatically.
3. Chat away. Answers are generated on the PC and stream to the phone.

Both devices must be on the same Wi-Fi/LAN. Pairing uses a fresh random token each time you start pairing on Windows; only a device that scanned the current QR can connect. If the phone can't connect: check both are on the same network (not guest Wi-Fi with client isolation), pairing is still on in the Windows app, and the firewall exception is granted.

### Android “This phone” mode — reality check

On-device models need **WebGPU**. Most Android WebViews still don't expose it reliably, so on many phones the model picker will fail to load — that's a platform limitation, not an app bug. The app detects this and points you to Windows PC mode, which always works. On phones/browsers with WebGPU enabled, small models (⭐ 1–3B) run fine locally.

The Android UI is intentionally different from desktop: touch-first layout, a big *This phone / Windows PC* switch, bottom-sheet panels for chats, model picking and QR pairing, larger tap targets and safe-area padding. The desktop UI is unchanged.

## Signing (one-time CI setup)

### Android (recommended: stable identity so updates install over old versions)

1. Create an upload keystore — use the **same password for the store and the key** (Tauri's `keystore.properties` format uses one `password` for both):

   ```bash
   keytool -genkey -v -keystore upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   ```

2. Base64-encode it and add three repository secrets (*Settings → Secrets and variables → Actions*):

   | Secret | Value |
   |---|---|
   | `ANDROID_KEY_BASE64` | `base64 -i upload-keystore.jks` output |
   | `ANDROID_KEY_ALIAS` | `upload` |
   | `ANDROID_KEY_PASSWORD` | the password from step 1 |

   Keep the `.jks` file somewhere safe — you'll need it for every future release.

If the secret is absent, the Android workflow generates an ephemeral key just for that run (the APK installs, but later APKs won't upgrade over it). The Windows workflow similarly signs only if `WINDOWS_CERTIFICATE` (base64 `.pfx`) + `WINDOWS_CERTIFICATE_PASSWORD` secrets exist; unsigned installers still work (SmartScreen may warn).

## Develop

```bash
npm install
npm run dev        # browser UI on http://localhost:3000 (add ?ui=mobile to preview the Android layout)
npm run build      # static export to out/ (webpack build — needed for the WebLLM worker chunk)
```

Desktop/Android shells are [Tauri 2](https://v2.tauri.app) (`src-tauri/`):

```bash
npm run tauri dev          # needs Rust: https://rustup.rs
npm run tauri android init # needs JDK 17 + Android SDK/NDK, generates src-tauri/gen/android
python3 scripts/patch-android.py   # cleartext-LAN + CAMERA manifest entries, release signing config
npm run tauri android build --apk
npm run gen:icons          # regenerate src-tauri/icons/* (scripts/gen-icons.mjs)
```

### How the relay works

```
Windows app (Tauri)                          Android app (Tauri)
┌──────────────────────────────┐            ┌──────────────────────────────┐
│ Webview: WebLLM worker       │            │ Webview: chat UI             │
│   ▲                          │            │   │ sendChat                 │
│   │ Tauri events / invoke    │            │   ▼                          │
│ Rust: WS server :54321       │◄── ws:// ──│ Rust: (WebSocket client in   │
│   token = ?token=… in URL    │   LAN      │        JS webview)           │
└──────────────────────────────┘            └──────────────────────────────┘
```

- Windows: *Pair Android → Start pairing* calls the Rust `start_relay` command → WebSocket server on the LAN with a per-session token. The QR encodes `myllm://connect?h=<ip>&p=<port>&t=<token>`.
- Android scans the QR (barcode-scanner plugin), connects, and sends `{type:"chat", id, messages, opts}`. Rust forwards it to the webview (`relay://incoming`), which runs WebLLM and streams tokens back via the `relay_send` command. Interrupt works the same way in reverse.
- The Rust server lives in `src-tauri/src/lib.rs`; the JS sides are `src/lib/relay-host.ts` (Windows) and `src/lib/relay-client.ts` (Android).

## Limitations (v1)

- One generation at a time: WebLLM runs a single model/stream per app, so don't chat on the PC and phone simultaneously — the second request will error or wait for the first.
- The relay is LAN-only and unauthenticated beyond the pairing token. Don't expose port 54321 to the internet.
- Model downloads happen from Hugging Face on first use (then cached on-device), so the first load of each model needs internet and takes a while for larger models.

## Stack

Next.js (static export) + React + Tailwind, WebLLM (`@mlc-ai/web-llm`, worker-based), Tauri 2 (Rust shell, `tokio-tungstenite` relay), IndexedDB persistence, GitHub Actions for signed Windows/Android builds.
