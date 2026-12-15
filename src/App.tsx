import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CircleAlert, ShieldCheck, X } from 'lucide-react'
import { ActiveDashboard } from './components/ActiveDashboard'
import { AncientLockScreen } from './components/AncientLockScreen'
import { AlarmUnlockModal, type UnlockMethod } from './components/AlarmUnlockModal'
import { ModeNavbar } from './components/ModeNavbar'
import { SetupPanel, type CameraStatus, type EngineStatus } from './components/SetupPanel'
import { SummaryModal } from './components/SummaryModal'
import { WarningModal } from './components/WarningModal'
import { WelcomePanel } from './components/WelcomePanel'
import { I18nContext } from './i18n/I18nContext'
import { getTranslations, LANG_STORAGE_KEY, loadStoredLang, type AppLang } from './i18n/translations'
import { AudioEngine } from './core/audioEngine'
import { FocusStateMachine, normalizeFocusConfig } from './core/focusStateMachine'
import {
  captureTopStripAndAudit,
  getWhitelistKeywords,
  initOcrEngine,
  normalizeWhitelistEntry,
  OCR_AUDIT_INTERVAL_MS,
  parseWhitelistInput,
  terminateOcrEngine,
} from './core/ocrAuditEngine'
import { PipManager, getPipCapabilities, type PipMode } from './core/pipManager'
import {
  AUTO_CALIBRATION_DURATION_MS,
  VisionEngine,
  type EyeExerciseAnalysis,
  type GazeFrameAnalysis,
  type PaperModeFrameAnalysis,
  type PostureZone,
  type SquatAnalysis,
} from './core/visionEngine'
import type {
  FocusConfig,
  FocusMode,
  HeartbeatCommand,
  HeartbeatTickMessage,
  SessionSnapshot,
  UnlockResult,
} from './types/focus'

const CONFIG_STORAGE_KEY = 'lockin.focusConfig.v1'
const LAST_MODE_STORAGE_KEY = 'lockin.lastMode.v1'
const YOLO_THRESHOLD_MIGRATED_KEY = 'lockin.yolo11nThresholdMigrated.v1'
const HISTORY_STORAGE_KEY = 'lockin.sessionHistory.v1'
const THEME_STORAGE_KEY = 'lockin.theme.v1'

const VALID_FOCUS_MODES: FocusMode[] = ['GAZE_LOCK', 'PAPER_NO_PHONE', 'WEB_LOCKIN', 'ANCIENT_STUDY']

function loadStoredLastMode(): FocusMode | null {
  try {
    const stored = localStorage.getItem(LAST_MODE_STORAGE_KEY)
    return VALID_FOCUS_MODES.includes(stored as FocusMode) ? (stored as FocusMode) : null
  } catch {
    return null
  }
}

function saveStoredLastMode(mode: FocusMode) {
  try {
    localStorage.setItem(LAST_MODE_STORAGE_KEY, mode)
  } catch {
    // Mode persistence is optional when browser storage is unavailable.
  }
}

function loadStoredTheme(): 'dark' | 'light' {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

function loadStoredConfig(): FocusConfig {
  try {
    const stored = localStorage.getItem(CONFIG_STORAGE_KEY)
    const parsed = stored ? JSON.parse(stored) as Partial<FocusConfig> : {}
    if (!localStorage.getItem(YOLO_THRESHOLD_MIGRATED_KEY)) {
      localStorage.setItem(YOLO_THRESHOLD_MIGRATED_KEY, '1')
      if (parsed.phoneDetectionThreshold === 0.45) parsed.phoneDetectionThreshold = 0.35
    }
    return normalizeFocusConfig(parsed)
  } catch {
    return normalizeFocusConfig()
  }
}

function cameraErrorMessage(error: unknown, lang: AppLang) {
  const a = getTranslations(lang).app
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') return a.camNotAllowed
    if (error.name === 'NotFoundError') return a.camNotFound
    if (error.name === 'NotReadableError') return a.camNotReadable
  }
  return a.camFallback
}

function formatEngineErrorMessage(error: unknown, prefix: string, lang: AppLang) {
  const detail = error instanceof Error && error.message ? ` (${error.message})` : ''
  return `${prefix}${detail}. ${getTranslations(lang).app.retrySuffix}`
}

function screenErrorMessage(error: unknown, lang: AppLang) {
  const a = getTranslations(lang).app
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') return a.screenNotAllowed
    if (error.name === 'NotFoundError') return a.screenNotFound
    if (error.name === 'NotReadableError') return a.screenNotReadable
  }
  return a.screenFallback
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      window.setTimeout(() => reject(new Error(`${label} timed out`)), ms)
    }),
  ])
}

function hasLiveVideoTrack(mediaStream: MediaStream | null): mediaStream is MediaStream {
  return Boolean(mediaStream?.active && mediaStream.getVideoTracks().some((track) => track.readyState === 'live'))
}

function resolvePipZone(
  snapshot: SessionSnapshot,
  gazeAnalysis: GazeFrameAnalysis | null,
  paperAnalysis: PaperModeFrameAnalysis | null,
): PostureZone {
  if (snapshot.state !== 'FOCUSING' || snapshot.cooldownRemainingMs > 0) return 'NONE'
  if (snapshot.mode === 'WEB_LOCKIN') {
    return snapshot.ocrAuditResult?.status === 'SAFE' ? 'SAFE' : 'NONE'
  }
  if (snapshot.mode === 'PAPER_NO_PHONE') {
    if (!paperAnalysis?.frameReady) return 'NONE'
    if (paperAnalysis.isPhoneDetected) return 'RED'
    return paperAnalysis.isUserPresent ? 'SAFE' : 'YELLOW'
  }
  if (snapshot.mode === 'GAZE_LOCK') {
    if (!gazeAnalysis?.frameReady || gazeAnalysis.calibrating) return 'NONE'
    return gazeAnalysis.zone
  }
  return 'NONE'
}

