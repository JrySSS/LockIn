import { createWorker, type Worker as TesseractWorker } from 'tesseract.js'
import { getTranslations, type AppLang } from '../i18n/translations'
import {
  WHITELIST_PRESETS,
  type FocusConfig,
  type OcrAuditResult,
} from '../types/focus'

export const OCR_AUDIT_INTERVAL_MS = 1500
export const TOP_STRIP_HEIGHT_RATIO = 0.14

export type OcrEngineStatus = 'IDLE' | 'LOADING' | 'READY' | 'ERROR'

export interface OcrAuditFrame extends OcrAuditResult {
  previewDataUrl: string
}

interface OcrAuditOptions {
  isLockInFocused?: boolean
  customWhitelist?: string[]
  lang?: AppLang
}

export const ENTERTAINMENT_BLACKLIST = [
  'bilibili', '哔哩哔哩', 'youtube', 'weibo', '微博', 'xiaohongshu', '小红书',
  'douyin', '抖音', 'tiktok', 'twitter', 'x.com', 'instagram', 'netflix',
  'iqiyi', '爱奇艺', 'tencent video', '腾讯视频', 'steam', 'reddit', 'nga', '贴吧',
]

let worker: TesseractWorker | null = null
let workerPromise: Promise<TesseractWorker> | null = null
let status: OcrEngineStatus = 'IDLE'
let generation = 0

export function getOcrEngineStatus() {
  return status
}

export function initOcrEngine(): Promise<TesseractWorker> {
  if (worker) return Promise.resolve(worker)
  if (workerPromise) return workerPromise

  const currentGeneration = generation
  status = 'LOADING'
  const request = createWorker(['eng', 'chi_sim'])
  workerPromise = request
  void request.then((instance) => {
    if (currentGeneration !== generation) {
      void instance.terminate()
      return
    }
    worker = instance
    status = 'READY'
  }).catch(() => {
    if (currentGeneration === generation) status = 'ERROR'
  }).finally(() => {
    if (workerPromise === request) workerPromise = null
  })
  return request
}

export async function terminateOcrEngine() {
  generation += 1
  const pending = workerPromise
  const activeWorker = worker
  worker = null
  workerPromise = null
  status = 'IDLE'
  const instance = activeWorker ?? await pending?.catch(() => null)
  if (instance) await instance.terminate()
}

function normalizeText(value: string) {
  return value.toLowerCase().replace(/\s+/g, ' ').trim()
}

