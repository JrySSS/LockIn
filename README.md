<div align="center">

<img src="./public/favicon.svg" alt="LockIn logo" width="64" height="64" />

# LockIn

**On-device AI focus lock for deep work — four supervision modes, zero cloud uploads.**

[![Live Demo](https://img.shields.io/badge/Live_Demo-lockinbro.site-0A0A0A?style=flat-square&logo=githubpages&logoColor=white)](https://lockinbro.site)
[![Deploy](https://github.com/JrySSS/LockIn/actions/workflows/deploy.yml/badge.svg)](https://github.com/JrySSS/LockIn/actions/workflows/deploy.yml)
![On-Device](https://img.shields.io/badge/Privacy-0_Bytes_Uploaded-22C55E?style=flat-square)
![Languages](https://img.shields.io/badge/UI-EN_%2F_%E4%B8%AD%E6%96%87-1F2937?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-React_18_%2B_Vite_8-3178C6?style=flat-square&logo=typescript&logoColor=white)

[Live Demo](https://lockinbro.site) · [Modes](#four-focus-modes) · [How Unlocking Works](#strikes--physical-unlock) · [Architecture](#architecture) · [Local Setup](#getting-started) · [中文简介](#中文简介)

<br />

<img src="./.github/assets/welcome-hero.png" alt="LockIn welcome overview showing the four on-device focus modes and 40:00 timer" width="900" />

</div>

---

Most focus timers rely on willpower: you pause the countdown and open another tab. Most webcam accountability tools send video frames to a remote server.

**LockIn** runs computer vision and OCR directly inside your browser using WebAssembly, MediaPipe, ONNX Runtime Web, and Tesseract.js. Camera frames and screen captures never leave your device, and there is no backend.

## Four Focus Modes

Switch between modes with keys `1`–`4`. Once you pick a mode, future visits open directly into your last-used setup.

| # | Mode | What's allowed | What triggers a strike | Default buffers |
| :-: | :--- | :--- | :--- | :--- |
| `1` | **Gaze Lock** | Window switching to lectures, PDFs, or IDEs | Leaving seat, head yaw/pitch drift, gaze off-screen, optional phone ban (YOLO11n) | `2.5s` warning / `1.5s` off-axis / `3s` away |
| `2` | **Phone-Free (Pen & Paper)** | Looking down to write, read textbooks, or check notes | Phone in frame (YOLO11n, 5-of-8 sliding window) or leaving desk | `1.5s` phone / `5s` away |
| `3` | **Lock-In Mode** | Head/gaze free; switching between allowlisted study apps & tabs | Top `14%` screen strip matches entertainment blacklist or falls outside allowlist; stopping screen share | `1.5s` OCR cadence / `3s` buffer |
| `4` | **Classic Deep Work** | Writing and reading on a locked desk | Phone in frame, leaving desk, exiting fullscreen (`ESC`), or window blur | `1.5s` phone / `5s` away · 3s hold to abort |

### Lock-In Mode & Top-Strip OCR

In **Lock-In Mode**, only the top **14%** of your shared screen (tab bar, address bar, window title) is cropped, preprocessed in grayscale/contrast locally, and read by Tesseract.js (`eng` + `chi_sim`). You can toggle 3 built-in allowlist packs (63 keywords total) or add custom domains and app names:

- **Coding & Dev** (`27`): `github`, `stackoverflow`, `localhost`, `leetcode`, `vscode`, `cursor`, `trae`, `terminal`, `mdn`, `docker`, `pytorch`, …
- **Academic & Research** (`19`): `arxiv`, `scholar`, `overleaf`, `wikipedia`, `wolfram`, `ieee`, `zotero`, `obsidian`, `anki`, …
- **Productivity & AI** (`17`): `notion`, `google docs`, `chatgpt`, `claude`, `gemini`, `deepseek`, `canvas`, `figma`, `zoom`, …

An entertainment blacklist (`bilibili`, `youtube`, `douyin`, `tiktok`, `reddit`, `x.com`, `netflix`, `steam`, …) catches off-topic pages immediately unless explicitly overridden by your custom allowlist.

<div align="center">
  <img src="./.github/assets/web-lockin-setup.png" alt="Lock-In Mode setup screen with study allowlist packs and local OCR screen share test" width="900" />
</div>

## Strikes & Physical Unlock

Every session starts with **3 lives** and configurable session durations (`5–240` min, with presets for `25m`, `40m`, `60m`, `90m`):

1. **Grace buffers & cooldown** — Brief glances don't cost a life. Buffers decay at 2× speed when you refocus, and acknowledging a warning starts a `3s` recovery cooldown.
2. **Strike 3 → Alarm Lock** — Losing all 3 lives freezes the timer and plays a synthesized Web Audio air-raid siren (muteable) until you pass live on-device verification:
   - **Squats** (`5–20` reps, default `10`) tracked via MediaPipe Pose Landmarker (with upper-body and face fallbacks for laptop angles).
   - **60s Eye Exercise** tracked via MediaPipe Face + Hand Landmarkers (checks acupressure point proximity around the eyes).
3. **Always-on-top Picture-in-Picture** — Keeps your countdown, remaining lives, and audit/gaze status floating over other windows via Document PiP, with automatic Canvas Video PiP fallback.
4. **Scheduled breaks & themes** — Optional breaks (`20–60` min interval, `3–15` min duration) pause detection automatically. Includes Dark/Light themes and instant `EN / 中文` switching.

## Architecture

Everything runs client-side in the browser tab and a dedicated Web Worker heartbeat (`200ms` ticks to stay accurate when backgrounded).

```mermaid
flowchart LR
    subgraph Inputs["Local Media Inputs"]
        CAM["Webcam Stream"]
        SCR["Screen Share\n(Top 14% Strip)"]
    end

    subgraph Engines["On-Device Inference (WASM / WebGL)"]
        MP["MediaPipe Tasks Vision\nFace · Hand · Pose"]
        YOLO["YOLO11n 640px ONNX\nonnxruntime-web"]
        OCR["Tesseract.js\neng + chi_sim"]
    end

    subgraph Core["Session Core"]
        SM["FocusStateMachine\n3 Lives · Buffers · Cooldown"]
        HB["Heartbeat Worker\n200ms"]
    end

    subgraph Outputs["Feedback & Controls"]
        UI["Active Dashboard &\nFullscreen Lock"]
        PIP["Document / Canvas\nSystem PiP"]
        AUD["Web Audio Engine\nSiren & Chimes"]
    end

    CAM --> MP
    CAM --> YOLO
    SCR --> OCR

    MP --> SM
    YOLO --> SM
    OCR --> SM
    HB --> SM

    SM --> UI
    SM --> PIP
    SM --> AUD
```

## Tech Stack

| Layer | Technology | Role |
| :--- | :--- | :--- |
| Frontend | React 18, TypeScript, Vite 8, Tailwind CSS | UI, theming, routing-free state views |
| Face / Hand / Pose | `@mediapipe/tasks-vision` | Gaze/head pose, seat presence, squat & eye-exercise unlock |
| Phone Detection | `onnxruntime-web` + `yolo11n_640.onnx` | Local COCO `cell phone` detection with NMS & sliding window |
| Screen Audit OCR | `tesseract.js` (`eng` + `chi_sim`) | Local tab-bar text extraction for allowlist matching |
| Icons & Linting | `lucide-react`, `oxlint` | UI icons and fast linting |
| Hosting | GitHub Pages + custom domain (`lockinbro.site`) | Automated deploy via `.github/workflows/deploy.yml` |

### Bundled Local Models

All vision weights and runtimes are served directly from `public/` so there are no third-party inference calls:

- `public/models/face_landmarker.task` (~3.6 MB)
- `public/models/pose_landmarker_lite.task` (~5.5 MB)
- `public/models/hand_landmarker.task` (~7.5 MB)
- `public/models/yolo11n_640.onnx` (~10 MB)
- `public/wasm/` — MediaPipe WASM runtimes (~18 MB total)
- `public/ort/` — ONNX Runtime Web WASM/JSEP runtimes (~42 MB total)

> Models are loaded lazily when a mode needs them. For example, **Lock-In Mode** does not request camera access until an alarm unlock requires it.

## Getting Started

```bash
git clone https://github.com/JrySSS/LockIn.git
cd LockIn
npm install
npm run dev
```

Available scripts:

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Vite dev server with HMR |
| `npm run build` | Type-check (`tsc -b`) and build production bundle to `dist/` |
| `npm run lint` | Run `oxlint` checks |
| `npm run preview` | Preview the production build locally |

## Project Structure

```text
├── .github/workflows/deploy.yml   # Build & deploy to GitHub Pages
├── public/
│   ├── CNAME                      # lockinbro.site
│   ├── models/                    # MediaPipe .task & YOLO11n .onnx weights
│   ├── ort/                       # ONNX Runtime Web WASM binaries
│   └── wasm/                      # MediaPipe vision WASM binaries
└── src/
    ├── components/                # Welcome, Setup, ActiveDashboard, AncientLockScreen,
    │                              # WarningModal, AlarmUnlockModal, SummaryModal, ModeNavbar
    ├── core/
    │   ├── focusStateMachine.ts   # Session lifecycle, buffers, lives, stats, cooldowns
    │   ├── visionEngine.ts        # MediaPipe gaze, head pose, squat & eye-exercise tracking
    │   ├── yoloPhoneDetector.ts   # YOLO11n ONNX preprocessing, inference & NMS decoder
    │   ├── ocrAuditEngine.ts      # Top-14% screen crop, contrast enhancement & Tesseract OCR
    │   ├── pipManager.ts          # Document PiP & Canvas Video PiP floating overlay
    │   ├── audioEngine.ts         # Synthesized Web Audio siren & chime cues
    │   └── canvasOverlay.ts       # Camera overlay viewport math
    ├── i18n/                      # EN / 中文 translations & context
    ├── styles/                    # Theme variables, layout & modal CSS
    ├── types/focus.ts             # Config, state snapshots, violation types & allowlist presets
    └── workers/heartbeat.worker.ts
```

## Browser Notes & Privacy

- **Recommended browsers**: Chromium-based browsers (Chrome, Edge) for full Document Picture-in-Picture and screen-sharing support. Firefox/Safari may fall back to standard Canvas PiP or lack system-level PiP.
- **Keep the window unminimized**: Minimizing the browser can throttle video capture and OCR sampling; switch windows freely while leaving LockIn open behind your workspace.
- **Privacy**: LockIn has no server, database, account system, or analytics. Every frame is processed in memory and discarded immediately.

---

## 中文简介

**LockIn（死磕）** 是一款完全运行在浏览器本地的 AI 专注监督工具，**0 字节上传云端**，无需安装客户端或注册账号。在线体验：[lockinbro.site](https://lockinbro.site)

- **四种专注模式**（快捷键 `1`–`4`）：
  1. **凝视锁定（Gaze Lock）**：自动校准坐姿基线，实时监测头部偏转、视线偏移和离座，可选开启 YOLO11n 手机检测。
  2. **无手机纸笔（Phone-Free）**：允许低头写字看书，仅通过本地 YOLO11n 检测手机（1.5s 缓冲，8 帧滑窗命中 5 帧）和离座（5s 缓冲）。
  3. **死磕网页模式（Lock-In Mode）**：允许自由低头和切屏，每 1.5s 仅截取屏幕顶部 `14%` 标签栏并在本地用 Tesseract.js（`eng` + `chi_sim`）匹配学习白名单（内置 63 个编程/学术/效率关键词，支持自定义）。
  4. **经典深度专注（Classic Deep Work）**：全屏黑屏锁定 + 桌面摄像头手机/离座监测，按 `ESC` 或切窗扣血；长按右下角按钮 3 秒可中止。
- **三次机会与物理解锁**：初始 3 条命，带缓冲与恢复冷却。命数归零后冻结计时并响起 Web Audio 合成警报，需通过摄像头完成 **深蹲**（5–20 次，默认 10 次）或 **60 秒眼保健操** 方可解锁恢复。
- **其他特性**：支持系统级悬浮画中画（Document PiP / Canvas PiP 降级）、定时休息、中英双语切换、深浅色主题及独立 Web Worker 心跳计时。
