export type FocusMode = 'GAZE_LOCK' | 'PAPER_NO_PHONE' | 'WEB_LOCKIN' | 'ANCIENT_STUDY'

export type SessionState =
  | 'IDLE'
  | 'FOCUSING'
  | 'BREAKING'
  | 'WARNING'
  | 'ALARM_LOCKED'
  | 'COMPLETED'

export type ViolationReason =
  | 'LEFT_SEAT'
  | 'HEAD_TURN'
  | 'HEAD_PITCH'
  | 'GAZE_OFF_SCREEN'
  | 'PHONE_DETECTED'
  | 'NON_WHITELIST_SITE'
  | 'SCREEN_SHARE_STOPPED'
  | 'EXIT_FULLSCREEN'
  | 'WINDOW_BLUR'

export type WhitelistPresetId = 'CODING' | 'ACADEMIC' | 'PRODUCTIVITY'

export interface WhitelistPreset {
  id: WhitelistPresetId
  title: string
  description: string
  keywords: string[]
}

export const WHITELIST_PRESETS: WhitelistPreset[] = [
  {
    id: 'CODING',
    title: 'Coding & Dev',
    description: 'Code hosting, developer docs, and local dev tools',
    keywords: ['github', 'stackoverflow', 'localhost', '127.0.0.1', 'leetcode', 'cursor', 'trae', 'visual studio code', 'terminal', 'mdn', 'docs', 'python', 'rust', 'typescript', 'react', 'vue', 'vite', 'docker', 'gitlab', 'kaggle', 'colab', 'huggingface', 'pytorch', 'vscode', 'xcode', 'pycharm', 'intellij'],
  },
  {
    id: 'ACADEMIC',
    title: 'Academic & Research',
    description: 'Paper repositories, reference sites, and study apps',
    keywords: ['arxiv', 'scholar', 'wikipedia', 'wolfram', 'pdf', 'word', 'overleaf', 'ieee', 'springer', 'nature', 'pubmed', 'zotero', 'obsidian', 'anki', 'desmos', 'geogebra', 'coursera', 'edx', 'mooc'],
  },
  {
    id: 'PRODUCTIVITY',
    title: 'Productivity & AI',
    description: 'Notes, course platforms, and AI assistants',
    keywords: ['notion', 'google docs', 'chatgpt', 'claude', 'gemini', 'deepseek', 'canvas', 'moodle', 'google', 'onenote', 'logseq', 'typora', 'figma', 'zoom', 'perplexity', 'openai', 'anthropic'],
  },
]

export interface OcrAuditResult {
  status: 'SAFE' | 'WARNING' | 'UNRECOGNIZED'
  rawText: string
  matchedKeyword: string
  timestamp: number
}

export type WarningCount = 0 | 1 | 2 | 3

export type SensitivityLevel = 'LOOSE' | 'STANDARD' | 'STRICT'

export interface DetectedPhoneBox {
  originX: number
  originY: number
  width: number
  height: number
  score: number
}

export type DistractionSample =
  | { distracted: false; reason?: never; clearBuffer?: boolean }
  | { distracted: true; reason: ViolationReason; bufferLimitMs?: number; allowTrigger?: boolean }

export type UnlockResult =
  | { method: 'SQUAT'; repetitions: number }
  | { method: 'EYE_EXERCISE'; durationSeconds: number }

export interface FocusConfig {
  durationMinutes: number
  breaksEnabled: boolean
  breakIntervalMinutes: number
  breakDurationMinutes: number
  distractionBufferMs: number
  cooldownMs: number
  squatTarget: number
  pipEnabled: boolean
  sensitivity: SensitivityLevel
  gazePhoneBanEnabled: boolean
  phoneDetectionThreshold: number
  paperPhoneBufferMs: number
  paperLeftSeatBufferMs: number
  whitelistPresets: WhitelistPresetId[]
  customWhitelist: string[]
  disabledPresetKeywords: string[]
}

export interface ViolationEvent {
  id: number
  reason: ViolationReason
  timestamp: number
  outcome: 'WARNING' | 'ALARM_LOCKED'
}

export interface SessionStats {
  focusedMs: number
  distractedMs: number
  totalViolations: number
  violationCounts: Record<ViolationReason, number>
  squatsCompleted: number
  eyeExerciseSessionsCompleted: number
  eyeExerciseSeconds: number
}

export interface SessionSnapshot {
  state: SessionState
  mode: FocusMode
  config: FocusConfig
  sessionStartedAt: number | null
  sessionEndedAt: number | null
  sessionEndTimestamp: number | null
  nextBreakTimestamp: number | null
  breakEndTimestamp: number | null
  remainingMs: number
  breakRemainingMs: number
  warningCount: WarningCount
  remainingLives: WarningCount
  lastViolation: ViolationEvent | null
  violations: ViolationEvent[]
  cooldownRemainingMs: number
  distractionBufferMs: number
  distractionBufferLimitMs: number
  distractionReason: ViolationReason | null
  isDistracted: boolean
  detectedPhoneBoxes: DetectedPhoneBox[]
  ocrAuditResult: OcrAuditResult | null
  completedNaturally: boolean | null
  effectiveFocusRate: number
  stats: SessionStats
}

export type HeartbeatCommand = { type: 'START' | 'STOP' }

export interface HeartbeatTickMessage {
  type: 'TICK'
  timestamp: number
}

export const HEARTBEAT_INTERVAL_MS = 200

export const DEFAULT_FOCUS_CONFIG: FocusConfig = {
  durationMinutes: 40,
  breaksEnabled: false,
  breakIntervalMinutes: 40,
  breakDurationMinutes: 5,
  distractionBufferMs: 3000,
  cooldownMs: 3000,
  squatTarget: 10,
  pipEnabled: true,
  sensitivity: 'STANDARD',
  gazePhoneBanEnabled: false,
  phoneDetectionThreshold: 0.35,
  paperPhoneBufferMs: 1500,
  paperLeftSeatBufferMs: 5000,
  whitelistPresets: ['CODING', 'ACADEMIC', 'PRODUCTIVITY'],
  customWhitelist: [],
  disabledPresetKeywords: [],
}
