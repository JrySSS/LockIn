import { useEffect, useRef, useState } from 'react'
import {
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Clock3,
  Crosshair,
  Globe2,
  Loader2,
  LockKeyhole,
  MonitorUp,
  PictureInPicture2,
  Plus,
  RefreshCw,
  ScanText,
  Settings2,
  ShieldCheck,
  Smartphone,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react'
import { drawMirroredPhoneBoxes } from '../core/canvasOverlay'
import {
  formatSignedDegrees,
  getPostureThresholds,
  type GazeAnalysis,
  type PaperModeAnalysis,
} from '../core/visionEngine'
import { getWhitelistKeywords, normalizeWhitelistEntry, parseWhitelistInput } from '../core/ocrAuditEngine'
import type { PipCapabilities } from '../core/pipManager'
import { useI18n } from '../i18n/I18nContext'
import {
  WHITELIST_PRESETS,
  type FocusConfig,
  type FocusMode,
  type OcrAuditResult,
  type SensitivityLevel,
  type WhitelistPresetId,
} from '../types/focus'

export type CameraStatus = 'IDLE' | 'REQUESTING' | 'READY' | 'ERROR'
export type EngineStatus = 'IDLE' | 'LOADING' | 'READY' | 'ERROR'

interface SetupPanelProps {
  mode: FocusMode
  config: FocusConfig
  onConfigChange: (config: FocusConfig) => void
  onStart: () => void
  onEnableCamera: () => void
  onDisableCamera?: () => void
  onRecalibrate: () => void
  onPreviewPip: () => void
  onEnableScreenShare?: () => void
  alarmPreviewing?: boolean
  onToggleAlarmPreview?: () => void
  stream: MediaStream | null
  screenStream?: MediaStream | null
  screenStatus?: CameraStatus
  screenError?: string
  screenSurface?: string | null
  ocrPreview?: string
  ocrAuditResult?: OcrAuditResult | null
  analysis: GazeAnalysis | null
  paperAnalysis: PaperModeAnalysis | null
  cameraStatus: CameraStatus
  cameraError: string
  engineStatus: EngineStatus
  engineError: string
  pipCapabilities: PipCapabilities
  starting: boolean
}

const quickDurations = [25, 40, 60, 90]

function statusIcon(status: CameraStatus | EngineStatus, supported = true) {
  if (status === 'REQUESTING' || status === 'LOADING') {
    return <Loader2 className="animate-spin text-[var(--status-warning)]" size={13} />
  }
  if (status === 'ERROR' || !supported) return <XCircle className="text-[var(--status-error)]" size={13} />
  if (status === 'READY') return <CheckCircle2 className="text-[var(--text-primary)]" size={13} />
  return <span className="status-dot text-[var(--text-secondary)]" />
}

export function SetupPanel({
  mode,
  config,
  onConfigChange,
  onStart,
  onEnableCamera,
  onDisableCamera,
  onRecalibrate,
  onPreviewPip,
  onEnableScreenShare,
  alarmPreviewing = false,
  onToggleAlarmPreview,
  stream,
  screenStream = null,
  screenStatus = 'IDLE',
  screenError = '',
  screenSurface = null,
  ocrPreview = '',
  ocrAuditResult = null,
  analysis,
  paperAnalysis,
  cameraStatus,
  cameraError,
  engineStatus,
  engineError,
  pipCapabilities,
  starting,
}: SetupPanelProps) {
  const { lang, t } = useI18n()
  const s = t.setup
  const videoRef = useRef<HTMLVideoElement>(null)
  const webCameraVideoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [customKeyword, setCustomKeyword] = useState('')
  const isAncientMode = mode === 'ANCIENT_STUDY'
  const isPaperMode = mode === 'PAPER_NO_PHONE' || isAncientMode
  const isWebMode = mode === 'WEB_LOCKIN'

  const sensitivityOptions: { value: SensitivityLevel; label: string }[] = [
    { value: 'LOOSE', label: s.lenient },
    { value: 'STANDARD', label: s.standard },
    { value: 'STRICT', label: s.strict },
  ]

  const phoneSensitivityOptions: { threshold: number; label: string; badge: string }[] = [
    { threshold: 0.45, label: s.lenient, badge: '0.45' },
    { threshold: 0.35, label: s.standard, badge: '0.35' },
    { threshold: 0.25, label: s.strict, badge: '0.25' },
  ]

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    video.srcObject = stream
    if (stream) void video.play().catch(() => undefined)
    return () => {
      if (!isWebMode) video.srcObject = null
    }
  }, [stream, isWebMode])

  useEffect(() => {
    const video = webCameraVideoRef.current
    if (!video || !isWebMode) return
    video.srcObject = stream
    if (stream) void video.play().catch(() => undefined)
    return () => {
      video.srcObject = null
    }
  }, [stream, isWebMode])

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

    if (isPaperMode && paperAnalysis) {
      drawMirroredPhoneBoxes(
        context,
        width,
        height,
        paperAnalysis.phoneBoxes,
        paperAnalysis.frameWidth,
        paperAnalysis.frameHeight,
        false,
        lang,
      )
    } else if (!isWebMode && config.gazePhoneBanEnabled && analysis?.phoneBoxes?.length) {
      drawMirroredPhoneBoxes(
        context,
        width,
        height,
        analysis.phoneBoxes,
        analysis.frameWidth ?? 0,
        analysis.frameHeight ?? 0,
        false,
        lang,
      )
    }
  }, [analysis?.frameHeight, analysis?.frameWidth, analysis?.phoneBoxes, config.gazePhoneBanEnabled, isPaperMode, isWebMode, lang, paperAnalysis])

  const patchConfig = (patch: Partial<FocusConfig>) => onConfigChange({ ...config, ...patch })
  const canStart = !starting && engineStatus === 'READY' && (isWebMode ? screenStatus === 'READY' : cameraStatus === 'READY')

  useEffect(() => {
    const handleStartShortcut = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || !canStart || event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, button, summary, a, [contenteditable="true"]')) return
      event.preventDefault()
      onStart()
    }
    window.addEventListener('keydown', handleStartShortcut)
    return () => window.removeEventListener('keydown', handleStartShortcut)
  }, [canStart, onStart])

  const togglePreset = (id: WhitelistPresetId) => {
    const whitelistPresets = config.whitelistPresets.includes(id)
      ? config.whitelistPresets.filter((presetId) => presetId !== id)
      : [...config.whitelistPresets, id]
    patchConfig({ whitelistPresets })
  }
  const togglePresetKeyword = (keyword: string) => {
    const disabledPresetKeywords = config.disabledPresetKeywords.includes(keyword)
      ? config.disabledPresetKeywords.filter((item) => item !== keyword)
      : [...config.disabledPresetKeywords, keyword]
    patchConfig({ disabledPresetKeywords })
  }
  const addCustomKeywords = (input: string) => {
    const entries = parseWhitelistInput(input)
    if (!entries.length) return
    patchConfig({ customWhitelist: [...new Set([...config.customWhitelist.map(normalizeWhitelistEntry), ...entries].filter(Boolean))] })
  }
  const submitCustomKeywords = () => {
    addCustomKeywords(customKeyword)
    setCustomKeyword('')
  }
  const thresholds = getPostureThresholds(config.sensitivity)
  const zone = analysis?.zone ?? 'NONE'
  const zoneDetail = analysis?.zoneDetail ?? 'NO_FACE'
  const isCalibrating = Boolean(analysis?.calibrating)
  const zoneLabel = isCalibrating
    ? s.zoneCalibrating
    : zone === 'SAFE'
      ? s.zoneSteady
      : zone === 'YELLOW'
        ? s.zoneBuffer(s.zoneDetails[zoneDetail])
        : zone === 'RED'
          ? s.zoneOffAxis(s.zoneDetails[zoneDetail])
          : s.zoneAwaiting
  const zoneColorClass = zone === 'YELLOW'
    ? 'camera-metrics warning'
    : zone === 'RED'
      ? 'camera-metrics error'
      : 'camera-metrics'

  const ctaLabel = starting
    ? s.ctaStarting
    : engineStatus === 'LOADING'
      ? s.ctaLoading(isWebMode ? 'OCR' : lang === 'zh' ? 'AI' : 'Vision')
      : s.ctaStart

  const rightSectionTitle = isWebMode
    ? s.rightEyebrowWeb
    : isPaperMode
      ? s.rightEyebrowPaper
      : s.rightEyebrowGaze

  return (
    <main className="setup-workspace">
      <section className="setup-panel setup-panel-left">
        <div className="section-eyebrow">{s.eyebrowConfig}</div>
        <div className="section-heading-row">
          <div>
            <h2 className="section-title">{s.titleConfig}</h2>
            <p className="section-description">
              {isWebMode
                ? s.descWeb
                : isAncientMode
                  ? s.descAncient
                  : isPaperMode
                    ? s.descPaper
                    : s.descGaze}
            </p>
          </div>
          <span className="local-badge">
            {isWebMode ? <Globe2 size={12} /> : isAncientMode ? <LockKeyhole size={12} /> : isPaperMode ? <Smartphone size={12} /> : <Clock3 size={12} />}
            {isWebMode ? s.badgeWeb : isAncientMode ? s.badgeAncient : isPaperMode ? s.badgePaper : s.badgeGaze}
          </span>
        </div>

        <div className="settings-stack">
          <div className="settings-block">
            <label className="setting-label">
              <span>{s.durationLabel}</span>
              <small>{s.durationRange}</small>
            </label>
            <div className="duration-row">
              {quickDurations.map((duration) => (
                <button
                  key={duration}
                  type="button"
                  onClick={() => patchConfig({ durationMinutes: duration })}
                  aria-pressed={config.durationMinutes === duration}
                  className={`choice-button${config.durationMinutes === duration ? ' selected' : ''}`}
                >
                  {duration}m
                </button>
              ))}
              <label className="custom-duration">
                <span>{s.customLabel}</span>
                <input
                  aria-label={s.customAria}
                  type="number"
                  min={5}
                  max={240}
                  value={config.durationMinutes}
                  onChange={(event) => patchConfig({ durationMinutes: Number(event.target.value) })}
                />
                <span>{s.minUnit}</span>
              </label>
            </div>
          </div>

          {isWebMode ? (
            <div className="settings-block space-y-3">
              <div>
                <div className="setting-label">
                  <span className="flex items-center gap-2"><Globe2 size={14} /> {s.allowlistTitle}</span>
                  <small>{s.allowlistActiveCount(getWhitelistKeywords(config).length)}</small>
                </div>
                <p className="toggle-description">{s.allowlistDesc}</p>
              </div>
              <div className="preset-list">
                {WHITELIST_PRESETS.map((preset) => {
                  const selected = config.whitelistPresets.includes(preset.id)
                  const enabledCount = selected ? preset.keywords.filter((keyword) => !config.disabledPresetKeywords.includes(keyword)).length : 0
                  const presetText = t.presets[preset.id]
                  return (
                    <div key={preset.id} className={`preset-item${selected ? ' selected' : ''}`}>
                      <button type="button" onClick={() => togglePreset(preset.id)} aria-pressed={selected} className="preset-toggle">
                        <span className={`checkbox-mark${selected ? ' checked' : ''}`}><Check size={11} strokeWidth={2.5} /></span>
                        <span className="min-w-0">
                          <span className="preset-title">{presetText.title}</span>
                          <span className="preset-desc truncate">{presetText.description}</span>
                        </span>
                      </button>
                      <details className="group px-3 pb-2.5 text-[11px] text-[var(--text-secondary)]">
                        <summary className="flex cursor-pointer items-center justify-between rounded px-1.5 py-1 hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]">
                          <span className="numeric">{s.keywordsCount(enabledCount, preset.keywords.length)}</span>
                          <ChevronDown size={12} className="transition-transform group-open:rotate-180" />
                        </summary>
                        <div className="mt-2 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2">
                          {preset.keywords.map((keyword) => {
                            const enabled = !config.disabledPresetKeywords.includes(keyword)
                            return (
                              <button
                                key={keyword}
                                type="button"
                                aria-pressed={enabled}
                                onClick={() => togglePresetKeyword(keyword)}
                                className={`keyword-chip${enabled ? '' : ' disabled'}`}
                              >
                                {keyword}
                              </button>
                            )
                          })}
                        </div>
                      </details>
                    </div>
                  )
                })}
              </div>
              <form onSubmit={(event) => { event.preventDefault(); submitCustomKeywords() }} className="flex gap-2">
                <input
                  value={customKeyword}
                  onChange={(event) => setCustomKeyword(event.target.value)}
                  placeholder={s.customKeywordPlaceholder}
                  aria-label={s.customKeywordAria}
                  className="field-input mt-0 flex-1"
                />
                <button type="submit" disabled={!customKeyword.trim()} className="secondary-button shrink-0">
                  <Plus size={13} /> {s.addBtn}
                </button>
              </form>
              {config.customWhitelist.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {config.customWhitelist.map((keyword) => (
                    <span key={keyword} className="keyword-pill">
                      <span className="truncate">{keyword}</span>
                      <button
                        type="button"
                        aria-label={s.removeKeywordAria(keyword)}
                        onClick={() => patchConfig({ customWhitelist: config.customWhitelist.filter((item) => item !== keyword) })}
                        className="text-[var(--text-secondary)] hover:text-[var(--status-error)]"
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <p className="toggle-description">{s.allowlistFooter}</p>
            </div>
          ) : isPaperMode ? (
            <div className="settings-block">
              <div className="setting-label">
                <span>{s.phoneSensLabel}</span>
                <small>{s.phoneConf(config.phoneDetectionThreshold.toFixed(2), Math.round(config.phoneDetectionThreshold * 100))}</small>
              </div>
              <div className="segmented-control">
                {phoneSensitivityOptions.map((option) => {
                  const selected = Math.abs(config.phoneDetectionThreshold - option.threshold) < 0.01
                  return (
                    <button
                      key={option.label}
                      type="button"
                      onClick={() => patchConfig({ phoneDetectionThreshold: option.threshold })}
                      aria-pressed={selected}
                      className={`choice-button${selected ? ' selected' : ''}`}
                    >
                      <span>{option.label}</span>
                      <span className="choice-sub">{option.badge}</span>
                    </button>
                  )
                })}
              </div>
              <div className="range-slider-row">
                <span>{s.strict}</span>
                <input
                  type="range"
                  aria-label={s.phoneThresholdAria}
                  min={0.2}
                  max={0.65}
                  step={0.05}
                  value={config.phoneDetectionThreshold}
                  onChange={(event) => patchConfig({ phoneDetectionThreshold: Number(event.target.value) })}
                  className="range-slider"
                />
                <span>{s.lenient}</span>
              </div>
            </div>
          ) : (
            <div className="settings-block">
              <div className="setting-label">
                <span>{s.gazeSensLabel}</span>
                <small>{s.gazeSensSub}</small>
              </div>
              <div className="segmented-control">
                {sensitivityOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => patchConfig({ sensitivity: option.value })}
                    aria-pressed={config.sensitivity === option.value}
                    className={`choice-button${config.sensitivity === option.value ? ' selected' : ''}`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p className="parameter-hint">
                ΔPitch {thresholds.pitchSafeMin.toFixed(0)}°~+{thresholds.pitchSafeMax.toFixed(0)}° / ΔYaw ±{thresholds.yawSafe.toFixed(0)}°
              </p>
            </div>
          )}

          <div className="toggle-list">
            {!isPaperMode && !isWebMode && (
              <div className="toggle-row">
                <div className="toggle-copy">
                  <div className="toggle-title">{s.gazePhoneBanTitle}</div>
                  <div className="toggle-description">{s.gazePhoneBanDesc}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.gazePhoneBanEnabled}
                  aria-label={s.gazePhoneBanTitle}
                  onClick={() => patchConfig({ gazePhoneBanEnabled: !config.gazePhoneBanEnabled })}
                  className="toggle-switch"
                >
                  <span />
                </button>
              </div>
            )}
            <div className="toggle-row">
              <div className="toggle-copy">
                <div className="toggle-title">{s.breaksTitle}</div>
                <div className="toggle-description">{s.breaksDesc}</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={config.breaksEnabled}
                aria-label={s.breaksTitle}
                onClick={() => patchConfig({ breaksEnabled: !config.breaksEnabled })}
                className="toggle-switch"
              >
                <span />
              </button>
            </div>
            {config.breaksEnabled && (
              <div className="inline-settings">
                <label className="field-label">
                  {s.breakEvery}
                  <div className="field-input-group">
                    <input
                      type="number"
                      min={20}
                      max={60}
                      value={config.breakIntervalMinutes}
                      onChange={(event) => patchConfig({ breakIntervalMinutes: Number(event.target.value) })}
                    />
                    <span>{s.minUnit}</span>
                  </div>
                </label>
                <label className="field-label">
                  {s.breakFor}
                  <div className="field-input-group">
                    <input
                      type="number"
                      min={3}
                      max={15}
                      value={config.breakDurationMinutes}
                      onChange={(event) => patchConfig({ breakDurationMinutes: Number(event.target.value) })}
                    />
                    <span>{s.minUnit}</span>
                  </div>
                </label>
              </div>
            )}
          </div>

          {isAncientMode ? (
            <div className="subtle-panel">
              <div className="flex items-start gap-3">
                <LockKeyhole className="mt-0.5 shrink-0 text-[var(--text-secondary)]" size={16} />
                <div>
                  <div className="toggle-title">{s.ancientLockTitle}</div>
                  <div className="toggle-description">{s.ancientLockDesc}</div>
                </div>
              </div>
              <div className="subtle-panel-footer">
                <span>{s.ancientLockRule}</span>
                <span className="keyword-chip">{s.ancientLockChip}</span>
              </div>
            </div>
          ) : (
            <div>
              <div className="toggle-row">
                <div className="toggle-copy">
                  <div className="toggle-title">{s.pipTitle}</div>
                  <div className="toggle-description">{isWebMode ? s.pipDescWeb : s.pipDescGaze}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.pipEnabled}
                  aria-label={s.pipTitle}
                  onClick={() => patchConfig({ pipEnabled: !config.pipEnabled })}
                  className="toggle-switch"
                >
                  <span />
                </button>
              </div>
              <div className="pip-status-row">
                <span className="pip-capability-label">
                  {pipCapabilities.documentPip ? s.pipDocLabel : pipCapabilities.canvasPip ? s.pipCanvasLabel : s.pipUnsupported}
                </span>
                <button
                  type="button"
                  onClick={onPreviewPip}
                  disabled={!config.pipEnabled || !pipCapabilities.supported}
                  className="secondary-button shrink-0"
                >
                  <PictureInPicture2 size={13} /> {s.previewPip}
                </button>
              </div>
            </div>
          )}

          <details className="advanced-settings group">
            <summary>
              <span className="flex items-center gap-2"><Settings2 size={15} /> {s.advancedTitle}</span>
              <ChevronDown size={15} className="transition-transform group-open:rotate-180" />
            </summary>
            <div className="advanced-content">
              {isWebMode ? (
                <div className="field-label">
                  {s.webCadenceLabel}
                  <div className="field-input-group">
                    <span className="numeric text-[var(--text-primary)]">{s.webCadenceValue}</span>
                  </div>
                </div>
              ) : isPaperMode ? (
                <>
                  <label className="field-label">
                    {s.phoneBufferLabel}
                    <input
                      type="number"
                      min={0.5}
                      max={10}
                      step={0.5}
                      value={config.paperPhoneBufferMs / 1000}
                      onChange={(event) => patchConfig({ paperPhoneBufferMs: Number(event.target.value) * 1000 })}
                      className="field-input"
                    />
                  </label>
                  <label className="field-label">
                    {s.awayBufferLabel}
                    <input
                      type="number"
                      min={1}
                      max={15}
                      step={0.5}
                      value={config.paperLeftSeatBufferMs / 1000}
                      onChange={(event) => patchConfig({ paperLeftSeatBufferMs: Number(event.target.value) * 1000 })}
                      className="field-input"
                    />
                  </label>
                </>
              ) : (
                <>
                  <label className="field-label">
                    {s.gazeBufferLabel}
                    <input
                      type="number"
                      min={1}
                      max={10}
                      step={0.5}
                      value={config.distractionBufferMs / 1000}
                      onChange={(event) => patchConfig({ distractionBufferMs: Number(event.target.value) * 1000 })}
                      className="field-input"
                    />
                  </label>
                  {config.gazePhoneBanEnabled && (
                    <label className="field-label">
                      {s.phoneBufferLabel}
                      <input
                        type="number"
                        min={0.5}
                        max={10}
                        step={0.5}
                        value={config.paperPhoneBufferMs / 1000}
                        onChange={(event) => patchConfig({ paperPhoneBufferMs: Number(event.target.value) * 1000 })}
                        className="field-input"
                      />
                    </label>
                  )}
                </>
              )}
              <label className={`field-label ${isPaperMode ? 'col-span-2' : ''}`}>
                {s.squatTargetLabel}
                <input
                  type="number"
                  min={5}
                  max={20}
                  value={config.squatTarget}
                  onChange={(event) => patchConfig({ squatTarget: Number(event.target.value) })}
                  className="field-input"
                />
              </label>
              {onToggleAlarmPreview && (
                <div className="advanced-card">
                  <div>
                    <div className="advanced-card-title">{s.alarmTitle}</div>
                    <div className="advanced-card-desc">{s.alarmDesc}</div>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleAlarmPreview}
                    aria-pressed={alarmPreviewing}
                    className={`secondary-button shrink-0${alarmPreviewing ? ' danger-active' : ''}`}
                  >
                    {alarmPreviewing ? <VolumeX size={13} /> : <Volume2 size={13} />}
                    {alarmPreviewing ? s.stopPreview : s.previewAlarm}
                  </button>
                </div>
              )}
            </div>
          </details>

          <div className="cta-wrap">
            <button
              type="button"
              onClick={onStart}
              disabled={!canStart}
              className="primary-cta"
            >
              {starting ? <Loader2 className="animate-spin" size={16} /> : <LockKeyhole size={15} />}
              {ctaLabel}
              {!starting && engineStatus !== 'LOADING' && <span className="cta-shortcut">↵</span>}
            </button>
            <div className="button-note">
              {isAncientMode ? <LockKeyhole className="mt-0.5 shrink-0" size={13} /> : <PictureInPicture2 className="mt-0.5 shrink-0" size={13} />}
              <p>
                {isAncientMode
                  ? s.noteAncient
                  : s.noteNormal(isWebMode ? s.noteTargetWeb : s.noteTargetVision)}
              </p>
            </div>
            <div className="mode-note">
              {isWebMode
                ? s.modeNoteWeb
                : isAncientMode
                  ? s.modeNoteAncient((config.paperPhoneBufferMs / 1000).toFixed(1), (config.paperLeftSeatBufferMs / 1000).toFixed(1))
                  : isPaperMode
                    ? s.modeNotePaper((config.paperPhoneBufferMs / 1000).toFixed(1), (config.paperLeftSeatBufferMs / 1000).toFixed(1))
                    : config.gazePhoneBanEnabled
                      ? s.modeNoteGazePhone((config.paperPhoneBufferMs / 1000).toFixed(1))
                      : s.modeNoteGaze}
            </div>
          </div>
        </div>
      </section>

      <section className="setup-panel">
        <div className="section-eyebrow">02 / {rightSectionTitle}</div>
        <div className="section-heading-row">
          <div>
            <h2 className="section-title">{rightSectionTitle}</h2>
            <p className="section-description">
              {isWebMode
                ? s.rightDescWeb
                : isAncientMode
                  ? s.rightDescAncient
                  : isPaperMode
                    ? s.rightDescPaper
                    : analysis?.baseline
                      ? s.rightDescGazeBaseline(formatSignedDegrees(analysis.baseline.pitch), formatSignedDegrees(analysis.baseline.yaw))
                      : s.rightDescGazeWait}
            </p>
          </div>
          <div className="section-actions">
            {!isPaperMode && !isWebMode && (
              <button
                type="button"
                onClick={onRecalibrate}
                disabled={!stream || cameraStatus !== 'READY' || isCalibrating}
                className="secondary-button"
              >
                <Crosshair size={13} className={isCalibrating ? 'animate-spin' : ''} />
                {isCalibrating ? s.calibratingBtn : s.recalibrateBtn}
              </button>
            )}
            {!isWebMode && cameraStatus === 'READY' && onDisableCamera && (
              <button
                type="button"
                onClick={onDisableCamera}
                className="secondary-button"
              >
                <CameraOff size={13} />
                {s.disableCamera}
              </button>
            )}
            <span className="local-badge">
              <ShieldCheck size={12} /> {s.localOnly}
            </span>
          </div>
        </div>

        <div className="viewfinder">
          {!isWebMode && (
            <div className="viewfinder-chrome" aria-hidden="true">
              <span className="viewfinder-corner tl" />
              <span className="viewfinder-corner tr" />
              <span className="viewfinder-corner bl" />
              <span className="viewfinder-corner br" />
            </div>
          )}
          {isWebMode ? (
            screenStream ? (
              <div className="web-audit-panel">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]"><ScanText size={14} /> {s.topStripTitle}</span>
                  <button type="button" onClick={onEnableScreenShare} className="secondary-button">{s.switchScreen}</button>
                </div>
                <div className="web-audit-image">
                  {ocrPreview
                    ? <img src={ocrPreview} alt={s.topStripAlt} className="max-h-full w-full object-contain" />
                    : <span className="flex items-center gap-2 text-xs text-[var(--text-secondary)]"><Loader2 size={15} className="animate-spin" /> {s.ocrInit}</span>}
                </div>
                <div className="web-audit-result">
                  <div className="max-h-12 overflow-y-auto break-all font-mono text-[11px] leading-5">
                    {s.ocrTextPrefix} &ldquo;{ocrAuditResult?.rawText.trim() || s.ocrWaiting}&rdquo;
                  </div>
                  <div className="mt-1.5 font-semibold text-[var(--text-primary)]">
                    {ocrAuditResult?.status === 'SAFE'
                      ? s.ocrSafe(ocrAuditResult.matchedKeyword)
                      : ocrAuditResult?.status === 'WARNING'
                        ? s.ocrWarn(ocrAuditResult.matchedKeyword)
                        : s.ocrUnrecognized}
                  </div>
                  {ocrAuditResult?.status === 'WARNING' && ocrAuditResult.matchedKeyword && (
                    <button type="button" onClick={() => addCustomKeywords(ocrAuditResult.matchedKeyword)} className="secondary-button mt-2">
                      {s.addAllowlistBtn(ocrAuditResult.matchedKeyword)}
                    </button>
                  )}
                </div>
                {screenSurface && screenSurface !== 'monitor' && (
                  <p className="text-[11px] leading-4 text-[var(--status-warning)]">{s.screenSurfaceTip}</p>
                )}
              </div>
            ) : (
              <div className="camera-empty">
                {screenStatus === 'REQUESTING' ? <Loader2 className="animate-spin" size={26} /> : <MonitorUp size={26} />}
                <p>{screenStatus === 'REQUESTING' ? s.screenRequesting : s.screenPrompt}</p>
                <p>{s.screenHelp}</p>
                {screenError && <p className="text-[var(--status-error)]">{screenError}</p>}
                <button type="button" onClick={onEnableScreenShare} disabled={screenStatus === 'REQUESTING'} className="secondary-button">
                  <MonitorUp size={14} /> {s.authorizeScreen}
                </button>
              </div>
            )
          ) : stream ? (
            <>
              <video ref={videoRef} autoPlay muted playsInline onLoadedMetadata={(event) => void event.currentTarget.play().catch(() => undefined)} className="h-full w-full -scale-x-100 object-cover" />
              <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
              {isPaperMode ? (
                <>
                  <div className={paperAnalysis?.isPhoneDetected ? 'camera-chip alert' : 'camera-chip'}>
                    <span className={`status-dot ${
                      paperAnalysis?.isPhoneDetected
                        ? 'text-[var(--status-error)]'
                        : engineStatus === 'READY'
                          ? 'text-[#F4F4F6]'
                          : 'text-[var(--status-warning)]'
                    }`} />
                    {paperAnalysis?.isPhoneDetected
                      ? s.phoneDetectedChip((paperAnalysis.maxConfidence * 100).toFixed(0))
                      : engineStatus === 'READY'
                        ? s.phoneReadyChip
                        : engineStatus === 'LOADING'
                          ? s.phoneLoadingChip
                          : s.engineWaitingChip}
                  </div>
                  <div className={paperAnalysis?.isPhoneDetected ? 'camera-metrics error' : paperAnalysis && !paperAnalysis.isUserPresent ? 'camera-metrics warning' : 'camera-metrics'}>
                    <div className="font-semibold">
                      {paperAnalysis?.isPhoneDetected
                        ? s.paperRemovePhone
                        : !paperAnalysis
                          ? s.paperInitYolo
                          : paperAnalysis.isUserPresent
                            ? s.paperAtDesk
                            : s.paperNoPerson}
                    </div>
                    <div className="mt-0.5 text-[10px] opacity-85">
                      {!paperAnalysis
                        ? s.paperLoadingModel
                        : paperAnalysis.isUserPresent
                          ? paperAnalysis.faceDetected
                            ? s.paperFaceTracked
                            : s.paperUpperTracked
                          : s.paperKeepInFrame}
                    </div>
                  </div>
                  <div className="camera-bottom-pill">
                    <span className="status-dot" /> {s.paperBottomPill}
                  </div>
                </>
              ) : (
                <>
                  <div className={config.gazePhoneBanEnabled && analysis?.isPhoneDetected ? 'camera-chip alert' : 'camera-chip'}>
                    <span className={`status-dot ${
                      config.gazePhoneBanEnabled && analysis?.isPhoneDetected
                        ? 'text-[var(--status-error)]'
                        : analysis?.faceDetected
                          ? 'text-[#F4F4F6]'
                          : 'text-[var(--status-warning)]'
                    }`} />
                    {config.gazePhoneBanEnabled && analysis?.isPhoneDetected
                      ? s.phoneDetectedChip(((analysis.phoneMaxConfidence ?? 0) * 100).toFixed(0))
                      : analysis?.faceDetected
                        ? s.faceAligned
                        : s.searchingFace}
                  </div>
                  <div className={config.gazePhoneBanEnabled && analysis?.isPhoneDetected ? 'camera-metrics error' : zoneColorClass}>
                    <div className="font-semibold">
                      ΔPitch {formatSignedDegrees(analysis?.relativePose.deltaPitch)} / ΔYaw {formatSignedDegrees(analysis?.relativePose.deltaYaw)}
                    </div>
                    <div className="mt-0.5 font-medium">
                      {config.gazePhoneBanEnabled && analysis?.isPhoneDetected ? s.paperRemovePhone : `${s.zonePrefix} ${zoneLabel}`}
                    </div>
                    <div className="mt-0.5 text-[10px] opacity-80">
                      Abs Pitch {formatSignedDegrees(analysis?.headPose.pitch)} · Iris Y {analysis?.irisRatios.averageY?.toFixed(2) ?? '--'}
                    </div>
                  </div>
                  <div className="camera-bottom-pill">
                    <span className="status-dot" /> {analysis?.baseline ? s.gazeBottomReady : s.gazeBottomWait}
                  </div>
                </>
              )}
            </>
          ) : (
            <div className="camera-empty">
              {cameraStatus === 'REQUESTING' ? (
                <Loader2 className="animate-spin" size={26} />
              ) : (
                <Camera size={26} />
              )}
              <p>
                {cameraStatus === 'ERROR'
                  ? s.camErrorTitle
                  : cameraStatus === 'REQUESTING'
                    ? s.camReqTitle
                    : isPaperMode
                      ? s.camPromptPaper
                      : s.camPromptGaze}
              </p>
              {cameraError && <p className="text-[var(--status-error)]">{cameraError}</p>}
              <button
                type="button"
                onClick={onEnableCamera}
                disabled={cameraStatus === 'REQUESTING'}
                className="secondary-button"
              >
                <RefreshCw size={14} /> {cameraStatus === 'ERROR' ? s.reauthorizeCam : s.enableCam}
              </button>
            </div>
          )}
        </div>

        {isWebMode && (
          <div className={`web-self-card${cameraStatus === 'READY' ? ' active' : ''}`}>
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                {statusIcon(cameraStatus)}
                <span>{s.selfViewTitle}</span>
              </span>
              {cameraStatus === 'READY' ? (
                onDisableCamera && (
                  <button
                    type="button"
                    onClick={onDisableCamera}
                    className="secondary-button shrink-0"
                  >
                    <CameraOff size={13} /> {s.disableCamera}
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={onEnableCamera}
                  disabled={cameraStatus === 'REQUESTING'}
                  className="secondary-button shrink-0"
                >
                  <Camera size={13} /> {cameraStatus === 'REQUESTING' ? s.requestingShort : s.enableCam}
                </button>
              )}
            </div>
            {cameraStatus === 'READY' && stream ? (
              <div className="mt-2.5 overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--video-canvas)]">
                <video
                  ref={webCameraVideoRef}
                  autoPlay
                  muted
                  playsInline
                  onLoadedMetadata={(event) => void event.currentTarget.play().catch(() => undefined)}
                  className="aspect-video w-full -scale-x-100 object-contain"
                />
              </div>
            ) : (
              <p className="mt-2 text-[11px] leading-5 text-[var(--text-secondary)]">
                {s.selfViewOffNote}
              </p>
            )}
            {cameraStatus === 'ERROR' && cameraError && (
              <p className="mt-1.5 text-[11px] leading-4 text-[var(--status-error)]">{cameraError}</p>
            )}
          </div>
        )}

        <div className="hardware-grid">
          <div className="hardware-card">
            <div className="hardware-title"><Camera size={12} /> {s.hwCamera}</div>
            <div className="hardware-value">
              {isWebMode
                ? cameraStatus === 'READY' ? s.hwCamOptionalReady : cameraStatus === 'REQUESTING' ? s.hwRequesting : s.hwCamOptionalOff
                : cameraStatus === 'READY' ? s.hwCamReady : cameraStatus === 'REQUESTING' ? s.hwRequesting : cameraStatus === 'ERROR' ? s.hwCamError : s.hwWaiting}
            </div>
          </div>
          <div className="hardware-card">
            <div className="hardware-title"><ScanText size={12} /> {s.hwEngine}</div>
            <div className="hardware-value" title={isWebMode ? 'Tesseract OCR' : isPaperMode ? `YOLO11n · ${(paperAnalysis?.detectorProvider ?? 'wasm').toUpperCase()}` : 'MediaPipe Vision'}>
              {engineStatus === 'READY' ? s.hwEngReady : engineStatus === 'LOADING' ? s.hwEngLoading : engineStatus === 'ERROR' ? s.hwEngError : s.hwEngIdle}
            </div>
          </div>
          <div className="hardware-card">
            <div className="hardware-title">{isAncientMode ? <LockKeyhole size={12} /> : <PictureInPicture2 size={12} />} {isAncientMode ? s.hwFullscreen : s.hwPip}</div>
            <div className="hardware-value">{isAncientMode ? s.hwFullscreenEnabled : pipCapabilities.supported ? s.hwPipEnabled : s.hwPipUnavailable}</div>
          </div>
        </div>
        {engineError && (
          <div className="error-banner">
            <CircleAlert className="mt-0.5 shrink-0" size={14} /> {engineError}
          </div>
        )}
      </section>
    </main>
  )
}
