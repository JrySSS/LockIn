import {
  DEFAULT_FOCUS_CONFIG,
  type DetectedPhoneBox,
  type DistractionSample,
  type FocusConfig,
  type FocusMode,
  type OcrAuditResult,
  type SessionSnapshot,
  type SessionStats,
  type UnlockResult,
  type ViolationReason,
  type WarningCount,
  type SensitivityLevel,
  type WhitelistPresetId,
} from '../types/focus'

const MINUTE_MS = 60_000
const DISTRACTION_DECAY_RATE = 2

type SnapshotListener = (snapshot: SessionSnapshot) => void

function clampInteger(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function nonNegative(value: number, fallback: number) {
  return Number.isFinite(value) && value >= 0 ? value : fallback
}

export function normalizeFocusConfig(input: Partial<FocusConfig> = {}): FocusConfig {
  const merged = { ...DEFAULT_FOCUS_CONFIG, ...input }

  return {
    durationMinutes: clampInteger(merged.durationMinutes, 5, 240, DEFAULT_FOCUS_CONFIG.durationMinutes),
    breaksEnabled: merged.breaksEnabled,
    breakIntervalMinutes: clampInteger(
      merged.breakIntervalMinutes,
      20,
      60,
      DEFAULT_FOCUS_CONFIG.breakIntervalMinutes,
    ),
    breakDurationMinutes: clampInteger(
      merged.breakDurationMinutes,
      3,
      15,
      DEFAULT_FOCUS_CONFIG.breakDurationMinutes,
    ),
    distractionBufferMs: Math.max(1, nonNegative(merged.distractionBufferMs, DEFAULT_FOCUS_CONFIG.distractionBufferMs)),
    cooldownMs: nonNegative(merged.cooldownMs, DEFAULT_FOCUS_CONFIG.cooldownMs),
    squatTarget: clampInteger(merged.squatTarget, 5, 20, DEFAULT_FOCUS_CONFIG.squatTarget),
    pipEnabled: merged.pipEnabled,
    sensitivity: normalizeSensitivity(merged.sensitivity),
    gazePhoneBanEnabled: Boolean(merged.gazePhoneBanEnabled),
    phoneDetectionThreshold: normalizePhoneThreshold(merged.phoneDetectionThreshold),
    paperPhoneBufferMs: clampMs(merged.paperPhoneBufferMs, 500, 10_000, DEFAULT_FOCUS_CONFIG.paperPhoneBufferMs),
    paperLeftSeatBufferMs: clampMs(merged.paperLeftSeatBufferMs, 1000, 15_000, DEFAULT_FOCUS_CONFIG.paperLeftSeatBufferMs),
    whitelistPresets: normalizeWhitelistPresets(merged.whitelistPresets),
    customWhitelist: Array.isArray(merged.customWhitelist)
      ? merged.customWhitelist.filter((item): item is string => typeof item === 'string')
      : DEFAULT_FOCUS_CONFIG.customWhitelist,
    disabledPresetKeywords: Array.isArray(merged.disabledPresetKeywords)
      ? [...new Set(merged.disabledPresetKeywords.filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim().toLowerCase()).filter(Boolean))]
      : [],
  }
}

function normalizeWhitelistPresets(value: unknown): WhitelistPresetId[] {
  if (!Array.isArray(value)) return [...DEFAULT_FOCUS_CONFIG.whitelistPresets]
  return value.filter(
    (item): item is WhitelistPresetId => item === 'CODING' || item === 'ACADEMIC' || item === 'PRODUCTIVITY',
  )
}

function normalizeSensitivity(value: unknown): SensitivityLevel {
  return value === 'LOOSE' || value === 'STRICT' ? value : 'STANDARD'
}

function normalizePhoneThreshold(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_FOCUS_CONFIG.phoneDetectionThreshold
  return Math.round(Math.min(0.85, Math.max(0.2, value)) * 100) / 100
}

function clampMs(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback
  return Math.round(Math.min(max, Math.max(min, value)))
}

