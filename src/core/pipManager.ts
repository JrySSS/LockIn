import { getTranslations, type AppLang } from '../i18n/translations'
import type { SessionSnapshot } from '../types/focus'
import { RED_ZONE_BUFFER_MS, YELLOW_ZONE_BUFFER_MS, type PostureZone } from './visionEngine'

const PIP_WIDTH = 260
const PIP_HEIGHT = 150
const CANVAS_FRAME_RATE = 15

type DocumentPipWindow = Window & { document: Document }

interface DocumentPictureInPictureApi {
  requestWindow: (options: { width: number; height: number }) => Promise<DocumentPipWindow>
}

interface DocumentPipExtensions {
  pictureInPictureEnabled?: boolean
  pictureInPictureElement?: Element | null
  exitPictureInPicture?: () => Promise<void>
}

type CanvasCaptureElement = HTMLCanvasElement & {
  captureStream?: (frameRate?: number) => MediaStream
}

type PictureInPictureVideo = HTMLVideoElement & {
  requestPictureInPicture?: () => Promise<unknown>
}

export type PipMode = 'DOCUMENT' | 'CANVAS'

export interface PipCapabilities {
  documentPip: boolean
  canvasPip: boolean
  supported: boolean
  preferredMode: PipMode | null
}

interface DocumentElements {
  window: DocumentPipWindow
  root: HTMLDivElement
  timer: HTMLDivElement
  hearts: HTMLDivElement
  statusDot: HTMLSpanElement
  statusText: HTMLSpanElement
  progress: HTMLDivElement
}

interface Presentation {
  label: string
  color: string
  dotColor: string
  alert: boolean
  progress: number
}

export function getPipCapabilities(): PipCapabilities {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { documentPip: false, canvasPip: false, supported: false, preferredMode: null }
  }

  const documentPip = Boolean(
    (window as unknown as { documentPictureInPicture?: DocumentPictureInPictureApi }).documentPictureInPicture,
  )
  const video = document.createElement('video') as PictureInPictureVideo
  const canvas = document.createElement('canvas') as CanvasCaptureElement
  const pipDocument = document as Document & DocumentPipExtensions
  const canvasPip = Boolean(
    pipDocument.pictureInPictureEnabled !== false &&
    typeof video.requestPictureInPicture === 'function' &&
    typeof canvas.captureStream === 'function',
  )

  return {
    documentPip,
    canvasPip,
    supported: documentPip || canvasPip,
    preferredMode: documentPip ? 'DOCUMENT' : canvasPip ? 'CANVAS' : null,
  }
}

