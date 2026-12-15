import { useEffect, useRef, useState } from 'react'
import {
  Camera,
  CameraOff,
  Check,
  ChevronDown,
  ChevronUp,
  CircleStop,
  Coffee,
  Eye,
  Globe2,
  Heart,
  Maximize2,
  PictureInPicture2,
  Plus,
  ScanText,
  ShieldCheck,
  Smartphone,
  TimerReset,
  TriangleAlert,
} from 'lucide-react'
import { drawMirroredPhoneBoxes } from '../core/canvasOverlay'
import type { PipMode } from '../core/pipManager'
import {
  formatSignedDegrees,
  RED_ZONE_BUFFER_MS,
  YELLOW_ZONE_BUFFER_MS,
  type GazeFrameAnalysis,
  type PaperModeFrameAnalysis,
} from '../core/visionEngine'
import { useI18n } from '../i18n/I18nContext'
import type { SessionSnapshot } from '../types/focus'

interface ActiveDashboardProps {
  snapshot: SessionSnapshot
  stream: MediaStream | null
  analysis: GazeFrameAnalysis | null
  paperAnalysis: PaperModeFrameAnalysis | null
  ocrPreview?: string
  pipMode: PipMode | null
  onOpenPip: () => void
  onEnableCamera?: () => void
  onDisableCamera?: () => void
  onAddWhitelistKeyword?: (keyword: string) => void
  onEndSession: () => void
  onEndBreak: () => void
}