function createStats(): SessionStats {
  return {
    focusedMs: 0,
    distractedMs: 0,
    totalViolations: 0,
    violationCounts: {
      LEFT_SEAT: 0,
      HEAD_TURN: 0,
      HEAD_PITCH: 0,
      GAZE_OFF_SCREEN: 0,
      PHONE_DETECTED: 0,
      NON_WHITELIST_SITE: 0,
      SCREEN_SHARE_STOPPED: 0,
      EXIT_FULLSCREEN: 0,
      WINDOW_BLUR: 0,
    },
    squatsCompleted: 0,
    eyeExerciseSessionsCompleted: 0,
    eyeExerciseSeconds: 0,
  }
}

function createInitialSnapshot(config: FocusConfig, mode: FocusMode = 'GAZE_LOCK'): SessionSnapshot {
  return {
    state: 'IDLE',
    mode,
    config,
    sessionStartedAt: null,
    sessionEndedAt: null,
    sessionEndTimestamp: null,
    nextBreakTimestamp: null,
    breakEndTimestamp: null,
    remainingMs: config.durationMinutes * MINUTE_MS,
    breakRemainingMs: 0,
    warningCount: 0,
    remainingLives: 3,
    lastViolation: null,
    violations: [],
    cooldownRemainingMs: 0,
    distractionBufferMs: 0,
    distractionBufferLimitMs: config.distractionBufferMs,
    distractionReason: null,
    isDistracted: false,
    detectedPhoneBoxes: [],
    ocrAuditResult: null,
    completedNaturally: null,
    effectiveFocusRate: 1,
    stats: createStats(),
  }
}

export class FocusStateMachine {
  private config: FocusConfig
  private snapshot: SessionSnapshot
  private listeners = new Set<SnapshotListener>()
  private now: () => number
  private pausedAt: number | null = null
  private cooldownUntil = 0
  private lastSampleAt: number | null = null
  private lastFocusAccountingAt: number | null = null
  private currentlyDistracted = false

  constructor(config: Partial<FocusConfig> = {}, now: () => number = Date.now) {
    this.config = normalizeFocusConfig(config)
    this.snapshot = createInitialSnapshot(this.config)
    this.now = now
  }

  subscribe(listener: SnapshotListener) {
    this.listeners.add(listener)
    listener(this.getSnapshot())
    return () => this.listeners.delete(listener)
  }

  getSnapshot(now = this.now()): SessionSnapshot {
    const snapshot = this.snapshot
    const activeFocusMs = snapshot.stats.focusedMs + snapshot.stats.distractedMs
    const remainingMs =
      snapshot.state === 'FOCUSING' && snapshot.sessionEndTimestamp !== null
        ? Math.max(0, snapshot.sessionEndTimestamp - now)
        : snapshot.remainingMs
    const breakRemainingMs =
      snapshot.state === 'BREAKING' && snapshot.breakEndTimestamp !== null
        ? Math.max(0, snapshot.breakEndTimestamp - now)
        : 0

    return {
      ...snapshot,
      config: { ...snapshot.config },
      remainingMs,
      breakRemainingMs,
      remainingLives: (snapshot.state === 'ALARM_LOCKED' ? 0 : 3 - snapshot.warningCount) as WarningCount,
      cooldownRemainingMs: Math.max(0, this.cooldownUntil - now),
      effectiveFocusRate: activeFocusMs > 0 ? snapshot.stats.focusedMs / activeFocusMs : 1,
      violations: [...snapshot.violations],
      detectedPhoneBoxes: [...snapshot.detectedPhoneBoxes],
      stats: {
        ...snapshot.stats,
        violationCounts: { ...snapshot.stats.violationCounts },
      },
    }
  }

  setMode(mode: FocusMode, now = this.now()) {
    if (this.snapshot.state !== 'IDLE' && this.snapshot.state !== 'COMPLETED') return
    if (this.snapshot.mode === mode) return
    this.patch({ mode, detectedPhoneBoxes: [], ocrAuditResult: null })
    this.emit(now)
  }

  setDetectedPhoneBoxes(boxes: DetectedPhoneBox[], emit = true, now = this.now()) {
    this.patch({ detectedPhoneBoxes: boxes })
    if (emit) this.emit(now)
  }