export function normalizeWhitelistEntry(raw: string): string {
  const value = normalizeText(raw)
  if (/^(https?:\/\/|www\.|localhost(?::\d+)?[/?#])|^[^\s/?#]+\.[^\s/?#]+\//.test(value)) {
    return value.replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0]
  }
  return value
}

export function parseWhitelistInput(raw: string): string[] {
  return [...new Set(raw.split(/[,，;；\n\r]+/).map(normalizeWhitelistEntry).filter(Boolean))]
}

function firstMatch(text: string, keywords: string[]) {
  const compactText = text.replace(/[\s\-_./:]+/g, '')
  return keywords.find((keyword) => {
    const normalized = normalizeText(keyword)
    const compactKeyword = normalized.replace(/[\s\-_./:]+/g, '')
    const hasCjk = /[\u4e00-\u9fff]/.test(compactKeyword)
    return normalized.length > 0 && (text.includes(normalized) ||
      (compactKeyword.length >= (hasCjk ? 2 : 3) && compactText.includes(compactKeyword)))
  })
}

export function getWhitelistKeywords(config: Pick<FocusConfig, 'whitelistPresets' | 'customWhitelist'> &
  Partial<Pick<FocusConfig, 'disabledPresetKeywords'>>) {
  const disabled = new Set(config.disabledPresetKeywords?.map(normalizeWhitelistEntry))
  const presetKeywords = WHITELIST_PRESETS
    .filter((preset) => config.whitelistPresets.includes(preset.id))
    .flatMap((preset) => preset.keywords)
    .map(normalizeWhitelistEntry)
    .filter((keyword) => !disabled.has(keyword))
  return [...new Set([...presetKeywords, ...config.customWhitelist.map(normalizeWhitelistEntry)].filter(Boolean))]
}

export function auditOcrText(
  rawText: string,
  whitelistKeywords: string[],
  timestamp = Date.now(),
  options?: OcrAuditOptions,
): OcrAuditResult {
  if (options?.isLockInFocused) {
    return {
      status: 'SAFE',
      rawText,
      matchedKeyword: getTranslations(options.lang ?? 'en').ocr.lockInWindow,
      timestamp,
    }
  }
  const normalizedText = normalizeText(rawText)
  if (normalizedText.replace(/\s/g, '').length < 3) {
    return { status: 'UNRECOGNIZED', rawText, matchedKeyword: '', timestamp }
  }

  const customMatch = firstMatch(normalizedText, options?.customWhitelist?.map(normalizeWhitelistEntry) ?? [])
  if (customMatch) return { status: 'SAFE', rawText, matchedKeyword: customMatch, timestamp }

  const blacklistMatch = firstMatch(normalizedText, ENTERTAINMENT_BLACKLIST)
  if (blacklistMatch) return { status: 'WARNING', rawText, matchedKeyword: blacklistMatch, timestamp }

  const whitelistMatch = firstMatch(normalizedText, whitelistKeywords)
  if (whitelistMatch) return { status: 'SAFE', rawText, matchedKeyword: whitelistMatch, timestamp }

  const recognizedLabel = rawText.split('\n').map((line) => line.trim()).find(Boolean)?.slice(0, 64) ?? ''
  return {
    status: 'WARNING',
    rawText,
    matchedKeyword: recognizedLabel,
    timestamp,
  }
}

export async function captureTopStripAndAudit(
  screenVideoElement: HTMLVideoElement,
  whitelistKeywords: string[],
  options?: OcrAuditOptions,
): Promise<OcrAuditFrame> {
  const sourceWidth = screenVideoElement.videoWidth
  const sourceHeight = screenVideoElement.videoHeight
  if (sourceWidth === 0 || sourceHeight === 0 || screenVideoElement.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    return { status: 'UNRECOGNIZED', rawText: '', matchedKeyword: '', timestamp: Date.now(), previewDataUrl: '' }
  }

  const stripHeight = Math.max(1, Math.round(sourceHeight * TOP_STRIP_HEIGHT_RATIO))
  const previewCanvas = document.createElement('canvas')
  previewCanvas.width = Math.min(1600, sourceWidth)
  previewCanvas.height = Math.max(1, Math.round(stripHeight * previewCanvas.width / sourceWidth))
  const previewContext = previewCanvas.getContext('2d', { willReadFrequently: true })
  if (!previewContext) throw new Error('Unable to create top-strip capture canvas')
  previewContext.drawImage(
    screenVideoElement,
    0, 0, sourceWidth, stripHeight,
    0, 0, previewCanvas.width, previewCanvas.height,
  )

  const ocrCanvas = document.createElement('canvas')
  ocrCanvas.width = previewCanvas.width
  ocrCanvas.height = previewCanvas.height
  const ocrContext = ocrCanvas.getContext('2d', { willReadFrequently: true })
  if (!ocrContext) throw new Error('Unable to create OCR preprocessing canvas')
  ocrContext.drawImage(previewCanvas, 0, 0)
  const image = ocrContext.getImageData(0, 0, ocrCanvas.width, ocrCanvas.height)
  let totalGray = 0
  for (let index = 0; index < image.data.length; index += 4) {
    const gray = image.data[index] * 0.299 + image.data[index + 1] * 0.587 + image.data[index + 2] * 0.114
    totalGray += gray
    image.data[index] = gray
  }
  const avgGray = totalGray / (image.data.length / 4)
  for (let index = 0; index < image.data.length; index += 4) {
    const gray = image.data[index]
    const value = avgGray < 128 ? 255 - gray : gray
    const enhanced = Math.max(0, Math.min(255, (value - 128) * 1.45 + 128))
    image.data[index] = enhanced
    image.data[index + 1] = enhanced
    image.data[index + 2] = enhanced
  }
  ocrContext.putImageData(image, 0, 0)

  const ocrWorker = await initOcrEngine()
  const { data } = await ocrWorker.recognize(ocrCanvas)
  return {
    ...auditOcrText(data.text, whitelistKeywords, Date.now(), options),
    previewDataUrl: previewCanvas.toDataURL('image/jpeg', 0.82),
  }
}