function formatTime(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return hours > 0
    ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function ActiveDashboard({
  snapshot,
  stream,
  analysis,
  paperAnalysis,
  ocrPreview = '',
  pipMode,
  onOpenPip,
  onEnableCamera,
  onDisableCamera,
  onAddWhitelistKeyword,
  onEndSession,
  onEndBreak,
}: ActiveDashboardProps) {
  const { lang, t } = useI18n()
  const a = t.active
  const videoRef = useRef<HTMLVideoElement>(null)
  const webSelfVideoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [cameraExpanded, setCameraExpanded] = useState(true)
  const [whitelistKeyword, setWhitelistKeyword] = useState('')
  const [confirmEndState, setConfirmEndState] = useState<SessionSnapshot['state'] | null>(null)
  const confirmEnd = confirmEndState === snapshot.state
  const isPaperMode = snapshot.mode === 'PAPER_NO_PHONE'
  const isWebMode = snapshot.mode === 'WEB_LOCKIN'
  const isBreaking = snapshot.state === 'BREAKING'
  const isCalibrating = !isPaperMode && !isWebMode && snapshot.state === 'FOCUSING' && Boolean(analysis?.calibrating)
  const isBuffering = snapshot.state === 'FOCUSING' && !isCalibrating && (snapshot.isDistracted || snapshot.distractionBufferMs > 0)
  const bufferLimitMs = snapshot.distractionBufferLimitMs || snapshot.config.distractionBufferMs
  const isYellowBuffer = !isPaperMode && !isWebMode && bufferLimitMs === YELLOW_ZONE_BUFFER_MS
  const isRedBuffer = !isPaperMode && !isWebMode && bufferLimitMs === RED_ZONE_BUFFER_MS

  const phoneBufferSec = (snapshot.config.paperPhoneBufferMs / 1000).toFixed(1)
  const leftSeatBufferSec = (snapshot.config.paperLeftSeatBufferMs / 1000).toFixed(1)

  let bufferMessage: string = a.buffer.default
  if (snapshot.distractionReason === 'NON_WHITELIST_SITE') {
    bufferMessage = a.buffer.nonWhitelist(snapshot.ocrAuditResult?.matchedKeyword || '')
  } else if (snapshot.distractionReason === 'PHONE_DETECTED') {
    bufferMessage = a.buffer.phone(phoneBufferSec)
  } else if (snapshot.distractionReason === 'LEFT_SEAT' && isPaperMode) {
    bufferMessage = a.buffer.awayPaper(leftSeatBufferSec)
  } else if (analysis?.zoneDetail === 'PITCH_DOWN_WARN' || (snapshot.distractionReason === 'HEAD_PITCH' && isYellowBuffer)) {
    bufferMessage = a.buffer.pitchDownWarn
  } else if (analysis?.zoneDetail === 'PITCH_UP_WARN') {
    bufferMessage = a.buffer.pitchUpWarn
  } else if (analysis?.zoneDetail === 'PITCH_DOWN_VIOLATION' || (snapshot.distractionReason === 'HEAD_PITCH' && isRedBuffer)) {
    bufferMessage = a.buffer.pitchViolation
  } else if (analysis?.zoneDetail === 'YAW_WARN' || (snapshot.distractionReason === 'HEAD_TURN' && isYellowBuffer)) {
    bufferMessage = a.buffer.yawWarn
  } else if (analysis?.zoneDetail === 'YAW_VIOLATION' || (snapshot.distractionReason === 'HEAD_TURN' && isRedBuffer)) {
    bufferMessage = a.buffer.yawViolation
  } else if (analysis?.zoneDetail === 'PEEK_DOWN_WARN') {
    bufferMessage = a.buffer.peekDown
  } else if (snapshot.distractionReason === 'GAZE_OFF_SCREEN') {
    bufferMessage = a.buffer.gazeOff
  } else if (snapshot.distractionReason === 'LEFT_SEAT') {
    bufferMessage = a.buffer.leftSeat
  }
  const totalMs = snapshot.config.durationMinutes * 60_000
  const progress = Math.min(1, Math.max(0, (totalMs - snapshot.remainingMs) / totalMs))
  const displayMs = isBreaking ? snapshot.breakRemainingMs : snapshot.remainingMs
  const estimatedNow = snapshot.sessionEndTimestamp === null ? null : snapshot.sessionEndTimestamp - snapshot.remainingMs
  const nextBreakInMs = snapshot.nextBreakTimestamp !== null && estimatedNow !== null
    ? snapshot.nextBreakTimestamp - estimatedNow
    : null
  const breakMarkers = snapshot.config.breaksEnabled
    ? Array.from(
        { length: Math.max(0, Math.floor((snapshot.config.durationMinutes - 1) / snapshot.config.breakIntervalMinutes)) },
        (_, index) => ((index + 1) * snapshot.config.breakIntervalMinutes) / snapshot.config.durationMinutes,
      )
    : []
  const canEditWhitelist = isWebMode && snapshot.state === 'FOCUSING' && !isBuffering && snapshot.cooldownRemainingMs <= 0
  const addWhitelistKeyword = () => {
    if (!whitelistKeyword.trim() || !canEditWhitelist || !onAddWhitelistKeyword) return
    onAddWhitelistKeyword(whitelistKeyword)
    setWhitelistKeyword('')
  }

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    video.srcObject = stream
    if (stream) void video.play().catch(() => undefined)
  }, [stream, cameraExpanded, isWebMode])

  useEffect(() => {
    const video = webSelfVideoRef.current
    if (!video || !isWebMode || !cameraExpanded) return
    video.srcObject = stream
    if (stream) void video.play().catch(() => undefined)
    return () => {
      video.srcObject = null
    }
  }, [stream, isWebMode, cameraExpanded])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !cameraExpanded) return
    const context = canvas.getContext('2d')
    if (!context) return
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    context.clearRect(0, 0, width, height)
    if (isBreaking) return
    if (isPaperMode) {
      const boxes = paperAnalysis?.phoneBoxes ?? snapshot.detectedPhoneBoxes
      drawMirroredPhoneBoxes(
        context,
        width,
        height,
        boxes,
        paperAnalysis?.frameWidth ?? 0,
        paperAnalysis?.frameHeight ?? 0,
        true,
        lang,
      )
    } else if (!isWebMode && snapshot.config.gazePhoneBanEnabled) {
      const boxes = analysis?.phoneBoxes ?? snapshot.detectedPhoneBoxes
      drawMirroredPhoneBoxes(
        context,
        width,
        height,
        boxes,
        analysis?.frameWidth ?? 0,
        analysis?.frameHeight ?? 0,
        true,
        lang,
      )
    }
  }, [analysis?.frameHeight, analysis?.frameWidth, analysis?.phoneBoxes, cameraExpanded, isBreaking, isPaperMode, isWebMode, lang, paperAnalysis, snapshot.config.gazePhoneBanEnabled, snapshot.detectedPhoneBoxes])

  const status = isBreaking
    ? { label: a.status.breaking, tone: 'neutral' as const }
    : isCalibrating
      ? { label: a.status.calibrating, tone: 'neutral' as const }
      : isBuffering
        ? isWebMode
          ? { label: a.status.webBuffer, tone: 'warning' as const }
          : isPaperMode
            ? {
                label: snapshot.distractionReason === 'PHONE_DETECTED'
                  ? a.status.phoneBuffer
                  : a.status.awayBuffer(leftSeatBufferSec),
                tone: snapshot.distractionReason === 'PHONE_DETECTED' ? 'error' as const : 'warning' as const,
              }
            : snapshot.distractionReason === 'PHONE_DETECTED'
              ? { label: a.status.phoneBuffer, tone: 'error' as const }
              : {
                  label: isRedBuffer
                    ? a.status.redBuffer
                    : isYellowBuffer
                      ? a.status.yellowBuffer
                      : a.status.gazeBuffer,
                  tone: isRedBuffer ? 'error' as const : 'warning' as const,
                }
        : snapshot.cooldownRemainingMs > 0
          ? { label: a.status.cooldown, tone: 'warning' as const }
          : isWebMode
            ? {
                label: snapshot.ocrAuditResult?.status === 'UNRECOGNIZED'
                  ? a.status.webUnrecognized
                  : a.status.webSafe,
                tone: 'neutral' as const,
              }
            : isPaperMode
              ? { label: a.status.paperActive, tone: 'neutral' as const }
              : { label: a.status.gazeLocked, tone: 'neutral' as const }

  const statusPillClass = status.tone === 'error'
    ? 'status-pill error'
    : status.tone === 'warning'
      ? 'status-pill warning'
      : 'status-pill'

  const statusDotClass = status.tone === 'error'
    ? 'status-dot text-[var(--status-error)]'
    : status.tone === 'warning'
      ? 'status-dot text-[var(--status-warning)]'
      : 'status-dot text-[var(--text-primary)]'

  return (
    <main className="active-shell">
      <div className="active-toolbar">
        <div className="flex flex-wrap items-center gap-3 sm:gap-5">
          <span className="active-mode-tag">
            {isWebMode ? <Globe2 size={13} /> : isPaperMode ? <Smartphone size={13} /> : <Eye size={13} />}
            {t.nav.modes[snapshot.mode]}
          </span>
          <div className="lives-strip" aria-label={a.livesAria(snapshot.remainingLives)}>
            {[0, 1, 2].map((index) => (
              <Heart
                key={index}
                size={18}
                className={index < snapshot.remainingLives ? 'heart-filled' : 'heart-empty'}
              />
            ))}
            <span className="ml-1 hidden text-xs text-[var(--text-secondary)] sm:inline">{a.livesLabel}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenPip}
            className="secondary-button"
          >
            <PictureInPicture2 size={14} />
            <span className="hidden sm:inline">{pipMode ? a.pipActive : a.openPip}</span>
            {pipMode && <span className="status-dot text-[var(--text-primary)]" />}
          </button>
          {!confirmEnd ? (
            <button
              type="button"
              onClick={() => setConfirmEndState(snapshot.state)}
              className="secondary-button"
            >
              <CircleStop size={14} /> <span className="hidden sm:inline">{a.endSession}</span>
            </button>
          ) : (
            <div className="confirm-end-group">
              <button
                type="button"
                onClick={onEndSession}
                className="danger-pill-btn"
              >
                {a.confirmEnd}
              </button>
              <button type="button" onClick={() => setConfirmEndState(null)} className="px-2 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                {a.cancel}
              </button>
            </div>
          )}
        </div>
      </div>

      <section className="focus-stage">
        <div className={statusPillClass}>
          <span className={statusDotClass} />
          {status.label}
        </div>

        <div className="relative mt-7 flex items-center gap-2.5 text-[var(--text-secondary)]">
          {isBreaking ? <Coffee size={16} /> : <TimerReset size={16} />}
          <span className="text-xs font-medium">{isBreaking ? a.breakTimeRemaining : a.sessionTimeRemaining}</span>
        </div>
        <div className="timer-display">
          {formatTime(displayMs)}
        </div>
        <p className="relative mt-5 max-w-md text-xs leading-6 text-[var(--text-secondary)]">
          {isBreaking
            ? a.breakDesc
            : isBuffering
              ? bufferMessage
              : isWebMode
                ? a.webDesc
                : isPaperMode
                  ? a.paperDesc
                  : a.gazeDesc}
        </p>

        {isBreaking && (
          <button
            type="button"
            onClick={onEndBreak}
            className="secondary-button mt-6"
          >
            <Check size={14} /> {a.endBreakEarly}
          </button>
        )}

        <div className="relative mt-10 w-full max-w-2xl">
          <div className="mb-3 flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>{a.sessionProgress}</span>
            <span className="font-mono text-[var(--text-primary)]">{Math.floor(progress * 100)}%</span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${progress * 100}%` }}
            />
            {breakMarkers.map((position) => (
              <span
                key={position}
                title={a.scheduledBreakTitle}
                className="absolute top-1/2 h-3.5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded bg-[var(--border-active)]"
                style={{ left: `${position * 100}%` }}
              />
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between font-mono text-[11px] text-[var(--text-secondary)]">
            <span>{a.elapsed(formatTime(totalMs - snapshot.remainingMs))}</span>
            {nextBreakInMs !== null && !isBreaking ? (
              <span className="flex items-center gap-1"><Coffee size={11} /> {a.breakIn(formatTime(nextBreakInMs))}</span>
            ) : (
              <span>{a.targetMin(snapshot.config.durationMinutes)}</span>
            )}
          </div>
        </div>

        {isBuffering && (
          <div className={`buffer-panel${isRedBuffer || snapshot.distractionReason === 'PHONE_DETECTED' ? ' error' : ''}`}>
            <div className="flex items-center justify-between text-xs font-medium">
              <span className="flex items-center gap-2">
                <TriangleAlert size={14} />
                {isWebMode ? a.webAuditWarning : a.distractionBuffer}
              </span>
              <span className="font-mono">
                {(snapshot.distractionBufferMs / 1000).toFixed(1)} / {(bufferLimitMs / 1000).toFixed(1)} s
              </span>
            </div>
            <div className="buffer-track">
              <div className="buffer-fill" style={{ width: `${Math.min(100, (snapshot.distractionBufferMs / bufferLimitMs) * 100)}%` }} />
            </div>
          </div>
        )}
      </section>

      <aside className="monitor-dock">
        <button
          type="button"
          onClick={() => setCameraExpanded((expanded) => !expanded)}
          className="monitor-dock-header"
        >
          <span className="flex items-center gap-2">
            {isWebMode ? <ScanText size={14} /> : <Camera size={14} />}
            {isWebMode ? a.topStripOcrAudit : a.onDeviceVision}
          </span>
          <span className="flex items-center gap-2">
            <span className={statusDotClass} />
            {cameraExpanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </span>
        </button>
        {cameraExpanded && (
          <div className="px-3 pb-3">
            {isWebMode ? (
              <>
                <div className={`relative flex h-28 items-center justify-center overflow-hidden rounded-lg border bg-[var(--video-canvas)] p-2 ${isBuffering ? 'border-[var(--status-warning-border)]' : 'border-[var(--border-hairline)]'}`}>
                  {ocrPreview
                    ? <img src={ocrPreview} alt={t.setup.topStripAlt} className="max-h-full w-full object-contain" />
                    : <span className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]"><ScanText size={14} /> {a.awaitingTopStrip}</span>}
                  <span className="absolute left-2 top-2 rounded bg-[var(--hud-bg)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--hud-text)]">{a.top14Label}</span>
                </div>
                <div className={`mt-2.5 rounded-lg border p-2.5 text-[11px] ${isBuffering ? 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]' : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)]'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-secondary)]">{a.latestAudit}</span>
                    <span className={isBuffering ? 'font-medium text-[var(--status-warning)]' : 'font-medium text-[var(--text-primary)]'}>
                      {isBreaking ? a.paused : snapshot.ocrAuditResult?.status === 'WARNING' ? a.offAllowlist : snapshot.ocrAuditResult?.status === 'SAFE' ? a.allowlisted : a.unrecognized}
                    </span>
                  </div>
                  <div className="mt-1.5 truncate font-mono text-[var(--text-primary)]" title={snapshot.ocrAuditResult?.rawText || undefined}>
                    {snapshot.ocrAuditResult?.matchedKeyword || snapshot.ocrAuditResult?.rawText.trim() || a.waitingOcr}
                  </div>
                </div>
                <form
                  onSubmit={(event) => { event.preventDefault(); addWhitelistKeyword() }}
                  className="mt-2.5 flex gap-1.5"
                >
                  <input
                    value={whitelistKeyword}
                    onChange={(event) => setWhitelistKeyword(event.target.value)}
                    disabled={!canEditWhitelist}
                    placeholder={a.quickAddPlaceholder}
                    aria-label={a.quickAddAria}
                    className="field-input mt-0 min-h-[32px] flex-1 py-1.5 text-[11px] disabled:opacity-45"
                  />
                  <button
                    type="submit"
                    disabled={!canEditWhitelist || !whitelistKeyword.trim()}
                    aria-label={a.addAria}
                    className="secondary-button shrink-0"
                  >
                    <Plus size={12} /> {a.addBtn}
                  </button>
                </form>
                <p className="mt-1.5 text-center text-[10px] leading-4 text-[var(--text-secondary)]">
                  {canEditWhitelist ? a.canEditHint : a.cannotEditHint}
                </p>
                <div className="mt-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                      {stream ? <Camera size={13} /> : <CameraOff size={13} />}
                      {a.selfView}
                    </span>
                    {stream ? (
                      onDisableCamera && (
                        <button
                          type="button"
                          onClick={onDisableCamera}
                          className="secondary-button min-h-[26px] px-2 py-1 text-[10px]"
                        >
                          <CameraOff size={11} /> {a.offBtn}
                        </button>
                      )
                    ) : (
                      onEnableCamera && (
                        <button
                          type="button"
                          onClick={onEnableCamera}
                          className="secondary-button min-h-[26px] px-2 py-1 text-[10px]"
                        >
                          <Camera size={11} /> {a.onBtn}
                        </button>
                      )
                    )}
                  </div>
                  {stream && (
                    <div className="mt-2 overflow-hidden rounded-md bg-[var(--video-canvas)]">
                      <video
                        ref={webSelfVideoRef}
                        autoPlay
                        muted
                        playsInline
                        onLoadedMetadata={(event) => void event.currentTarget.play().catch(() => undefined)}
                        className="aspect-video w-full -scale-x-100 object-contain"
                      />
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="relative aspect-video overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--video-canvas)]">
                  <video ref={videoRef} autoPlay muted playsInline onLoadedMetadata={(event) => void event.currentTarget.play().catch(() => undefined)} className="h-full w-full -scale-x-100 object-cover" />
                  <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 to-transparent px-3 pb-2 pt-5 text-[10px] text-[#F4F4F6]">
                    <span>
                      {isBreaking
                        ? a.detectionPaused
                        : isPaperMode
                          ? paperAnalysis?.isPhoneDetected || snapshot.detectedPhoneBoxes.length > 0
                            ? a.phoneDetected
                            : paperAnalysis?.isUserPresent
                              ? paperAnalysis.faceDetected
                                ? a.faceTracked
                                : a.writingPosture
                              : a.noPersonDetected
                          : analysis?.faceDetected
                            ? a.faceTracked
                            : a.noFaceDetected}
                    </span>
                    <Maximize2 size={11} className="opacity-70" />
                  </div>
                </div>
                {isPaperMode ? (
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <div className="dock-metric-card">
                      <div className="dock-metric-label">{a.phoneCheck}</div>
                      <div className={`dock-metric-value ${isBreaking ? '' : paperAnalysis?.isPhoneDetected ? 'text-[var(--status-error)]' : ''}`}>
                        {isBreaking
                          ? a.paused
                          : paperAnalysis?.isPhoneDetected
                            ? a.hitPct((paperAnalysis.maxConfidence * 100).toFixed(0))
                            : a.clear}
                      </div>
                    </div>
                    <div className="dock-metric-card">
                      <div className="dock-metric-label">{a.deskStatus}</div>
                      <div className={`dock-metric-value ${!isBreaking && !paperAnalysis?.isUserPresent ? 'text-[var(--status-warning)]' : ''}`}>
                        {isBreaking
                          ? a.breakStatus
                          : paperAnalysis?.isUserPresent
                            ? paperAnalysis.faceDetected
                              ? a.present
                              : a.writing
                            : a.away}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <div className="dock-metric-card">
                      <div className="dock-metric-label">{a.relYaw}</div>
                      <div className="dock-metric-value">{formatSignedDegrees(analysis?.relativePose.deltaYaw)}</div>
                    </div>
                    <div className="dock-metric-card">
                      <div className="dock-metric-label">{a.relPitch}</div>
                      <div className="dock-metric-value">{formatSignedDegrees(analysis?.relativePose.deltaPitch)}</div>
                    </div>
                  </div>
                )}
              </>
            )}
            <div className="mt-2.5 flex items-center justify-center gap-1.5 text-[10px] text-[var(--text-secondary)]">
              <ShieldCheck size={11} /> {isWebMode ? a.webLocalHint : a.visionLocalHint}
            </div>
          </div>
        )}
      </aside>
    </main>
  )
}