  setOcrAuditResult(ocrAuditResult: OcrAuditResult | null, emit = true, now = this.now()) {
    this.patch({ ocrAuditResult })
    if (emit) this.emit(now)
  }

  updateWhitelist(
    whitelistPresets: WhitelistPresetId[],
    customWhitelist: string[],
    disabledPresetKeywords = this.config.disabledPresetKeywords,
    now = this.now(),
  ) {
    this.config = normalizeFocusConfig({ ...this.config, whitelistPresets, customWhitelist, disabledPresetKeywords })
    this.patch({ config: this.config })
    this.emit(now)
  }

  reportViolation(reason: ViolationReason, now = this.now()) {
    this.advanceClock(now)
    if (this.snapshot.state !== 'FOCUSING') return
    this.registerViolation(reason, now)
    this.emit(now)
  }

  start(config: Partial<FocusConfig> = {}, now = this.now()) {
    if (this.snapshot.state !== 'IDLE' && this.snapshot.state !== 'COMPLETED') return

    const activeMode = this.snapshot.mode
    this.config = normalizeFocusConfig({ ...this.config, ...config })
    this.snapshot = createInitialSnapshot(this.config, activeMode)
    const durationMs = this.config.durationMinutes * MINUTE_MS
    this.pausedAt = null
    this.cooldownUntil = 0
    this.lastSampleAt = null
    this.lastFocusAccountingAt = now
    this.currentlyDistracted = false
    this.patch({
      state: 'FOCUSING',
      sessionStartedAt: now,
      sessionEndTimestamp: now + durationMs,
      nextBreakTimestamp: this.config.breaksEnabled
        ? now + this.config.breakIntervalMinutes * MINUTE_MS
        : null,
      remainingMs: durationMs,
      completedNaturally: null,
    })
    this.emit(now)
  }

  tick(now = this.now()) {
    this.advanceClock(now)
    this.emit(now)
  }

  reportDistraction(sample: DistractionSample, now = this.now()) {
    this.advanceClock(now)
    if (this.snapshot.state !== 'FOCUSING') {
      this.emit(now)
      return
    }

    this.accountFocusTime(now)

    if (now < this.cooldownUntil) {
      this.lastSampleAt = now
      this.currentlyDistracted = false
      this.patch({
        distractionBufferMs: 0,
        distractionBufferLimitMs: this.config.distractionBufferMs,
        distractionReason: null,
        isDistracted: false,
      })
      this.emit(now)
      return
    }

    const previousSampleAt = this.lastSampleAt
    const sameDistraction = this.currentlyDistracted && sample.distracted && this.snapshot.distractionReason === sample.reason
    const elapsedMs = sameDistraction && previousSampleAt !== null ? Math.max(0, now - previousSampleAt) : 0
    this.lastSampleAt = now

    let bufferMs = this.snapshot.distractionBufferMs
    let bufferLimitMs = this.snapshot.distractionBufferLimitMs
    let reason = this.snapshot.distractionReason

    if (sample.distracted) {
      if (reason !== sample.reason) {
        bufferMs = 0
        reason = sample.reason
      }
      bufferLimitMs = Math.max(1, sample.bufferLimitMs ?? this.config.distractionBufferMs)
      bufferMs = Math.min(bufferLimitMs, bufferMs + elapsedMs)
      if (sample.allowTrigger === false && bufferMs >= bufferLimitMs) {
        bufferMs = Math.max(0, bufferLimitMs - 1)
      }
    } else {
      const recoveryMs = previousSampleAt === null ? 0 : Math.max(0, now - previousSampleAt)
      bufferMs = sample.clearBuffer ? 0 : Math.max(0, bufferMs - recoveryMs * DISTRACTION_DECAY_RATE)
      bufferLimitMs = this.config.distractionBufferMs
      if (bufferMs === 0) reason = null
    }

    this.currentlyDistracted = sample.distracted
    this.patch({
      distractionBufferMs: bufferMs,
      distractionBufferLimitMs: bufferLimitMs,
      distractionReason: reason,
      isDistracted: sample.distracted,
    })

    if (bufferMs >= bufferLimitMs && sample.distracted && sample.allowTrigger !== false && reason) {
      this.registerViolation(reason, now)
    }
    this.emit(now)
  }