function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(loadStoredTheme)
  const [lang, setLang] = useState<AppLang>(loadStoredLang)
  const t = useMemo(() => getTranslations(lang), [lang])
  const [config, setConfig] = useState<FocusConfig>(loadStoredConfig)
  const [lastUsedMode, setLastUsedMode] = useState<FocusMode | null>(loadStoredLastMode)
  const [showWelcome, setShowWelcome] = useState<boolean>(() => lastUsedMode === null)
  const [machine] = useState(() => {
    const instance = new FocusStateMachine(config)
    if (lastUsedMode) instance.setMode(lastUsedMode)
    return instance
  })
  const [vision] = useState(() => new VisionEngine({
    squatTarget: config.squatTarget,
    sensitivity: config.sensitivity,
    gazePhoneBanEnabled: config.gazePhoneBanEnabled,
    phoneDetectionThreshold: config.phoneDetectionThreshold,
    paperPhoneBufferMs: config.paperPhoneBufferMs,
    paperLeftSeatBufferMs: config.paperLeftSeatBufferMs,
  }))
  const [audio] = useState(() => new AudioEngine())
  const [pipMode, setPipMode] = useState<PipMode | null>(null)
  const [pip] = useState(() => new PipManager(setPipMode))
  const [snapshot, setSnapshot] = useState<SessionSnapshot>(() => machine.getSnapshot())
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null)
  const [screenStatus, setScreenStatus] = useState<CameraStatus>('IDLE')
  const [screenError, setScreenError] = useState('')
  const [screenSurface, setScreenSurface] = useState<string | null>(null)
  const [ocrPreview, setOcrPreview] = useState('')
  const [pendingUnlockResult, setPendingUnlockResult] = useState<UnlockResult | null>(null)
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('IDLE')
  const [cameraError, setCameraError] = useState('')
  const [engineStatus, setEngineStatus] = useState<EngineStatus>('IDLE')
  const [engineError, setEngineError] = useState('')
  const [gazeAnalysis, setGazeAnalysis] = useState<GazeFrameAnalysis | null>(null)
  const [paperAnalysis, setPaperAnalysis] = useState<PaperModeFrameAnalysis | null>(null)
  const [squatAnalysis, setSquatAnalysis] = useState<SquatAnalysis | null>(null)
  const [eyeAnalysis, setEyeAnalysis] = useState<EyeExerciseAnalysis | null>(null)
  const [unlockMethod, setUnlockMethod] = useState<UnlockMethod>('SQUAT')
  const [alarmMuted, setAlarmMuted] = useState(false)
  const [alarmPreviewing, setAlarmPreviewing] = useState(false)
  const [starting, setStarting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const pipCapabilities = useMemo(() => getPipCapabilities(), [])

  const inferenceVideoRef = useRef<HTMLVideoElement>(null)
  const screenVideoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const screenStreamRef = useRef<MediaStream | null>(null)
  const cameraPromiseRef = useRef<Promise<MediaStream> | null>(null)
  const screenPromiseRef = useRef<Promise<MediaStream> | null>(null)
  const configRef = useRef(config)
  const langRef = useRef(lang)
  const showWelcomeRef = useRef(showWelcome)
  const pendingUnlockResultRef = useRef<UnlockResult | null>(null)
  const ocrBusyRef = useRef(false)
  const nextOcrAuditAtRef = useRef(0)
  const workerRef = useRef<Worker | null>(null)
  const inferenceBusyRef = useRef(false)
  const retryInferenceAtRef = useRef(0)
  const unlockMethodRef = useRef(unlockMethod)
  const previousStateRef = useRef(snapshot.state)
  const unlockCompletingRef = useRef(false)
  const lastAncientEscapeAtRef = useRef(0)
  const lastAncientRafAtRef = useRef<number>(0)
  const savedSessionIdRef = useRef<string | null>(null)
  const userDisabledCameraRef = useRef(false)
  const alarmPreviewingRef = useRef(false)
  const alarmPreviewTimerRef = useRef<number | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      // Theme persistence is optional when browser storage is unavailable.
    }
  }, [theme])

  useEffect(() => {
    langRef.current = lang
    document.documentElement.lang = t.htmlLang
    document.title = t.pageTitle
    vision.setLanguage(lang)
    pip.setLanguage(lang)
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang)
    } catch {
      // Language persistence is optional when browser storage is unavailable.
    }
  }, [lang, pip, t.htmlLang, t.pageTitle, vision])

  useEffect(() => {
    configRef.current = config
  }, [config])

  useEffect(() => {
    showWelcomeRef.current = showWelcome
  }, [showWelcome])

  useEffect(() => {
    unlockMethodRef.current = unlockMethod
  }, [unlockMethod])

  useEffect(() => {
    const unsubscribe = machine.subscribe(setSnapshot)
    return () => {
      unsubscribe()
    }
  }, [machine])

  useEffect(() => {
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config))
    } catch {
      // Storage can be unavailable in private browsing; the session still works in memory.
    }
  }, [config])

  const handleEmergencyEnd = useCallback(() => {
    setStarting(false)
    audio.stopAlarm()
    machine.endSession()
    vision.setMode('IDLE')
  }, [audio, machine, vision])

  const isPaperMode = snapshot.mode === 'PAPER_NO_PHONE'
  const isAncientMode = snapshot.mode === 'ANCIENT_STUDY'
  const usesPaperVision = isPaperMode || isAncientMode

  const releaseCamera = useCallback(() => {
    const mediaStream = streamRef.current
    mediaStream?.getVideoTracks().forEach((track) => { track.onended = null })
    mediaStream?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (inferenceVideoRef.current) inferenceVideoRef.current.srcObject = null
    if (mountedRef.current) {
      setStream(null)
      setCameraStatus('IDLE')
      setCameraError('')
    }
  }, [])

  const handleDisableCamera = useCallback(() => {
    userDisabledCameraRef.current = true
    releaseCamera()
  }, [releaseCamera])

  const ensureCamera = useCallback(async () => {
    const currentStream = streamRef.current
    if (currentStream?.active && currentStream.getVideoTracks().some((track) => track.readyState === 'live')) {
      return currentStream
    }
    if (cameraPromiseRef.current) return cameraPromiseRef.current

    setCameraStatus('REQUESTING')
    setCameraError('')
    const request = (async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error(getTranslations(langRef.current).app.camUnsupported)
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: false,
      })
      if (!mountedRef.current || userDisabledCameraRef.current) {
        mediaStream.getTracks().forEach((item) => item.stop())
        throw new Error(getTranslations(langRef.current).app.camDisconnected)
      }
      streamRef.current = mediaStream
      const track = mediaStream.getVideoTracks()[0]
      if (track) {
        track.onended = () => {
          if (streamRef.current !== mediaStream) return
          streamRef.current = null
          if (mountedRef.current) {
            setStream(null)
            setCameraStatus('ERROR')
            setCameraError(getTranslations(langRef.current).app.camDisconnected)
          }
        }
      }
      const inferenceVideo = inferenceVideoRef.current
      if (inferenceVideo) {
        inferenceVideo.srcObject = mediaStream
        await inferenceVideo.play()
      }
      if (mountedRef.current && streamRef.current === mediaStream) {
        setStream(mediaStream)
        setCameraStatus('READY')
      }
      return mediaStream
    })()
    cameraPromiseRef.current = request

    try {
      return await request
    } catch (error) {
      if (mountedRef.current && !userDisabledCameraRef.current) {
        setCameraStatus('ERROR')
        setCameraError(cameraErrorMessage(error, langRef.current))
      }
      throw error
    } finally {
      if (cameraPromiseRef.current === request) cameraPromiseRef.current = null
    }
  }, [])

  const handleEnableCamera = useCallback(() => {
    userDisabledCameraRef.current = false
    void ensureCamera().catch(() => undefined)
  }, [ensureCamera])

  const requestAncientFullscreen = useCallback(async () => {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen()
  }, [])

  const prepareWebUnlock = useCallback(() => {
    const current = machine.getSnapshot()
    if (current.mode !== 'WEB_LOCKIN' || current.state !== 'ALARM_LOCKED') return
    unlockMethodRef.current = 'SQUAT'
    unlockCompletingRef.current = false
    pendingUnlockResultRef.current = null
    setPendingUnlockResult(null)
    setAlarmMuted(false)
    setUnlockMethod('SQUAT')
    setSquatAnalysis(null)
    setEyeAnalysis(null)
    setEngineStatus('LOADING')
    setEngineError('')
    vision.resetSquatCounter(current.config.squatTarget)
    vision.resetEyeExercise()
    vision.preloadUnlockAssets()
    void ensureCamera().catch(() => undefined)
  }, [ensureCamera, machine, vision])

  const prepareAncientUnlock = useCallback(() => {
    const current = machine.getSnapshot()
    if (current.mode !== 'ANCIENT_STUDY' || current.state !== 'ALARM_LOCKED') return
    unlockMethodRef.current = 'SQUAT'
    unlockCompletingRef.current = false
    pendingUnlockResultRef.current = null
    setPendingUnlockResult(null)
    setAlarmMuted(false)
    setUnlockMethod('SQUAT')
    setSquatAnalysis(null)
    setEyeAnalysis(null)
    setEngineStatus('LOADING')
    setEngineError('')
    vision.resetSquatCounter(current.config.squatTarget)
    vision.resetEyeExercise()
    vision.preloadUnlockAssets()
    void ensureCamera().catch(() => undefined)
  }, [ensureCamera, machine, vision])

  const reportAncientViolation = useCallback((reason: 'EXIT_FULLSCREEN' | 'WINDOW_BLUR', now = Date.now()) => {
    const current = machine.getSnapshot(now)
    if (current.mode !== 'ANCIENT_STUDY' || current.state !== 'FOCUSING') return
    if (now - lastAncientEscapeAtRef.current < 1500) return
    lastAncientEscapeAtRef.current = now
    machine.reportViolation(reason, now)
    prepareAncientUnlock()
  }, [machine, prepareAncientUnlock])

  const releaseScreenShare = useCallback((terminateEngine = false) => {
    const mediaStream = screenStreamRef.current
    mediaStream?.getVideoTracks().forEach((track) => { track.onended = null })
    mediaStream?.getTracks().forEach((track) => track.stop())
    screenStreamRef.current = null
    if (screenVideoRef.current) screenVideoRef.current.srcObject = null
    nextOcrAuditAtRef.current = 0
    if (terminateEngine) void terminateOcrEngine()
  }, [])

  const ensureScreenShare = useCallback(async (replace = false) => {
    const currentStream = screenStreamRef.current
    if (!replace && hasLiveVideoTrack(currentStream)) return currentStream
    if (screenPromiseRef.current) return screenPromiseRef.current

    if (currentStream) {
      currentStream.getVideoTracks().forEach((track) => { track.onended = null })
      currentStream.getTracks().forEach((track) => track.stop())
      screenStreamRef.current = null
    }

    setScreenStatus('REQUESTING')
    setScreenError('')
    setEngineError('')
    const request = (async () => {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error(getTranslations(langRef.current).app.screenUnsupported)
      const mediaStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 5 },
        audio: false,
      })
      const track = mediaStream.getVideoTracks()[0]
      if (!track) {
        mediaStream.getTracks().forEach((item) => item.stop())
        throw new Error(getTranslations(langRef.current).app.screenNoTrack)
      }

      if (!mountedRef.current || machine.getSnapshot().mode !== 'WEB_LOCKIN') {
        mediaStream.getTracks().forEach((item) => item.stop())
        throw new Error(getTranslations(langRef.current).app.screenStopped)
      }

      screenStreamRef.current = mediaStream
      const screenVideo = screenVideoRef.current
      if (screenVideo) {
        screenVideo.srcObject = mediaStream
        await screenVideo.play()
      }

      track.onended = () => {
        if (screenStreamRef.current !== mediaStream) return
        screenStreamRef.current = null
        if (screenVideoRef.current?.srcObject === mediaStream) screenVideoRef.current.srcObject = null
        nextOcrAuditAtRef.current = 0
        const current = machine.getSnapshot()
        if (mountedRef.current) {
          setScreenStream(null)
          setScreenSurface(null)
          setScreenStatus('ERROR')
          setScreenError(getTranslations(langRef.current).app.screenStopped)
          setOcrPreview('')
          if (current.state === 'IDLE') setEngineStatus('IDLE')
        }
        machine.setOcrAuditResult(null)
        if (current.mode === 'WEB_LOCKIN' && current.state === 'FOCUSING') {
          machine.reportViolation('SCREEN_SHARE_STOPPED')
          prepareWebUnlock()
        }
      }

      if (mountedRef.current) {
        setScreenStream(mediaStream)
        setScreenSurface(track.getSettings().displaySurface ?? null)
        setScreenStatus('READY')
        setEngineStatus('LOADING')
        setOcrPreview('')
        nextOcrAuditAtRef.current = 0
      }
      return mediaStream
    })()
    screenPromiseRef.current = request

    try {
      return await request
    } catch (error) {
      const failedStream = screenStreamRef.current
      failedStream?.getVideoTracks().forEach((track) => { track.onended = null })
      failedStream?.getTracks().forEach((track) => track.stop())
      if (failedStream) screenStreamRef.current = null
      if (mountedRef.current && machine.getSnapshot().mode === 'WEB_LOCKIN') {
        setScreenStream(null)
        setScreenStatus('ERROR')
        setScreenError(screenErrorMessage(error, langRef.current))
        setEngineStatus('IDLE')
      }
      throw error
    } finally {
      if (screenPromiseRef.current === request) screenPromiseRef.current = null
    }
  }, [machine, prepareWebUnlock])

  const stopScreenShare = useCallback((terminateEngine = false) => {
    releaseScreenShare(terminateEngine)
    setScreenStream(null)
    setScreenSurface(null)
    setScreenStatus('IDLE')
    setScreenError('')
    setOcrPreview('')
    if (machine.getSnapshot().ocrAuditResult) machine.setOcrAuditResult(null)
  }, [machine, releaseScreenShare])

  const runOcrAudit = useCallback(async (timestamp: number) => {
    const current = machine.getSnapshot(timestamp)
    const mediaStream = screenStreamRef.current
    const video = screenVideoRef.current
    if (
      current.mode !== 'WEB_LOCKIN' ||
      (current.state !== 'IDLE' && current.state !== 'FOCUSING') ||
      !hasLiveVideoTrack(mediaStream) ||
      !video ||
      video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      ocrBusyRef.current ||
      timestamp < nextOcrAuditAtRef.current
    ) return

    ocrBusyRef.current = true
    nextOcrAuditAtRef.current = timestamp + OCR_AUDIT_INTERVAL_MS
    setEngineStatus((status) => status === 'READY' ? 'READY' : 'LOADING')
    try {
      const frame = await captureTopStripAndAudit(video, getWhitelistKeywords(configRef.current), {
        isLockInFocused: document.visibilityState === 'visible' && document.hasFocus(),
        customWhitelist: configRef.current.customWhitelist,
        lang: langRef.current,
      })
      const latest = machine.getSnapshot()
      if (
        latest.mode !== 'WEB_LOCKIN' ||
        (latest.state !== 'IDLE' && latest.state !== 'FOCUSING') ||
        screenStreamRef.current !== mediaStream
      ) return

      if (frame.previewDataUrl) setOcrPreview(frame.previewDataUrl)
      const result = {
        status: frame.status,
        rawText: frame.rawText,
        matchedKeyword: frame.matchedKeyword,
        timestamp: frame.timestamp,
      }
      setEngineStatus('READY')
      setEngineError('')
      if (frame.status === 'UNRECOGNIZED') {
        if (!machine.getSnapshot().isDistracted) machine.setOcrAuditResult(result, true, frame.timestamp)
        return
      }

      machine.setOcrAuditResult(result, latest.state === 'IDLE', frame.timestamp)
      if (latest.state === 'IDLE') return
      if (frame.status === 'WARNING') {
        machine.reportDistraction({
          distracted: true,
          reason: 'NON_WHITELIST_SITE',
          bufferLimitMs: 3000,
        }, frame.timestamp)
      } else {
        machine.reportDistraction({ distracted: false, clearBuffer: true }, frame.timestamp)
      }
      prepareWebUnlock()
    } catch (error) {
      nextOcrAuditAtRef.current = Date.now() + 3000
      if (machine.getSnapshot().mode === 'WEB_LOCKIN' && screenStreamRef.current === mediaStream) {
        setEngineStatus('ERROR')
        const activeLang = langRef.current
        setEngineError(formatEngineErrorMessage(error, getTranslations(activeLang).app.ocrFailPrefix, activeLang))
      }
    } finally {
      ocrBusyRef.current = false
    }
  }, [machine, prepareWebUnlock])

  const completeUnlock = useCallback(async (result: Parameters<FocusStateMachine['completeUnlock']>[0]) => {
    if (unlockCompletingRef.current) return
    const current = machine.getSnapshot()
    if (current.state !== 'ALARM_LOCKED') return
    if (current.mode === 'WEB_LOCKIN' && !hasLiveVideoTrack(screenStreamRef.current)) {
      if (!pendingUnlockResultRef.current) {
        pendingUnlockResultRef.current = result
        setPendingUnlockResult(result)
      }
      return
    }

    unlockCompletingRef.current = true
    if (current.mode === 'ANCIENT_STUDY') {
      try {
        await requestAncientFullscreen()
      } catch {
        unlockCompletingRef.current = false
        pendingUnlockResultRef.current = result
        setPendingUnlockResult(result)
        return
      }
    }

    pendingUnlockResultRef.current = null
    setPendingUnlockResult(null)
    audio.stopAlarm()
    audio.playSuccess()
    machine.completeUnlock(result)
  }, [audio, machine, requestAncientFullscreen])

  const processTick = useCallback(async (timestamp: number) => {
    machine.tick(timestamp)
    const current = machine.getSnapshot(timestamp)
    if (showWelcomeRef.current && current.state === 'IDLE') return

    if (current.mode === 'ANCIENT_STUDY' && current.state === 'FOCUSING') {
      if (!document.fullscreenElement) {
        reportAncientViolation('EXIT_FULLSCREEN', timestamp)
        return
      }
      if (document.visibilityState !== 'visible') {
        reportAncientViolation('WINDOW_BLUR', timestamp)
        return
      }
      if (!document.hasFocus()) {
        reportAncientViolation('WINDOW_BLUR', timestamp)
        return
      }
      if (lastAncientRafAtRef.current > 0 && performance.now() - lastAncientRafAtRef.current > 1500) {
        reportAncientViolation('WINDOW_BLUR', timestamp)
        return
      }
    }

    if (current.mode === 'WEB_LOCKIN' && current.state === 'FOCUSING' && !hasLiveVideoTrack(screenStreamRef.current)) {
      machine.reportViolation('SCREEN_SHARE_STOPPED', timestamp)
      prepareWebUnlock()
      return
    }
    if (current.mode === 'WEB_LOCKIN' && (current.state === 'IDLE' || current.state === 'FOCUSING')) {
      void runOcrAudit(timestamp)
      return
    }
    if (current.state === 'ALARM_LOCKED' && pendingUnlockResultRef.current) return

    const shouldAnalyze = current.state === 'IDLE' || current.state === 'FOCUSING' || current.state === 'ALARM_LOCKED'
    const video = inferenceVideoRef.current
    if (
      !shouldAnalyze ||
      !streamRef.current ||
      !video ||
      video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      inferenceBusyRef.current ||
      timestamp < retryInferenceAtRef.current
    ) return

    inferenceBusyRef.current = true
    try {
      if (current.state === 'IDLE') {
        if (current.mode === 'PAPER_NO_PHONE' || current.mode === 'ANCIENT_STUDY') {
          if (vision.activeMode !== 'PAPER') setEngineStatus('LOADING')
          const analysis = await vision.detectPaperModeFrame(video, timestamp)
          const latestMode = machine.getSnapshot(timestamp).mode
          if (latestMode !== 'PAPER_NO_PHONE' && latestMode !== 'ANCIENT_STUDY') return
          if (analysis.frameReady) {
            setPaperAnalysis({
              ...analysis,
              distractionBufferMs: 0,
              distractionBufferProgress: 0,
              runtimeStatus: 'PAUSED',
            })
            setEngineStatus('READY')
            setEngineError('')
          }
          return
        }

        if (vision.activeMode !== 'GAZE') setEngineStatus('LOADING')
        const analysis = await vision.analyzeGaze(video, timestamp)
        if (machine.getSnapshot(timestamp).mode !== 'GAZE_LOCK') return
        if (analysis.frameReady) {
          setGazeAnalysis({
            ...analysis,
            distractionBufferMs: 0,
            distractionBufferProgress: 0,
            runtimeStatus: 'PAUSED',
          })
          setEngineStatus('READY')
          setEngineError('')
        }
        return
      }

      if (current.state === 'FOCUSING') {
        if (current.mode === 'PAPER_NO_PHONE' || current.mode === 'ANCIENT_STUDY') {
          if (vision.activeMode !== 'PAPER') setEngineStatus('LOADING')
          const analysis = await vision.processPaperModeFrame(video, machine, timestamp)
          setPaperAnalysis(analysis)
          const latest = machine.getSnapshot(timestamp)
          if (latest.state === 'ALARM_LOCKED') {
            unlockMethodRef.current = 'SQUAT'
            unlockCompletingRef.current = false
            setAlarmMuted(false)
            setUnlockMethod('SQUAT')
            setSquatAnalysis(null)
            setEyeAnalysis(null)
            setEngineStatus('LOADING')
            vision.resetSquatCounter(latest.config.squatTarget)
            vision.resetEyeExercise()
          } else if (analysis.frameReady) {
            setEngineStatus('READY')
            setEngineError('')
          }
          return
        }

        if (vision.activeMode !== 'GAZE') setEngineStatus('LOADING')
        const analysis = await vision.processGazeFrame(video, machine, timestamp)
        setGazeAnalysis(analysis)
        const latest = machine.getSnapshot(timestamp)
        if (latest.state === 'ALARM_LOCKED') {
          unlockMethodRef.current = 'SQUAT'
          unlockCompletingRef.current = false
          setAlarmMuted(false)
          setUnlockMethod('SQUAT')
          setSquatAnalysis(null)
          setEyeAnalysis(null)
          setEngineStatus('LOADING')
          vision.resetSquatCounter(latest.config.squatTarget)
          vision.resetEyeExercise()
        } else if (analysis.frameReady) {
          setEngineStatus('READY')
          setEngineError('')
        }
        return
      }

      if (unlockMethodRef.current === 'SQUAT') {
        if (vision.activeMode !== 'SQUAT') setEngineStatus('LOADING')
        const analysis = await vision.analyzeSquat(video, timestamp)
        setSquatAnalysis(analysis)
        if (analysis.frameReady) {
          setEngineStatus('READY')
          setEngineError('')
        }
        if (analysis.countedThisFrame) audio.playSuccess()
        if (analysis.completed) await completeUnlock({ method: 'SQUAT', repetitions: analysis.count })
      } else {
        if (vision.activeMode !== 'EYE_EXERCISE') setEngineStatus('LOADING')
        const analysis = await vision.analyzeEyeExercise(video, timestamp)
        setEyeAnalysis(analysis)
        if (analysis.frameReady) {
          setEngineStatus('READY')
          setEngineError('')
        }
        if (analysis.completed) {
          await completeUnlock({ method: 'EYE_EXERCISE', durationSeconds: Math.round(analysis.elapsedMs / 1000) })
        }
      }
    } catch (error) {
      retryInferenceAtRef.current = Date.now() + 3000
      setEngineStatus('ERROR')
      const activeLang = langRef.current
      setEngineError(formatEngineErrorMessage(error, getTranslations(activeLang).app.aiFailPrefix, activeLang))
    } finally {
      inferenceBusyRef.current = false
    }
  }, [audio, completeUnlock, machine, prepareWebUnlock, reportAncientViolation, runOcrAudit, vision])

  const handleScreenShareRecovery = useCallback(async () => {
    try {
      await ensureScreenShare()
      await initOcrEngine()
      setEngineStatus('READY')
      setEngineError('')
      const current = machine.getSnapshot()
      if (current.state === 'WARNING' && current.mode === 'WEB_LOCKIN') {
        machine.acknowledgeWarning()
        return
      }
      const pending = pendingUnlockResultRef.current
      if (current.state === 'ALARM_LOCKED' && pending) {
        pendingUnlockResultRef.current = null
        setPendingUnlockResult(null)
        completeUnlock(pending)
      }
    } catch {
      setNotice(getTranslations(langRef.current).app.screenNotReadyNotice)
    }
  }, [completeUnlock, ensureScreenShare, machine])

  const handleAncientRestore = useCallback(async () => {
    setNotice(null)
    try {
      await requestAncientFullscreen()
      lastAncientEscapeAtRef.current = Date.now()
      const current = machine.getSnapshot()
      if (current.mode !== 'ANCIENT_STUDY') return
      if (current.state === 'WARNING') {
        audio.stopAlarm()
        machine.acknowledgeWarning()
        return
      }
      const pending = pendingUnlockResultRef.current
      if (current.state === 'ALARM_LOCKED' && pending) {
        unlockCompletingRef.current = false
        await completeUnlock(pending)
        return
      }
      if (current.state === 'FOCUSING') audio.stopAlarm()
    } catch {
      setNotice(getTranslations(langRef.current).app.fullscreenNotReadyNotice)
    }
  }, [audio, completeUnlock, machine, requestAncientFullscreen])

  useEffect(() => {
    const worker = new Worker(new URL('./workers/heartbeat.worker.ts', import.meta.url), { type: 'module' })
    workerRef.current = worker
    worker.onmessage = (event: MessageEvent<HeartbeatTickMessage>) => {
      if (document.visibilityState === 'visible' && machine.getSnapshot().state === 'ALARM_LOCKED') return
      if (event.data.type === 'TICK') void processTick(event.data.timestamp)
    }
    const command: HeartbeatCommand = { type: 'START' }
    worker.postMessage(command)
    return () => {
      worker.postMessage({ type: 'STOP' } satisfies HeartbeatCommand)
      worker.terminate()
      workerRef.current = null
    }
  }, [machine, processTick])

  useEffect(() => {
    if (snapshot.state !== 'ALARM_LOCKED') return

    let lastTickAt = -Infinity
    const tick = (timestamp: number) => {
      if (timestamp - lastTickAt >= 66 && !inferenceBusyRef.current) {
        lastTickAt = timestamp
        void processTick(Date.now())
      }
      frameId = requestAnimationFrame(tick)
    }
    let frameId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frameId)
  }, [processTick, snapshot.state])

  const pipZone = useMemo(
    () => resolvePipZone(snapshot, gazeAnalysis, paperAnalysis),
    [gazeAnalysis, paperAnalysis, snapshot],
  )

  useEffect(() => {
    pip.update(snapshot, pipZone)
  }, [pip, pipZone, snapshot])

  useEffect(() => {
    if (snapshot.mode !== 'ANCIENT_STUDY' || snapshot.state !== 'FOCUSING') return

    lastAncientRafAtRef.current = performance.now()
    const updateHeartbeat = () => {
      lastAncientRafAtRef.current = performance.now()
      frameId = requestAnimationFrame(updateHeartbeat)
    }
    let frameId = requestAnimationFrame(updateHeartbeat)
    return () => {
      cancelAnimationFrame(frameId)
      lastAncientRafAtRef.current = 0
    }
  }, [snapshot.mode, snapshot.state])

  useEffect(() => {
    if (snapshot.mode !== 'ANCIENT_STUDY' || snapshot.state !== 'FOCUSING') return

    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) reportAncientViolation('EXIT_FULLSCREEN')
    }
    const handleWindowBlur = () => reportAncientViolation('WINDOW_BLUR')
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') reportAncientViolation('WINDOW_BLUR')
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F11' || event.key === 'Tab' || event.key === 'Alt') {
        event.preventDefault()
      }
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }

    document.addEventListener('fullscreenchange', handleFullscreenChange)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('blur', handleWindowBlur)
    window.addEventListener('pagehide', handleWindowBlur)
    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('beforeunload', handleBeforeUnload)

    if (!document.fullscreenElement) reportAncientViolation('EXIT_FULLSCREEN')

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('blur', handleWindowBlur)
      window.removeEventListener('pagehide', handleWindowBlur)
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [reportAncientViolation, snapshot.mode, snapshot.state])

  useEffect(() => {
    if (
      snapshot.mode !== 'ANCIENT_STUDY' ||
      snapshot.state === 'IDLE' ||
      snapshot.state === 'COMPLETED'
    ) return

    const stopBlurAlarmAfterReturn = () => {
      const current = machine.getSnapshot()
      if (
        current.state === 'WARNING' &&
        (current.lastViolation?.reason === 'WINDOW_BLUR' || current.lastViolation?.reason === 'EXIT_FULLSCREEN') &&
        document.visibilityState === 'visible' &&
        document.hasFocus() &&
        document.fullscreenElement
      ) audio.stopAlarm()
    }
    window.addEventListener('focus', stopBlurAlarmAfterReturn)
    document.addEventListener('visibilitychange', stopBlurAlarmAfterReturn)
    document.addEventListener('fullscreenchange', stopBlurAlarmAfterReturn)
    return () => {
      window.removeEventListener('focus', stopBlurAlarmAfterReturn)
      document.removeEventListener('visibilitychange', stopBlurAlarmAfterReturn)
      document.removeEventListener('fullscreenchange', stopBlurAlarmAfterReturn)
    }
  }, [audio, machine, snapshot.mode, snapshot.state])

  useEffect(() => {
    const previous = previousStateRef.current
    if (previous === snapshot.state) return

    if (snapshot.state === 'WARNING') {
      audio.playWarning()
      if (
        snapshot.mode === 'ANCIENT_STUDY' &&
        (snapshot.lastViolation?.reason === 'WINDOW_BLUR' || snapshot.lastViolation?.reason === 'EXIT_FULLSCREEN') &&
        (document.visibilityState === 'hidden' || !document.hasFocus() || !document.fullscreenElement)
      ) audio.startAlarm()
      void vision.setMode('IDLE')
    }
    if (snapshot.state === 'ALARM_LOCKED') {
      audio.setAlarmMuted(false)
      audio.startAlarm()
      try {
        window.focus()
      } catch {
        // Browsers may ignore focus requests not initiated by a user gesture.
      }
    }
    if (
      (previous === 'ALARM_LOCKED' || (previous === 'WARNING' && snapshot.mode === 'ANCIENT_STUDY')) &&
      snapshot.state !== 'ALARM_LOCKED'
    ) audio.stopAlarm()
    if (snapshot.state === 'BREAKING') {
      void vision.setMode('IDLE')
    }
    if (snapshot.state === 'COMPLETED') {
      audio.stopAlarm()
      void pip.close()
      void vision.setMode('IDLE')
      releaseCamera()
      if (snapshot.mode === 'WEB_LOCKIN') releaseScreenShare(true)
      if (snapshot.mode === 'ANCIENT_STUDY' && document.fullscreenElement) {
        void document.exitFullscreen().catch(() => undefined)
      }
    }
    previousStateRef.current = snapshot.state
  }, [audio, pip, releaseCamera, releaseScreenShare, snapshot.lastViolation?.reason, snapshot.mode, snapshot.state, vision])

  useEffect(() => {
    if (snapshot.state !== 'COMPLETED' || snapshot.sessionStartedAt === null) return
    const sessionId = `${snapshot.sessionStartedAt}-${snapshot.sessionEndedAt ?? 0}`
    if (savedSessionIdRef.current === sessionId) return
    savedSessionIdRef.current = sessionId
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) ?? '[]')
      const history = Array.isArray(parsed) ? parsed : []
      const record = { ...snapshot, savedAt: Date.now() }
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify([record, ...history].slice(0, 50)))
    } catch {
      // A blocked or full localStorage must not prevent the summary from being shown.
    }
  }, [snapshot])

  useEffect(() => {
    mountedRef.current = true
    if (!showWelcomeRef.current && machine.getSnapshot().mode !== 'WEB_LOCKIN' && !userDisabledCameraRef.current) {
      void ensureCamera().catch(() => undefined)
    }
    return () => {
      mountedRef.current = false
      streamRef.current?.getVideoTracks().forEach((track) => { track.onended = null })
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
      screenStreamRef.current?.getVideoTracks().forEach((track) => { track.onended = null })
      screenStreamRef.current?.getTracks().forEach((track) => track.stop())
      screenStreamRef.current = null
      void terminateOcrEngine()
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
      if (alarmPreviewTimerRef.current !== null) {
        window.clearTimeout(alarmPreviewTimerRef.current)
        alarmPreviewTimerRef.current = null
      }
      alarmPreviewingRef.current = false
      vision.dispose()
      void audio.dispose()
      void pip.close()
    }
  }, [audio, ensureCamera, machine, pip, vision])

  const stopAlarmPreview = useCallback(() => {
    if (alarmPreviewTimerRef.current !== null) {
      window.clearTimeout(alarmPreviewTimerRef.current)
      alarmPreviewTimerRef.current = null
    }
    if (alarmPreviewingRef.current) {
      alarmPreviewingRef.current = false
      audio.stopAlarm()
    }
    setAlarmPreviewing(false)
  }, [audio])

  const handleToggleAlarmPreview = useCallback(async () => {
    if (alarmPreviewingRef.current) {
      stopAlarmPreview()
      return
    }
    await audio.unlock()
    audio.setAlarmMuted(false)
    audio.startAlarm()
    alarmPreviewingRef.current = true
    setAlarmPreviewing(true)
    alarmPreviewTimerRef.current = window.setTimeout(() => {
      alarmPreviewTimerRef.current = null
      alarmPreviewingRef.current = false
      audio.stopAlarm()
      if (mountedRef.current) setAlarmPreviewing(false)
    }, 9000)
  }, [audio, stopAlarmPreview])

  const handleStart = useCallback(async () => {
    if (starting) return
    stopAlarmPreview()
    setStarting(true)
    setNotice(null)
    const normalized = normalizeFocusConfig(config)
    const activeMode = machine.getSnapshot().mode
    const isAncient = activeMode === 'ANCIENT_STUDY'

    // Request fullscreen and PiP before the first await to preserve user-activation state.
    const fullscreenTask = isAncient
      ? requestAncientFullscreen().then(
        () => ({ error: null as unknown }),
        (error: unknown) => ({ error }),
      )
      : Promise.resolve({ error: null as unknown })
    if (isAncient) void pip.close()
    const pipTask = !isAncient && normalized.pipEnabled ? pip.open(machine.getSnapshot()) : Promise.resolve(null)
    const audioTask = audio.unlock()
    try {
      if (activeMode !== 'WEB_LOCKIN') {
        await ensureCamera()
      }
      if (isAncient) {
        const { error } = await fullscreenTask
        if (error) throw error
      }
      if (activeMode === 'WEB_LOCKIN') {
        await ensureScreenShare()
        setEngineStatus('LOADING')
        await initOcrEngine()
        setEngineStatus('READY')
      }
      configRef.current = normalized
      setConfig(normalized)
      vision.setSquatTarget(normalized.squatTarget)
      vision.setSensitivity(normalized.sensitivity)
      vision.setGazePhoneBanEnabled(normalized.gazePhoneBanEnabled)
      vision.setPhoneDetectionThreshold(normalized.phoneDetectionThreshold)
      vision.setPaperBuffers(normalized.paperPhoneBufferMs, normalized.paperLeftSeatBufferMs)
      const isPaperVisionMode = activeMode === 'PAPER_NO_PHONE' || activeMode === 'ANCIENT_STUDY'
      if (isPaperVisionMode) {
        vision.resetPaperTracking()
        void vision.initObjectDetector()
      } else if (activeMode === 'GAZE_LOCK') {
        vision.resetPaperTracking()
        if (normalized.gazePhoneBanEnabled) void vision.initObjectDetector()
        vision.startCalibration(AUTO_CALIBRATION_DURATION_MS, Date.now())
      }
      vision.preloadUnlockAssets()
      lastAncientEscapeAtRef.current = 0
      machine.start(normalized)
      setStarting(false)
      if (isAncient) {
        lastAncientEscapeAtRef.current = Date.now()
        lastAncientRafAtRef.current = performance.now()
        try { window.focus() } catch {}
      }
      const activeAppT = getTranslations(langRef.current).app
      const [audioResult, pipResult] = await Promise.allSettled([
        withTimeout(audioTask, 1500, 'Audio unlock'),
        withTimeout(pipTask, 3200, 'Picture-in-Picture'),
      ])
      if (pipResult.status === 'rejected') {
        setNotice(activeAppT.pipStartFailNotice)
      } else if (audioResult.status === 'rejected') {
        setNotice(activeAppT.audioBlockedNotice)
      }
    } catch {
      if (isAncient && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
      const activeAppT = getTranslations(langRef.current).app
      setNotice(isAncient
        ? activeAppT.startFailAncient
        : activeMode === 'WEB_LOCKIN'
          ? activeAppT.startFailWeb
          : activeAppT.startFailDefault)
    } finally {
      setStarting(false)
    }
  }, [audio, config, ensureCamera, ensureScreenShare, machine, pip, requestAncientFullscreen, starting, stopAlarmPreview, vision])

  const handleOpenPip = useCallback(async () => {
    try {
      const current = machine.getSnapshot()
      await pip.open(current, resolvePipZone(current, gazeAnalysis, paperAnalysis))
      setNotice(null)
    } catch {
      setNotice(getTranslations(langRef.current).app.pipOpenFail)
    }
  }, [gazeAnalysis, machine, paperAnalysis, pip])

  const handleConfigChange = useCallback((nextConfig: FocusConfig) => {
    setConfig(nextConfig)
    vision.setSensitivity(nextConfig.sensitivity)
    vision.setGazePhoneBanEnabled(nextConfig.gazePhoneBanEnabled)
    vision.setPhoneDetectionThreshold(nextConfig.phoneDetectionThreshold)
    vision.setPaperBuffers(nextConfig.paperPhoneBufferMs, nextConfig.paperLeftSeatBufferMs)
    if (!nextConfig.pipEnabled) void pip.close()
  }, [pip, vision])

  const handleAddWhitelistKeyword = useCallback((value: string) => {
    const entries = parseWhitelistInput(value)
    const current = machine.getSnapshot()
    if (
      !entries.length ||
      current.mode !== 'WEB_LOCKIN' ||
      current.state !== 'FOCUSING' ||
      current.isDistracted ||
      current.cooldownRemainingMs > 0
    ) return

    const activeConfig = configRef.current
    const existing = new Set(activeConfig.customWhitelist.map(normalizeWhitelistEntry).filter(Boolean))
    const added = entries.filter((keyword) => !existing.has(keyword))
    if (!added.length) return
    const customWhitelist = [...existing, ...added]
    const nextConfig = { ...activeConfig, customWhitelist }
    configRef.current = nextConfig
    setConfig(nextConfig)
    machine.updateWhitelist(nextConfig.whitelistPresets, customWhitelist, nextConfig.disabledPresetKeywords)
    nextOcrAuditAtRef.current = 0
    setNotice(getTranslations(langRef.current).app.whitelistAdded(added))
  }, [machine])

  const handleOpenWelcome = useCallback(() => {
    const current = machine.getSnapshot()
    if (starting || (current.state !== 'IDLE' && current.state !== 'COMPLETED')) return
    stopAlarmPreview()
    showWelcomeRef.current = true
    setShowWelcome(true)
  }, [machine, starting, stopAlarmPreview])

  const handleSelectMode = useCallback((nextMode: FocusMode) => {
    stopAlarmPreview()
    showWelcomeRef.current = false
    setShowWelcome(false)
    setLastUsedMode(nextMode)
    saveStoredLastMode(nextMode)
    const previousMode = machine.getSnapshot().mode
    if (previousMode === 'WEB_LOCKIN' && nextMode !== 'WEB_LOCKIN') stopScreenShare(true)
    machine.setMode(nextMode)
    vision.resetPaperTracking()
    setGazeAnalysis(null)
    setPaperAnalysis(null)
    setSquatAnalysis(null)
    setEyeAnalysis(null)
    pendingUnlockResultRef.current = null
    setPendingUnlockResult(null)
    setEngineError('')
    retryInferenceAtRef.current = 0
    if (nextMode === 'WEB_LOCKIN') {
      setEngineStatus(hasLiveVideoTrack(screenStreamRef.current) ? 'LOADING' : 'IDLE')
    } else if (hasLiveVideoTrack(streamRef.current)) {
      setEngineStatus('LOADING')
    } else {
      setEngineStatus('IDLE')
      if (!userDisabledCameraRef.current) void ensureCamera().catch(() => undefined)
    }
    if (nextMode === 'ANCIENT_STUDY') void pip.close()
    handleEmergencyEnd()
  }, [ensureCamera, handleEmergencyEnd, machine, pip, stopAlarmPreview, stopScreenShare, vision])

  const handleRecalibrate = useCallback(() => {
    vision.startCalibration(AUTO_CALIBRATION_DURATION_MS)
  }, [vision])

  const handleToggleAlarmMute = useCallback(() => {
    setAlarmMuted((muted) => {
      audio.setAlarmMuted(!muted)
      return !muted
    })
  }, [audio])

  const handleUnlockMethod = useCallback((method: UnlockMethod) => {
    if (method === unlockMethodRef.current) return
    unlockMethodRef.current = method
    setUnlockMethod(method)
    unlockCompletingRef.current = false
    setSquatAnalysis(null)
    setEyeAnalysis(null)
    setEngineStatus('LOADING')
    setEngineError('')
    if (method === 'SQUAT') vision.resetSquatCounter(machine.getSnapshot().config.squatTarget)
    else vision.resetEyeExercise()
    void vision.setMode(method).catch((error: unknown) => {
      setEngineStatus('ERROR')
      const activeLang = langRef.current
      setEngineError(formatEngineErrorMessage(error, getTranslations(activeLang).app.unlockFailPrefix, activeLang))
      retryInferenceAtRef.current = Date.now() + 3000
    })
  }, [machine, vision])

  const handleRestart = useCallback(() => {
    setStarting(false)
    stopScreenShare()
    setConfig(snapshot.config)
    machine.reset()
    vision.resetCalibration()
    vision.resetPaperTracking()
    setGazeAnalysis(null)
    setPaperAnalysis(null)
    setSquatAnalysis(null)
    setEyeAnalysis(null)
    pendingUnlockResultRef.current = null
    setPendingUnlockResult(null)
    setEngineStatus('IDLE')
    setEngineError('')
    setNotice(null)
    savedSessionIdRef.current = null
    if (snapshot.mode !== 'WEB_LOCKIN' && !userDisabledCameraRef.current) void ensureCamera().catch(() => undefined)
  }, [ensureCamera, machine, snapshot.config, snapshot.mode, stopScreenShare, vision])

  const isAncientSession = isAncientMode && snapshot.state !== 'IDLE' && snapshot.state !== 'COMPLETED'
  const isSessionView = !isAncientMode && (snapshot.state === 'FOCUSING' || snapshot.state === 'BREAKING' || snapshot.state === 'WARNING')
  const activeGazeAnalysis = snapshot.state === 'IDLE' || snapshot.state === 'FOCUSING' ? gazeAnalysis : null
  const activePaperAnalysis = usesPaperVision && (snapshot.state === 'IDLE' || snapshot.state === 'FOCUSING') ? paperAnalysis : null
  const webScreenShareRequired = snapshot.mode === 'WEB_LOCKIN' && !hasLiveVideoTrack(screenStream)
  const ancientFullscreenRestoreRequired = isAncientMode && pendingUnlockResult !== null

  const toggleLang = useCallback(() => {
    setLang((current) => current === 'en' ? 'zh' : 'en')
  }, [])

  const i18nValue = useMemo(() => ({ lang, t, toggleLang }), [lang, t, toggleLang])

  return (
    <I18nContext.Provider value={i18nValue}>
      <div className="app-shell relative overflow-x-hidden">
      <div className="relative">
        {!isAncientSession && (
          <ModeNavbar
            activeMode={snapshot.mode}
            showWelcome={showWelcome}
            sessionActive={starting || snapshot.state !== 'IDLE'}
            onOpenWelcome={handleOpenWelcome}
            onSelectMode={handleSelectMode}
            theme={theme}
            onToggleTheme={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
          />
        )}

        {snapshot.state === 'IDLE' && showWelcome && (
          <WelcomePanel
            lastUsedMode={lastUsedMode}
            onSelectMode={handleSelectMode}
          />
        )}

        {snapshot.state === 'IDLE' && !showWelcome && (
          <SetupPanel
            mode={snapshot.mode}
            config={config}
            onConfigChange={handleConfigChange}
            onStart={() => void handleStart()}
            onEnableCamera={handleEnableCamera}
            onDisableCamera={handleDisableCamera}
            onRecalibrate={handleRecalibrate}
            onPreviewPip={() => void handleOpenPip()}
            onEnableScreenShare={() => void ensureScreenShare(true).catch(() => undefined)}
            alarmPreviewing={alarmPreviewing}
            onToggleAlarmPreview={() => void handleToggleAlarmPreview()}
            stream={stream}
            screenStream={screenStream}
            screenStatus={screenStatus}
            screenError={screenError}
            screenSurface={screenSurface}
            ocrPreview={ocrPreview}
            ocrAuditResult={snapshot.ocrAuditResult}
            analysis={activeGazeAnalysis}
            paperAnalysis={activePaperAnalysis}
            cameraStatus={cameraStatus}
            cameraError={cameraError}
            engineStatus={engineStatus}
            engineError={engineError}
            pipCapabilities={pipCapabilities}
            starting={starting}
          />
        )}

        {isAncientSession && (
          <AncientLockScreen
            snapshot={snapshot}
            analysis={activePaperAnalysis}
            stream={stream}
            onEndSession={handleEmergencyEnd}
            onRestore={() => void handleAncientRestore()}
          />
        )}

        {isSessionView && (
          <ActiveDashboard
            snapshot={snapshot}
            stream={stream}
            analysis={activeGazeAnalysis}
            paperAnalysis={activePaperAnalysis}
            ocrPreview={ocrPreview}
            pipMode={pipMode}
            onOpenPip={() => void handleOpenPip()}
            onEnableCamera={handleEnableCamera}
            onDisableCamera={handleDisableCamera}
            onAddWhitelistKeyword={handleAddWhitelistKeyword}
            onEndSession={() => machine.endSession()}
            onEndBreak={() => machine.endBreak()}
          />
        )}

        {snapshot.state === 'IDLE' && (
          <footer className="app-footer">
            <ShieldCheck size={12} /> LockIn · {showWelcome ? t.app.footerWelcome : snapshot.mode === 'WEB_LOCKIN' ? t.app.footerWeb : snapshot.mode === 'ANCIENT_STUDY' ? t.app.footerAncient : snapshot.mode === 'PAPER_NO_PHONE' ? t.app.footerPaper : t.app.footerGaze} · {t.app.footerTail}
          </footer>
        )}

        {snapshot.state === 'WARNING' && !isAncientMode && (
          <WarningModal
            snapshot={snapshot}
            onAcknowledge={webScreenShareRequired
              ? () => void handleScreenShareRecovery()
              : () => machine.acknowledgeWarning()}
            screenShareRequired={webScreenShareRequired}
            screenShareRequesting={screenStatus === 'REQUESTING'}
          />
        )}
        {snapshot.state === 'ALARM_LOCKED' && (
          <AlarmUnlockModal
            snapshot={snapshot}
            stream={stream}
            method={unlockMethod}
            onMethodChange={handleUnlockMethod}
            squatAnalysis={squatAnalysis}
            eyeAnalysis={eyeAnalysis}
            engineError={engineError}
            alarmMuted={alarmMuted}
            onToggleAlarmMute={handleToggleAlarmMute}
            onRecalibrateSquat={() => vision.recalibrateSquatBaseline()}
            screenShareRequired={webScreenShareRequired}
            screenShareRequesting={screenStatus === 'REQUESTING'}
            pendingUnlock={pendingUnlockResult !== null}
            onEnableScreenShare={() => void handleScreenShareRecovery()}
            fullscreenRestoreRequired={ancientFullscreenRestoreRequired}
            onRestoreFullscreen={() => void handleAncientRestore()}
          />
        )}
        {snapshot.state === 'COMPLETED' && <SummaryModal snapshot={snapshot} onRestart={handleRestart} />}

        {notice && snapshot.state !== 'ALARM_LOCKED' && (
          <div role="status" className="notice-toast">
            <CircleAlert className="mt-0.5 shrink-0 text-buffering" size={15} />
            <p className="flex-1">{notice}</p>
            <button type="button" onClick={() => setNotice(null)} aria-label={t.app.dismissNotice} className="text-button"><X size={15} /></button>
          </div>
        )}
      </div>

      <video
        ref={inferenceVideoRef}
        autoPlay
        muted
        playsInline
        aria-hidden="true"
        className="pointer-events-none fixed bottom-0 left-0 -z-10 h-px w-px opacity-0"
      />
      <video
        ref={screenVideoRef}
        autoPlay
        muted
        playsInline
        aria-hidden="true"
        className="pointer-events-none fixed bottom-0 left-0 -z-10 h-px w-px opacity-0"
      />
    </div>
    </I18nContext.Provider>
  )
}

export default App
