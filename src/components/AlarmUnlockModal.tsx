import { useEffect, useRef } from 'react'
import {
  Activity,
  Camera,
  Check,
  CircleAlert,
  Expand,
  Eye,
  Hand,
  Loader2,
  LockKeyhole,
  MonitorUp,
  Siren,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { computeCoverViewport } from '../core/canvasOverlay'
import { isVisibleSquatShoulder, type EyeExerciseAnalysis, type SquatAnalysis } from '../core/visionEngine'
import { useI18n } from '../i18n/I18nContext'
import type { SessionSnapshot } from '../types/focus'

export type UnlockMethod = 'SQUAT' | 'EYE_EXERCISE'

interface AlarmUnlockModalProps {
  snapshot: SessionSnapshot
  stream: MediaStream | null
  method: UnlockMethod
  onMethodChange: (method: UnlockMethod) => void
  squatAnalysis: SquatAnalysis | null
  eyeAnalysis: EyeExerciseAnalysis | null
  engineError: string
  alarmMuted: boolean
  onToggleAlarmMute: () => void
  screenShareRequired?: boolean
  screenShareRequesting?: boolean
  pendingUnlock?: boolean
  onEnableScreenShare?: () => void
  fullscreenRestoreRequired?: boolean
  onRestoreFullscreen?: () => void
  onRecalibrateSquat?: () => void
}

const POSE_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [11, 12], [11, 23], [12, 24], [23, 24],
  [11, 13], [13, 15], [12, 14], [14, 16],
  [23, 25], [25, 27], [24, 26], [26, 28],
  [27, 29], [27, 31], [28, 30], [28, 32],
]

const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
]

function RecognitionState({ active, label }: { active: boolean; label: string }) {
  return (
    <div className={`recognition-row${active ? ' active' : ''}`}>
      <span>{label}</span>
      <span className="recognition-check">
        {active ? <Check size={12} strokeWidth={3} /> : <X size={12} />}
      </span>
    </div>
  )
}