  acknowledgeWarning(now = this.now()) {
    if (this.snapshot.state !== 'WARNING') return
    this.resumeFocusing(now)
    this.emit(now)
  }

  completeUnlock(result: UnlockResult, now = this.now()) {
    if (this.snapshot.state !== 'ALARM_LOCKED') return

    const stats = { ...this.snapshot.stats, violationCounts: { ...this.snapshot.stats.violationCounts } }
    if (result.method === 'SQUAT') {
      stats.squatsCompleted += result.repetitions
    } else {
      stats.eyeExerciseSessionsCompleted += 1
      stats.eyeExerciseSeconds += result.durationSeconds
    }

    this.patch({ stats, warningCount: 0 })
    this.resumeFocusing(now)
    this.emit(now)
  }

  endBreak(now = this.now()) {
    if (this.snapshot.state !== 'BREAKING') return
    this.resumeAfterBreak(now)
    this.emit(now)
  }

  endSession(now = this.now()) {
    if (this.snapshot.state === 'IDLE' || this.snapshot.state === 'COMPLETED' || this.snapshot.state === 'ALARM_LOCKED') return
    this.completeSession(now, false)
    this.emit(now)
  }

  reset(now = this.now()) {
    this.snapshot = createInitialSnapshot(this.config, this.snapshot.mode)
    this.pausedAt = null
    this.cooldownUntil = 0
    this.lastSampleAt = null
    this.lastFocusAccountingAt = null
    this.currentlyDistracted = false
    this.emit(now)
  }

  private advanceClock(now: number) {
    if (this.snapshot.state === 'FOCUSING') {
      const endAt = this.snapshot.sessionEndTimestamp
      if (endAt !== null && now >= endAt) {
        this.accountFocusTime(endAt)
        this.completeSession(now, true)
        return
      }

      if (this.snapshot.nextBreakTimestamp !== null && now >= this.snapshot.nextBreakTimestamp) {
        this.beginBreak(now)
        return
      }

      this.accountFocusTime(now)
      if (endAt !== null) this.patch({ remainingMs: Math.max(0, endAt - now) })
      return
    }

    if (
      this.snapshot.state === 'BREAKING' &&
      this.snapshot.breakEndTimestamp !== null &&
      now >= this.snapshot.breakEndTimestamp
    ) {
      this.resumeAfterBreak(now)
    }
  }

  private beginBreak(now: number) {
    if (this.snapshot.sessionEndTimestamp === null) return

    this.accountFocusTime(now)
    const durationMs = this.config.breakDurationMinutes * MINUTE_MS
    this.pausedAt = now
    this.lastFocusAccountingAt = null
    this.resetDistractionTracking()
    this.patch({
      state: 'BREAKING',
      remainingMs: Math.max(0, this.snapshot.sessionEndTimestamp - now),
      breakEndTimestamp: now + durationMs,
      breakRemainingMs: durationMs,
      distractionBufferMs: 0,
      distractionBufferLimitMs: this.config.distractionBufferMs,
      distractionReason: null,
      isDistracted: false,
      detectedPhoneBoxes: [],
    })
  }

  private resumeAfterBreak(now: number) {
    if (this.pausedAt === null || this.snapshot.sessionEndTimestamp === null) return

    const pauseMs = Math.max(0, now - this.pausedAt)
    const sessionEndTimestamp = this.snapshot.sessionEndTimestamp + pauseMs
    this.pausedAt = null
    this.lastFocusAccountingAt = now
    this.lastSampleAt = null
    this.currentlyDistracted = false
    this.patch({
      state: 'FOCUSING',
      sessionEndTimestamp,
      nextBreakTimestamp: now + this.config.breakIntervalMinutes * MINUTE_MS,
      breakEndTimestamp: null,
      breakRemainingMs: 0,
      remainingMs: Math.max(0, sessionEndTimestamp - now),
    })
  }

