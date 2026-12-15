import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { Camera, Coffee, Expand, Eye, Heart, LockKeyhole, ShieldCheck, Smartphone } from 'lucide-react'
import type { PaperModeFrameAnalysis } from '../core/visionEngine'
import { useI18n } from '../i18n/I18nContext'
import type { SessionSnapshot } from '../types/focus'

interface AncientLockScreenProps {
  snapshot: SessionSnapshot
  analysis: PaperModeFrameAnalysis | null
  stream: MediaStream | null
  onEndSession: () => void
  onRestore: () => void
}

function formatDuration(ms: number) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function AncientLockScreen({ snapshot, analysis, stream, onEndSession, onRestore }: AncientLockScreenProps) {
  const { t } = useI18n()
  const an = t.ancient
  const videoRef = useRef<HTMLVideoElement>(null)
  const holdFrameRef = useRef<number | null>(null)
  const holdStartedAtRef = useRef<number | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement))
  const [previewHeld, setPreviewHeld] = useState(false)
  const [holdProgress, setHoldProgress] = useState(0)

  const isBreak = snapshot.state === 'BREAKING'
  const isWarning = snapshot.state === 'WARNING'
  const reason = snapshot.distractionReason ?? snapshot.lastViolation?.reason
  const phoneDetected = Boolean(analysis?.isPhoneDetected) || reason === 'PHONE_DETECTED'
  const leftSeatDetected = reason === 'LEFT_SEAT' || (analysis ? !analysis.isUserPresent : false)
  const showRecovery = (isWarning || !isFullscreen) && snapshot.state !== 'ALARM_LOCKED'
  const warningKey = (reason === 'EXIT_FULLSCREEN' || reason === 'WINDOW_BLUR' || reason === 'PHONE_DETECTED' || reason === 'LEFT_SEAT')
    ? reason
    : 'EXIT_FULLSCREEN'
  const warning = isWarning ? an.warnings[warningKey] : undefined
  const remainingMs = isBreak ? snapshot.breakRemainingMs : snapshot.remainingMs
  const estimatedNow = snapshot.sessionEndTimestamp === null ? null : snapshot.sessionEndTimestamp - snapshot.remainingMs
  const nextBreakMs = snapshot.nextBreakTimestamp !== null && estimatedNow !== null
    ? Math.max(0, snapshot.nextBreakTimestamp - estimatedNow)
    : 0

  useEffect(() => {
    const syncFullscreenState = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', syncFullscreenState)
    syncFullscreenState()
    return () => document.removeEventListener('fullscreenchange', syncFullscreenState)
  }, [])

  useEffect(() => {
    if (!previewHeld || !videoRef.current) return
    const video = videoRef.current
    video.srcObject = stream
    if (stream) void video.play().catch(() => undefined)
    return () => {
      video.srcObject = null
    }
  }, [previewHeld, stream])

  const stopHold = useCallback(() => {
    if (holdFrameRef.current !== null) cancelAnimationFrame(holdFrameRef.current)
    holdFrameRef.current = null
    holdStartedAtRef.current = null
    setHoldProgress(0)
  }, [])

  const startHold = useCallback(() => {
    if (holdStartedAtRef.current !== null || snapshot.state === 'ALARM_LOCKED') return
    const startedAt = performance.now()
    holdStartedAtRef.current = startedAt

    const update = (now: number) => {
      if (holdStartedAtRef.current !== startedAt) return
      const progress = Math.min(1, (now - startedAt) / 3000)
      setHoldProgress(progress)
      if (progress >= 1) {
        stopHold()
        onEndSession()
        return
      }
      holdFrameRef.current = requestAnimationFrame(update)
    }
    holdFrameRef.current = requestAnimationFrame(update)
  }, [onEndSession, snapshot.state, stopHold])

  useEffect(() => () => {
    if (holdFrameRef.current !== null) cancelAnimationFrame(holdFrameRef.current)
  }, [])

  const handleEmergencyPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    startHold()
  }

  const handleEmergencyKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== ' ' && event.key !== 'Enter') return
    event.preventDefault()
    if (!event.repeat) startHold()
  }

  const handleEmergencyKeyUp = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== ' ' && event.key !== 'Enter') return
    event.preventDefault()
    stopHold()
  }

  const handlePreviewPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setPreviewHeld(true)
  }

  const statusText = isBreak
    ? an.statusBreak
    : snapshot.state === 'WARNING' || snapshot.state === 'ALARM_LOCKED'
      ? an.statusPaused
      : phoneDetected
        ? an.statusPhone
        : leftSeatDetected
          ? an.statusAway
          : an.statusActive

  return (
    <main className="ancient-shell">
      <div className="pointer-events-none absolute inset-0 border border-white/[0.04]" />
      {(phoneDetected || snapshot.state === 'ALARM_LOCKED') && <div className="alarm-frame pointer-events-none absolute inset-0 z-10" />}

      <header className="absolute inset-x-0 top-0 z-20 flex justify-center px-6 pt-8 sm:pt-12">
        <div className="ancient-header-pill">
          {isBreak ? <Coffee size={14} /> : <LockKeyhole size={14} />}
          {isBreak ? an.headerBreak : an.headerLock}
        </div>
      </header>

      <section className="relative z-10 flex h-full flex-col items-center justify-center px-6 pb-28 pt-20">
        <div className="mb-5 flex items-center gap-2 text-xs tracking-[0.22em] text-[#8A8F98]">
          <span className="status-dot" />
          {isBreak ? an.badgeBreak : an.badgeLock}
        </div>
        <div className="ancient-timer">
          {formatDuration(remainingMs)}
        </div>
        <div className="mt-8 flex items-center gap-3" aria-label={t.active.livesAria(snapshot.remainingLives)}>
          {[0, 1, 2].map((index) => (
            <Heart
              key={index}
              size={22}
              className={index < snapshot.remainingLives ? 'fill-[#EF4444] text-[#EF4444]' : 'fill-transparent text-[#22242A]'}
            />
          ))}
        </div>
        <div className="mt-4 font-mono text-xs tracking-wider text-[#8A8F98]">{an.livesRemaining(snapshot.remainingLives)}</div>

        {snapshot.config.breaksEnabled && (
          <div className="mt-10 w-full max-w-xs">
            <div className="mb-2 flex items-center justify-between text-[11px] text-[#8A8F98]">
              <span>{isBreak ? an.nextBreakMonitor : an.nextBreakLabel}</span>
              <span className="font-mono">{isBreak ? formatDuration(snapshot.breakRemainingMs) : formatDuration(nextBreakMs)}</span>
            </div>
            <div className="h-px overflow-hidden bg-[#22242A]">
              <div
                className="h-full bg-[#F4F4F6]/45 transition-[width] duration-1000"
                style={{ width: `${Math.min(100, Math.max(0, isBreak ? (snapshot.breakRemainingMs / (snapshot.config.breakDurationMinutes * 60_000)) * 100 : ((snapshot.config.breakIntervalMinutes * 60_000 - nextBreakMs) / (snapshot.config.breakIntervalMinutes * 60_000)) * 100))}%` }}
              />
            </div>
          </div>
        )}
      </section>

      <div className="absolute inset-x-0 bottom-24 z-20 flex justify-center px-6 sm:bottom-20">
        <div className={`flex items-center gap-2 text-[11px] ${phoneDetected || leftSeatDetected ? 'text-[#EF4444]' : 'text-[#8A8F98]'}`}>
          {phoneDetected ? <Smartphone size={14} /> : <Camera size={14} />}
          {statusText}
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 z-30 flex flex-col-reverse items-center justify-between gap-4 px-5 pb-6 sm:flex-row sm:px-8">
        <button
          type="button"
          onPointerDown={handlePreviewPointerDown}
          onPointerUp={() => setPreviewHeld(false)}
          onPointerCancel={() => setPreviewHeld(false)}
          onLostPointerCapture={() => setPreviewHeld(false)}
          onKeyDown={(event) => {
            if (event.key !== ' ' && event.key !== 'Enter') return
            event.preventDefault()
            setPreviewHeld(true)
          }}
          onKeyUp={() => setPreviewHeld(false)}
          onBlur={() => setPreviewHeld(false)}
          className="flex items-center gap-2 rounded-lg border border-[#22242A] bg-[#0E0F12] px-3 py-2 text-[11px] text-[#8A8F98] transition-colors hover:border-[#525866] hover:text-[#F4F4F6]"
        >
          <Eye size={14} /> {previewHeld ? an.releaseHide : an.holdPreview}
        </button>

        <button
          type="button"
          disabled={snapshot.state === 'ALARM_LOCKED'}
          onPointerDown={handleEmergencyPointerDown}
          onPointerUp={stopHold}
          onPointerCancel={stopHold}
          onLostPointerCapture={stopHold}
          onKeyDown={handleEmergencyKeyDown}
          onKeyUp={handleEmergencyKeyUp}
          onBlur={stopHold}
          className="ancient-hold-btn"
        >
          <span className="absolute inset-y-0 left-0 bg-[#EF4444]/20" style={{ width: `${holdProgress * 100}%` }} />
          <span className="relative font-mono">
            {holdProgress > 0 ? an.holdAbortProgress((3 * (1 - holdProgress)).toFixed(1)) : an.holdAbort}
          </span>
        </button>
      </div>

      {previewHeld && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/85 p-8 backdrop-blur-sm">
          <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-[#22242A] bg-[#0E0F12]">
            <div className="flex items-center gap-2 border-b border-[#22242A] px-4 py-3 text-xs text-[#8A8F98]">
              <Camera size={14} /> {an.previewHeader}
            </div>
            <video ref={videoRef} autoPlay muted playsInline onLoadedMetadata={(event) => void event.currentTarget.play().catch(() => undefined)} className="aspect-video w-full scale-x-[-1] object-cover opacity-85" />
          </div>
        </div>
      )}

      {showRecovery && (
        <div className="ancient-recovery-backdrop">
          <div className="ancient-recovery-card">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg border border-[#EF4444]/35 bg-[#EF4444]/10 text-[#EF4444]">
              {reason === 'PHONE_DETECTED' ? <Smartphone size={24} /> : reason === 'WINDOW_BLUR' || reason === 'EXIT_FULLSCREEN' ? <Expand size={24} /> : <ShieldCheck size={24} />}
            </div>
            <h2 className="mt-5 text-xl font-semibold text-[#F4F4F6]">{warning?.title ?? an.recoveryFallbackTitle}</h2>
            <p className="mt-2.5 text-sm leading-6 text-[#8A8F98]">{warning?.description ?? an.recoveryFallbackDesc}</p>
            <button
              type="button"
              onClick={onRestore}
              className="primary-cta mt-7"
            >
              <Expand size={16} /> {!isFullscreen || reason === 'EXIT_FULLSCREEN' ? an.restoreBtn : an.resumeBtn}
            </button>
            <div className="mt-4 text-[11px] text-[#8A8F98]">{an.recoveryFooter}</div>
          </div>
        </div>
      )}
    </main>
  )
}