export function AlarmUnlockModal({
  snapshot,
  stream,
  method,
  onMethodChange,
  squatAnalysis,
  eyeAnalysis,
  engineError,
  alarmMuted,
  onToggleAlarmMute,
  screenShareRequired = false,
  screenShareRequesting = false,
  pendingUnlock = false,
  onEnableScreenShare,
  fullscreenRestoreRequired = false,
  onRestoreFullscreen,
  onRecalibrateSquat,
}: AlarmUnlockModalProps) {
  const { t } = useI18n()
  const al = t.alarm
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const isSquat = method === 'SQUAT'
  const isFaceFallback = squatAnalysis?.detectionSource === 'FACE_FALLBACK'
  const isUpperBody = squatAnalysis?.detectionSource === 'UPPER_BODY'
  const usesHeight = isFaceFallback || isUpperBody
  const squatSourceLabel = isUpperBody
    ? al.upperBodyLabel
    : isFaceFallback
      ? al.faceFallbackLabel
      : al.poseLabel
  const squatCount = squatAnalysis?.count ?? 0
  const squatTarget = squatAnalysis?.target ?? snapshot.config.squatTarget
  const eyeRemaining = eyeAnalysis?.remainingSeconds ?? 60
  const progress = isSquat ? squatCount / squatTarget : (60 - eyeRemaining) / 60
  const feedback = pendingUnlock
    ? fullscreenRestoreRequired
      ? al.pendingFullscreen
      : al.pendingScreen
    : isSquat
      ? squatAnalysis?.feedback ?? al.loadingSquat
      : eyeAnalysis?.feedback ?? al.loadingEye

  const isPositiveFeedback = pendingUnlock || (isSquat
    ? Boolean(squatAnalysis?.completed || squatAnalysis?.countedThisFrame || squatAnalysis?.phase === 'SQUATTING')
    : Boolean(eyeAnalysis?.valid))

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    video.srcObject = stream
    if (stream) void video.play().catch(() => undefined)
  }, [stream])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    context.clearRect(0, 0, width, height)
    const viewport = computeCoverViewport(
      width,
      height,
      (isSquat ? squatAnalysis?.frameWidth : videoRef.current?.videoWidth) ?? 0,
      (isSquat ? squatAnalysis?.frameHeight : videoRef.current?.videoHeight) ?? 0,
    )
    const mapX = (x: number) => viewport.offsetX + (1 - x) * viewport.renderedWidth
    const mapY = (y: number) => viewport.offsetY + y * viewport.renderedHeight

    const drawPoint = (point: { x: number; y: number }, radius = 3) => {
      context.beginPath()
      context.arc(mapX(point.x), mapY(point.y), radius, 0, Math.PI * 2)
      context.fill()
    }
    const drawConnections = (
      landmarks: Array<{ x: number; y: number }>,
      connections: ReadonlyArray<readonly [number, number]>,
    ) => {
      for (const [from, to] of connections) {
        const start = landmarks[from]
        const end = landmarks[to]
        if (!start || !end) continue
        context.beginPath()
        context.moveTo(mapX(start.x), mapY(start.y))
        context.lineTo(mapX(end.x), mapY(end.y))
        context.stroke()
      }
    }

    if (isSquat && squatAnalysis) {
      const landmarks = squatAnalysis.landmarks
      if (usesHeight) {
        if (landmarks.length) {
          context.fillStyle = squatAnalysis.phase === 'SQUATTING'
            ? 'rgba(244, 244, 246, 0.85)'
            : 'rgba(217, 164, 65, 0.75)'
          landmarks.forEach((point, index) => {
            if (isUpperBody) {
              if ((index === 11 || index === 12) && isVisibleSquatShoulder(point)) drawPoint(point, 4.5)
            } else if (index % 6 === 0) drawPoint(point, 1.2)
          })
        }
        if (squatAnalysis.standingFaceY !== null) {
          const standY = mapY(squatAnalysis.standingFaceY)
          context.strokeStyle = 'rgba(156, 163, 175, 0.65)'
          context.lineWidth = 1.5
          context.setLineDash([4, 4])
          context.beginPath()
          context.moveTo(0, standY)
          context.lineTo(width, standY)
          context.stroke()
          context.setLineDash([])
        }
        if (squatAnalysis.targetDropY !== null) {
          const targetY = mapY(squatAnalysis.targetDropY)
          context.strokeStyle = squatAnalysis.phase === 'SQUATTING' ? '#F4F4F6' : '#D9A441'
          context.lineWidth = 2.5
          context.setLineDash([8, 5])
          context.beginPath()
          context.moveTo(0, targetY)
          context.lineTo(width, targetY)
          context.stroke()
          context.setLineDash([])
          context.fillStyle = squatAnalysis.phase === 'SQUATTING' ? '#F4F4F6' : '#FBBF24'
          context.font = '600 12px Inter, -apple-system, sans-serif'
          context.fillText(
            squatAnalysis.phase === 'SQUATTING' ? al.canvasCleared : al.canvasTarget,
            16,
            Math.max(20, targetY - 8),
          )
        }
        if (squatAnalysis.currentFaceY !== null) {
          context.fillStyle = squatAnalysis.phase === 'SQUATTING' ? '#F4F4F6' : '#EF4444'
          drawPoint({ x: 0.5, y: squatAnalysis.currentFaceY }, 6)
        }
      } else if (landmarks.length) {
        context.strokeStyle = 'rgba(239, 68, 68, 0.85)'
        context.lineWidth = 3
        context.fillStyle = '#FCA5A5'
        drawConnections(landmarks, POSE_CONNECTIONS)
        landmarks.forEach((point, index) => {
          if ([11, 12, 13, 14, 23, 24, 25, 26, 27, 28].includes(index)) drawPoint(point, index >= 23 ? 4.5 : 3)
        })
      }
    }

    if (!isSquat && eyeAnalysis) {
      context.strokeStyle = 'rgba(244, 244, 246, 0.85)'
      context.fillStyle = '#F4F4F6'
      context.lineWidth = 2
      eyeAnalysis.handLandmarks.forEach((hand) => {
        drawConnections(hand, HAND_CONNECTIONS)
        hand.forEach((point, index) => {
          if (index === 8 || index === 12) drawPoint(point, 5)
        })
      })
      context.fillStyle = eyeAnalysis.eyesClosed ? '#F4F4F6' : '#EF4444'
      ;[33, 133, 159, 145, 263, 362, 386, 374].forEach((index) => {
        const point = eyeAnalysis.landmarks[index]
        if (point) drawPoint(point, 4)
      })
    }
  }, [al.canvasCleared, al.canvasTarget, eyeAnalysis, isSquat, isUpperBody, squatAnalysis, stream, usesHeight])

  return (
    <div className="modal-backdrop alarm-frame flex">
      <div className="modal-card alarm-border flex min-h-[calc(100vh-2.5rem)] flex-col p-4 sm:p-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-4">
          <div className="flex items-center gap-3">
            <div className="modal-icon-badge alarm">
              <Siren size={22} />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">{al.title}</h2>
                <span className="modal-tag alarm">ALARM</span>
              </div>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">{al.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleAlarmMute}
            aria-pressed={alarmMuted}
            title={al.muteTitle}
            className={`secondary-button${!alarmMuted ? ' danger-active' : ''}`}
          >
            {alarmMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            {alarmMuted ? al.unmute : al.mute}
          </button>
        </header>

        <div className="grid flex-1 gap-5 py-5 lg:grid-cols-[1.45fr_0.75fr]">
          <section className="relative min-h-[360px] overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--video-canvas)] lg:min-h-[480px]">
            {stream ? (
              <>
                <video ref={videoRef} autoPlay muted playsInline onLoadedMetadata={(event) => void event.currentTarget.play().catch(() => undefined)} className="absolute inset-0 h-full w-full -scale-x-100 object-cover" />
                <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
              </>
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-[var(--text-secondary)]">
                <Camera size={36} />
                <p className="mt-3 text-sm">{al.cameraUnavailable}</p>
              </div>
            )}
            <div className="camera-chip">
              <span className="status-dot text-[var(--status-error)]" />
              {isSquat ? squatSourceLabel : al.eyeChip}
            </div>
            <div className="pointer-events-none absolute inset-x-4 bottom-4 flex items-center gap-2.5 rounded-lg border border-[var(--hud-border)] bg-[var(--hud-bg)] px-4 py-3 text-sm text-[var(--hud-text)] backdrop-blur-md">
              {isPositiveFeedback ? (
                <Check className="shrink-0 text-[#F4F4F6]" size={17} />
              ) : (
                <CircleAlert className="shrink-0 text-[var(--status-warning)]" size={17} />
              )}
              <span>{feedback}</span>
            </div>
          </section>

          <section className="flex flex-col rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 sm:p-6">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
              <LockKeyhole size={14} /> {isSquat ? al.squatProgressTitle : al.eyeProgressTitle}
            </div>
            <div className="mt-7 text-center">
              {isSquat ? (
                <>
                  <div className="font-mono text-7xl font-semibold tracking-tighter text-[var(--text-primary)] sm:text-8xl">
                    {squatCount}<span className="mx-2 text-3xl text-[var(--border-active)]">/</span><span className="text-4xl text-[var(--text-secondary)]">{squatTarget}</span>
                  </div>
                  <div className="mt-2 text-xs text-[var(--text-secondary)]">{al.standardSquats}</div>
                </>
              ) : (
                <>
                  <div className="font-mono text-8xl font-semibold tracking-tighter text-[var(--text-primary)]">{eyeRemaining}</div>
                  <div className="mt-2 text-xs text-[var(--text-secondary)]">{al.eyeSecRemaining}</div>
                </>
              )}
            </div>
            <div className="mt-6 h-1.5 overflow-hidden rounded-full bg-[var(--border-hairline)]">
              <div
                className="h-full rounded-full transition-[width] duration-200"
                style={{
                  width: `${Math.min(100, progress * 100)}%`,
                  background: isSquat ? 'var(--status-error)' : 'var(--text-primary)',
                }}
              />
            </div>

            {screenShareRequired && (
              <div className="modal-warning-box mt-5">
                <div className="font-semibold">{pendingUnlock ? al.unlockComplete : al.screenInterrupted}</div>
                <p className="mt-1 text-[var(--text-secondary)]">
                  {al.screenPrompt(pendingUnlock)}
                </p>
                <button
                  type="button"
                  onClick={onEnableScreenShare}
                  disabled={screenShareRequesting || !onEnableScreenShare}
                  className="primary-cta mt-3"
                >
                  {screenShareRequesting ? <Loader2 size={15} className="animate-spin" /> : <MonitorUp size={15} />}
                  {screenShareRequesting ? t.warning.reqScreenShare : pendingUnlock ? al.reauthAndResume : al.reauthScreen}
                </button>
              </div>
            )}

            {fullscreenRestoreRequired && (
              <div className="modal-surface-box mt-5">
                <div className="text-xs font-semibold text-[var(--text-primary)]">{al.fullscreenTitle}</div>
                <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">{al.fullscreenDesc}</p>
                <button
                  type="button"
                  onClick={onRestoreFullscreen}
                  disabled={!onRestoreFullscreen}
                  className="primary-cta mt-3"
                >
                  <Expand size={15} /> {al.restoreFullscreen}
                </button>
              </div>
            )}

            {isSquat ? (
              usesHeight ? (
                <div className="mt-6 space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <RecognitionState active={squatAnalysis?.poseDetected ?? false} label={isUpperBody ? al.shoulders : al.face} />
                    <RecognitionState active={squatAnalysis?.standingFaceY != null} label={al.baseline} />
                  </div>
                  <div className="modal-warning-box text-xs">
                    <div className="mb-1 font-semibold">{squatSourceLabel}</div>
                    {al.heightGuide}
                  </div>
                  {onRecalibrateSquat && (
                    <button type="button" onClick={onRecalibrateSquat} className="secondary-button w-full">
                      {al.resetBaseline}
                    </button>
                  )}
                  <div className="flex items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-xs text-[var(--text-secondary)]">
                    <span>{al.depthProgress}</span>
                    <span className="font-mono text-base font-semibold text-[var(--text-primary)]">{Math.round((squatAnalysis?.dropProgress ?? 0) * 100)}%</span>
                  </div>
                </div>
              ) : (
                <div className="mt-6 space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <RecognitionState active={squatAnalysis?.poseDetected ?? false} label={al.bodyPose} />
                    <RecognitionState active={squatAnalysis?.lowerBodyVisible ?? false} label={al.hipsKnees} />
                  </div>
                  <div className="modal-surface-box text-xs leading-5 text-[var(--text-secondary)]">
                    <div className="mb-1.5 font-semibold text-[var(--text-primary)]">{squatSourceLabel}</div>
                    {al.poseGuide}
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-xs text-[var(--text-secondary)]">
                    <span>{al.liveKneeAngle}</span>
                    <span className="font-mono text-base font-semibold text-[var(--text-primary)]">{squatAnalysis?.kneeAngle?.toFixed(1) ?? '--'}°</span>
                  </div>
                </div>
              )
            ) : (
              <div className="mt-6 space-y-2.5">
                <RecognitionState active={eyeAnalysis?.eyesClosed ?? false} label={al.eyesClosed} />
                <RecognitionState active={eyeAnalysis?.acupressureGesture ?? false} label={al.acupressure} />
                <RecognitionState active={eyeAnalysis?.headUpright ?? false} label={al.faceUpright} />
                <div className="modal-surface-box text-xs leading-5 text-[var(--text-secondary)]">
                  <div className="mb-1.5 flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                    <Hand size={14} /> {al.eyeGuideTitle}
                  </div>
                  {al.eyeGuideDesc}
                </div>
              </div>
            )}

            {engineError && (
              <div className="modal-alert-box mt-4 flex items-start gap-2">
                <Loader2 size={14} className="mt-0.5 shrink-0 animate-spin" /> {engineError}
              </div>
            )}
            <div className="mt-auto pt-5 text-center text-[11px] text-[var(--text-secondary)]">
              <Eye className="mr-1 inline" size={12} /> {al.privacyNote}
            </div>
          </section>
        </div>

        <footer className="grid grid-cols-1 gap-3 border-t border-[var(--border-hairline)] pt-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => onMethodChange('SQUAT')}
            disabled={pendingUnlock}
            className={`unlock-tab-btn${isSquat ? ' active' : ''}`}
          >
            <Activity size={16} /> {al.tabSquat}
          </button>
          <button
            type="button"
            onClick={() => onMethodChange('EYE_EXERCISE')}
            disabled={pendingUnlock}
            className={`unlock-tab-btn${!isSquat ? ' active' : ''}`}
          >
            <Eye size={16} /> {al.tabEye}
          </button>
        </footer>
      </div>
    </div>
  )
}