  private registerViolation(reason: ViolationReason, now: number) {
    const warningCount = (this.snapshot.warningCount + 1) as WarningCount
    const alarmLocked = warningCount === 3
    const outcome = alarmLocked ? 'ALARM_LOCKED' : 'WARNING'
    const event = {
      id: this.snapshot.stats.totalViolations + 1,
      reason,
      timestamp: now,
      outcome,
    } as const
    const stats = {
      ...this.snapshot.stats,
      totalViolations: event.id,
      violationCounts: {
        ...this.snapshot.stats.violationCounts,
        [reason]: this.snapshot.stats.violationCounts[reason] + 1,
      },
    }

    this.pauseCountdown(now)
    this.patch({
      state: outcome,
      warningCount,
      lastViolation: event,
      violations: [...this.snapshot.violations, event],
      stats,
    })
  }

  private pauseCountdown(now: number) {
    if (this.snapshot.sessionEndTimestamp === null) return

    this.accountFocusTime(now)
    this.pausedAt = now
    this.lastFocusAccountingAt = null
    this.resetDistractionTracking()
    this.patch({
      remainingMs: Math.max(0, this.snapshot.sessionEndTimestamp - now),
      distractionBufferMs: 0,
      distractionBufferLimitMs: this.config.distractionBufferMs,
      distractionReason: null,
      isDistracted: false,
      detectedPhoneBoxes: [],
    })
  }

  private resumeFocusing(now: number) {
    if (this.pausedAt === null || this.snapshot.sessionEndTimestamp === null) return

    const pauseMs = Math.max(0, now - this.pausedAt)
    const sessionEndTimestamp = this.snapshot.sessionEndTimestamp + pauseMs
    const nextBreakTimestamp =
      this.snapshot.nextBreakTimestamp === null ? null : this.snapshot.nextBreakTimestamp + pauseMs

    this.pausedAt = null
    this.cooldownUntil = now + this.config.cooldownMs
    this.lastFocusAccountingAt = now
    this.lastSampleAt = null
    this.currentlyDistracted = false
    this.patch({
      state: 'FOCUSING',
      sessionEndTimestamp,
      nextBreakTimestamp,
      remainingMs: Math.max(0, sessionEndTimestamp - now),
      distractionBufferMs: 0,
      distractionBufferLimitMs: this.config.distractionBufferMs,
      distractionReason: null,
      isDistracted: false,
      detectedPhoneBoxes: [],
    })
  }

  private completeSession(now: number, completedNaturally: boolean) {
    const remainingMs = completedNaturally ? 0 : this.getSnapshot(now).remainingMs
    if (this.snapshot.state === 'FOCUSING') {
      const endAt = this.snapshot.sessionEndTimestamp ?? now
      this.accountFocusTime(Math.min(now, endAt))
    }

    this.pausedAt = null
    this.cooldownUntil = 0
    this.lastFocusAccountingAt = null
    this.resetDistractionTracking()
    this.patch({
      state: 'COMPLETED',
      sessionEndedAt: now,
      nextBreakTimestamp: null,
      breakEndTimestamp: null,
      breakRemainingMs: 0,
      remainingMs,
      completedNaturally,
      cooldownRemainingMs: 0,
      distractionBufferMs: 0,
      distractionBufferLimitMs: this.config.distractionBufferMs,
      distractionReason: null,
      isDistracted: false,
      detectedPhoneBoxes: [],
    })
  }

  private accountFocusTime(now: number) {
    if (this.snapshot.state !== 'FOCUSING' || this.lastFocusAccountingAt === null) return

    const elapsedMs = Math.max(0, now - this.lastFocusAccountingAt)
    this.lastFocusAccountingAt = now
    if (elapsedMs === 0) return

    const stats = { ...this.snapshot.stats, violationCounts: { ...this.snapshot.stats.violationCounts } }
    if (this.currentlyDistracted) {
      stats.distractedMs += elapsedMs
    } else {
      stats.focusedMs += elapsedMs
    }
    this.patch({ stats })
  }

  private resetDistractionTracking() {
    this.lastSampleAt = null
    this.currentlyDistracted = false
  }

  private patch(patch: Partial<SessionSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch }
  }

  private emit(now: number) {
    const snapshot = this.getSnapshot(now)
    for (const listener of this.listeners) listener(snapshot)
  }
}