export function formatPipCountdown(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function dotColorForZone(zone: PostureZone) {
  if (zone === 'SAFE') return '#22C55E'
  if (zone === 'YELLOW') return '#D9A441'
  if (zone === 'RED') return '#EF4444'
  return '#F4F4F6'
}

function presentationFor(snapshot: SessionSnapshot, lang: AppLang, zone: PostureZone = 'NONE'): Presentation {
  const p = getTranslations(lang).pip
  if (snapshot.state === 'ALARM_LOCKED') {
    return {
      label: p.alarmLocked,
      color: '#EF4444',
      dotColor: '#EF4444',
      alert: true,
      progress: 1,
    }
  }
  if (snapshot.state === 'WARNING') {
    const isPaperMode = snapshot.mode === 'PAPER_NO_PHONE'
    const isWebMode = snapshot.mode === 'WEB_LOCKIN'
    const livesText = p.livesText(snapshot.remainingLives)
    const label = snapshot.lastViolation?.reason === 'SCREEN_SHARE_STOPPED'
      ? p.screenStopped
      : snapshot.lastViolation?.reason === 'NON_WHITELIST_SITE'
        ? p.blockedSite(livesText)
        : isPaperMode
          ? p.paperWarn(livesText)
          : isWebMode
            ? p.webWarn(livesText)
            : p.gazeWarn(snapshot.warningCount, livesText)
    return {
      label,
      color: '#EF4444',
      dotColor: '#EF4444',
      alert: true,
      progress: 1,
    }
  }

  if (snapshot.state === 'FOCUSING' && (snapshot.isDistracted || snapshot.distractionBufferMs > 0)) {
    const bufferLimit = snapshot.distractionBufferLimitMs || snapshot.config.distractionBufferMs
    const isPaperMode = snapshot.mode === 'PAPER_NO_PHONE'
    const isWebMode = snapshot.mode === 'WEB_LOCKIN'
    const isYellow = !isPaperMode && !isWebMode && bufferLimit === YELLOW_ZONE_BUFFER_MS
    const isRed = (!isPaperMode && !isWebMode && bufferLimit === RED_ZONE_BUFFER_MS) ||
      snapshot.distractionReason === 'PHONE_DETECTED'
    let label: string = isWebMode ? p.webBufferDefault : p.gazeBufferDefault
    if (snapshot.distractionReason === 'NON_WHITELIST_SITE') {
      label = p.nonWhitelist
    } else if (snapshot.distractionReason === 'PHONE_DETECTED') {
      label = p.phone
    } else if (snapshot.distractionReason === 'HEAD_PITCH') {
      label = isYellow ? p.pitchYellow : isRed ? p.pitchRed : p.pitchDefault
    } else if (snapshot.distractionReason === 'HEAD_TURN') {
      label = isYellow ? p.yawYellow : isRed ? p.yawRed : p.yawDefault
    } else if (snapshot.distractionReason === 'GAZE_OFF_SCREEN') {
      label = p.gazeOff
    } else if (snapshot.distractionReason === 'LEFT_SEAT') {
      label = isPaperMode ? p.awayPaper : p.awayGaze
    }
    const activeColor = isRed ? '#EF4444' : '#D9A441'
    return {
      label,
      color: activeColor,
      dotColor: activeColor,
      alert: snapshot.distractionReason === 'NON_WHITELIST_SITE',
      progress: Math.min(1, snapshot.distractionBufferMs / bufferLimit),
    }
  }

  const isPaperMode = snapshot.mode === 'PAPER_NO_PHONE'
  const isWebMode = snapshot.mode === 'WEB_LOCKIN'
  const labels: Partial<Record<SessionSnapshot['state'], string>> = {
    IDLE: isWebMode ? p.webReady : p.ready,
    FOCUSING: snapshot.cooldownRemainingMs > 0
      ? p.resuming
      : isWebMode
        ? p.webAuditing
        : isPaperMode
          ? p.paperActive
          : p.focusing,
    BREAKING: p.breaking,
    COMPLETED: p.completed,
  }
  const dotColor = snapshot.state === 'FOCUSING' && snapshot.cooldownRemainingMs <= 0
    ? dotColorForZone(zone)
    : '#F4F4F6'
  return {
    label: labels[snapshot.state] ?? 'LockIn',
    color: '#F4F4F6',
    dotColor,
    alert: false,
    progress: 0,
  }
}

function heartsFor(snapshot: SessionSnapshot) {
  const lives = Math.max(0, Math.min(3, snapshot.remainingLives))
  return `${'♥'.repeat(lives)}${'♡'.repeat(3 - lives)}`
}

export class PipManager {
  private snapshot: SessionSnapshot | null = null
  private zone: PostureZone = 'NONE'
  private lang: AppLang = 'en'
  private mode: PipMode | null = null
  private onModeChange: ((mode: PipMode | null) => void) | undefined
  private documentElements: DocumentElements | null = null
  private documentPageHideHandler: (() => void) | null = null
  private canvas: CanvasCaptureElement | null = null
  private canvasContext: CanvasRenderingContext2D | null = null
  private video: PictureInPictureVideo | null = null
  private stream: MediaStream | null = null
  private videoLeaveHandler: (() => void) | null = null
  private openGeneration = 0

  constructor(onModeChange?: (mode: PipMode | null) => void) {
    this.onModeChange = onModeChange
  }

  get currentMode() {
    return this.mode
  }

  get isOpen() {
    return this.mode !== null
  }

  async open(snapshot: SessionSnapshot, zone: PostureZone = 'NONE'): Promise<PipMode> {
    this.snapshot = snapshot
    this.zone = zone
    if (this.mode) {
      this.render()
      return this.mode
    }
    const gen = ++this.openGeneration

    const capabilities = getPipCapabilities()
    const errors: unknown[] = []

    if (capabilities.documentPip) {
      try {
        await this.openDocumentPip(gen)
        return 'DOCUMENT'
      } catch (error) {
        errors.push(error)
        await this.closeDocumentPip(false)
      }
    }

    if (capabilities.canvasPip && this.openGeneration === gen) {
      try {
        await this.openCanvasPip(gen)
        return 'CANVAS'
      } catch (error) {
        errors.push(error)
        await this.closeCanvasPip(false)
      }
    }

    if (errors.length > 0) {
      throw new AggregateError(errors, 'Unable to open Picture-in-Picture window. Check browser permissions and retry.')
    }
    throw new Error('This browser does not support Document PiP or Canvas Video PiP')
  }

  setLanguage(lang: AppLang) {
    if (this.lang === lang) return
    this.lang = lang
    if (this.documentElements) {
      const p = getTranslations(lang).pip
      this.documentElements.window.document.title = p.title
      this.documentElements.hearts.setAttribute('aria-label', p.heartsAria)
    }
    this.render()
  }

  update(snapshot: SessionSnapshot, zone: PostureZone = 'NONE') {
    this.snapshot = snapshot
    this.zone = zone
    this.render()
  }

  async close() {
    this.openGeneration += 1
    const previousMode = this.mode
    this.mode = null
    if (previousMode === 'DOCUMENT' || this.documentElements) await this.closeDocumentPip(true)
    if (previousMode === 'CANVAS' || this.video) await this.closeCanvasPip(true)
    if (previousMode) this.onModeChange?.(null)
  }

  async dispose() {
    await this.close()
    this.snapshot = null
    this.onModeChange = undefined
  }

  private async openDocumentPip(gen: number) {
    const api = (window as unknown as { documentPictureInPicture?: DocumentPictureInPictureApi })
      .documentPictureInPicture
    if (!api) throw new Error('Document Picture-in-Picture API is unavailable')

    const pipWindow = await api.requestWindow({ width: PIP_WIDTH, height: PIP_HEIGHT })
    if (this.openGeneration !== gen) {
      pipWindow.close()
      throw new Error('Picture-in-Picture request cancelled')
    }
    try {
      this.documentElements = this.createDocumentInterface(pipWindow)
      this.documentPageHideHandler = () => {
        this.clearDocumentReferences()
        if (this.mode === 'DOCUMENT') {
          this.mode = null
          this.onModeChange?.(null)
        }
      }
      pipWindow.addEventListener('pagehide', this.documentPageHideHandler)
      this.mode = 'DOCUMENT'
      this.renderDocument()
      this.onModeChange?.('DOCUMENT')
    } catch (error) {
      pipWindow.close()
      throw error
    }
  }

  private createDocumentInterface(pipWindow: DocumentPipWindow): DocumentElements {
    const doc = pipWindow.document
    const p = getTranslations(this.lang).pip
    doc.title = p.title
    const style = doc.createElement('style')
    style.textContent = `
      * { box-sizing: border-box; }
      html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; }
      body { background: #07080A; color: #F4F4F6; font-family: Inter, -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif; }
      .lockin-pip { --alert-color: #EF4444; --alert-bg: #241416; width: 100%; height: 100%; padding: 12px 14px; background: #07080A; border: 1px solid #22242A; outline: 2px solid transparent; outline-offset: -2px; }
      .top { display: flex; align-items: center; gap: 7px; min-height: 22px; font-size: 11px; line-height: 1.2; color: #8A8F98; }
      .dot { width: 8px; height: 8px; flex: 0 0 8px; border-radius: 50%; background: #F4F4F6; transition: background-color 140ms ease, box-shadow 140ms ease; }
      .timer { margin-top: 2px; font: 600 32px/1.1 ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; letter-spacing: -1px; }
      .hearts { height: 22px; margin-top: 2px; color: #EF4444; font-size: 16px; letter-spacing: 3px; }
      .track { width: 100%; height: 4px; margin-top: 8px; overflow: hidden; border-radius: 999px; background: #22242A; }
      .bar { width: 0; height: 100%; border-radius: inherit; background: #D9A441; transition: width 160ms linear; }
      .alert { animation: lockin-alert 700ms ease-in-out infinite; }
      @keyframes lockin-alert {
        0%, 100% { background: #07080A; outline-color: var(--alert-color); }
        50% { background: var(--alert-bg); outline-color: transparent; }
      }
    `
    doc.head.append(style)

    const root = doc.createElement('div')
    root.className = 'lockin-pip'
    const top = doc.createElement('div')
    top.className = 'top'
    const statusDot = doc.createElement('span')
    statusDot.className = 'dot'
    const statusText = doc.createElement('span')
    statusText.textContent = p.ready
    top.append(statusDot, statusText)

    const timer = doc.createElement('div')
    timer.className = 'timer'
    timer.textContent = '00:00'
    const hearts = doc.createElement('div')
    hearts.className = 'hearts'
    hearts.setAttribute('aria-label', p.heartsAria)
    const track = doc.createElement('div')
    track.className = 'track'
    const progress = doc.createElement('div')
    progress.className = 'bar'
    track.append(progress)
    root.append(top, timer, hearts, track)
    doc.body.append(root)
    return { window: pipWindow, root, timer, hearts, statusDot, statusText, progress }
  }

  private async openCanvasPip(gen: number) {
    const canvas = document.createElement('canvas') as CanvasCaptureElement
    canvas.width = PIP_WIDTH
    canvas.height = PIP_HEIGHT
    const context = canvas.getContext('2d')
    if (!context || typeof canvas.captureStream !== 'function') {
      throw new Error('Canvas captureStream is unavailable')
    }

    const video = document.createElement('video') as PictureInPictureVideo
    if (typeof video.requestPictureInPicture !== 'function') {
      throw new Error('Video Picture-in-Picture API is unavailable')
    }
    video.muted = true
    video.autoplay = true
    video.playsInline = true
    video.setAttribute('aria-hidden', 'true')
    Object.assign(video.style, {
      position: 'fixed',
      left: '-10000px',
      bottom: '0',
      width: '2px',
      height: '2px',
      opacity: '0',
      pointerEvents: 'none',
    })

    this.canvas = canvas
    this.canvasContext = context
    this.video = video
    this.renderCanvas()
    this.stream = canvas.captureStream(CANVAS_FRAME_RATE)
    video.srcObject = this.stream
    this.videoLeaveHandler = () => {
      void this.closeCanvasPip(false).then(() => {
        if (this.mode === 'CANVAS') {
          this.mode = null
          this.onModeChange?.(null)
        }
      })
    }
    video.addEventListener('leavepictureinpicture', this.videoLeaveHandler)
    document.body.append(video)
    await Promise.race([
      (async () => {
        await video.play()
        await video.requestPictureInPicture()
      })(),
      new Promise<never>((_, reject) => {
        window.setTimeout(() => reject(new Error('Picture-in-Picture request timed out')), 3000)
      }),
    ])
    if (this.openGeneration !== gen) {
      await this.closeCanvasPip(true)
      throw new Error('Picture-in-Picture request cancelled')
    }
    this.mode = 'CANVAS'
    this.renderCanvas()
    this.onModeChange?.('CANVAS')
  }

  private render() {
    if (this.mode === 'DOCUMENT') this.renderDocument()
    if (this.mode === 'CANVAS') this.renderCanvas()
  }

  private renderDocument() {
    const elements = this.documentElements
    if (!elements || !this.snapshot) return

    const presentation = presentationFor(this.snapshot, this.lang, this.zone)
    const remainingMs = this.snapshot.state === 'BREAKING'
      ? this.snapshot.breakRemainingMs
      : this.snapshot.remainingMs
    elements.root.style.setProperty('--alert-color', presentation.color)
    elements.root.style.setProperty('--alert-bg', presentation.color === '#D9A441' ? '#3A2A10' : '#451A1D')
    elements.root.classList.toggle('alert', presentation.alert)
    elements.timer.textContent = formatPipCountdown(remainingMs)
    elements.hearts.textContent = heartsFor(this.snapshot)
    elements.statusDot.style.background = presentation.dotColor
    elements.statusDot.style.color = presentation.dotColor
    elements.statusDot.style.boxShadow = presentation.dotColor === '#F4F4F6'
      ? 'none'
      : `0 0 6px ${presentation.dotColor}`
    elements.statusText.textContent = presentation.label
    elements.statusText.style.color = presentation.color
    elements.progress.style.width = `${presentation.progress * 100}%`
    elements.progress.style.background = presentation.color
    elements.window.document.body.style.background = presentation.alert
      ? presentation.color === '#D9A441' ? '#2A2112' : '#2A1215'
      : '#07080A'
  }

  private renderCanvas() {
    const context = this.canvasContext
    const canvas = this.canvas
    if (!context || !canvas || !this.snapshot) return

    const presentation = presentationFor(this.snapshot, this.lang, this.zone)
    const remainingMs = this.snapshot.state === 'BREAKING'
      ? this.snapshot.breakRemainingMs
      : this.snapshot.remainingMs
    const alertFlash = presentation.alert && Math.floor(Date.now() / 350) % 2 === 0
    context.clearRect(0, 0, PIP_WIDTH, PIP_HEIGHT)
    context.fillStyle = alertFlash
      ? presentation.color === '#D9A441' ? '#3A2A10' : '#451A1D'
      : '#07080A'
    context.fillRect(0, 0, PIP_WIDTH, PIP_HEIGHT)
    context.strokeStyle = presentation.alert ? presentation.color : '#22242A'
    context.lineWidth = presentation.alert && alertFlash ? 4 : 1
    context.strokeRect(0.5, 0.5, PIP_WIDTH - 1, PIP_HEIGHT - 1)

    context.fillStyle = presentation.dotColor
    context.beginPath()
    context.arc(18, 20, 4, 0, Math.PI * 2)
    context.fill()
    context.fillStyle = presentation.color
    context.font = '500 11px Inter, -apple-system, BlinkMacSystemFont, sans-serif'
    context.textBaseline = 'middle'
    const maxLabelWidth = PIP_WIDTH - 43
    let label = presentation.label
    while (label.length > 4 && context.measureText(label).width > maxLabelWidth) {
      label = `${label.slice(0, -2)}…`
    }
    context.fillText(label, 29, 20)

    context.fillStyle = '#F4F4F6'
    context.font = '600 32px ui-monospace, SFMono-Regular, Menlo, monospace'
    context.textBaseline = 'alphabetic'
    context.fillText(formatPipCountdown(remainingMs), 14, 66)

    context.fillStyle = '#EF4444'
    context.font = '16px system-ui, sans-serif'
    context.fillText(heartsFor(this.snapshot), 14, 92)

    context.fillStyle = '#22242A'
    context.fillRect(14, 126, PIP_WIDTH - 28, 4)
    context.fillStyle = presentation.color
    context.fillRect(14, 126, (PIP_WIDTH - 28) * presentation.progress, 4)
  }

  private async closeDocumentPip(closeWindow: boolean) {
    const elements = this.documentElements
    if (elements && this.documentPageHideHandler) {
      elements.window.removeEventListener('pagehide', this.documentPageHideHandler)
    }
    if (closeWindow && elements && !elements.window.closed) elements.window.close()
    this.clearDocumentReferences()
  }

  private clearDocumentReferences() {
    this.documentElements = null
    this.documentPageHideHandler = null
  }

  private async closeCanvasPip(exitPictureInPicture: boolean) {
    const video = this.video
    const pipDocument = document as Document & DocumentPipExtensions
    if (video && this.videoLeaveHandler) {
      video.removeEventListener('leavepictureinpicture', this.videoLeaveHandler)
    }
    if (
      exitPictureInPicture &&
      video &&
      pipDocument.pictureInPictureElement === video &&
      pipDocument.exitPictureInPicture
    ) {
      try {
        await pipDocument.exitPictureInPicture()
      } catch {
        // The window may already have been closed by the user.
      }
    }

    video?.pause()
    if (video) video.srcObject = null
    this.stream?.getTracks().forEach((track) => track.stop())
    video?.remove()
    this.video = null
    this.stream = null
    this.canvas = null
    this.canvasContext = null
    this.videoLeaveHandler = null
  }
}
