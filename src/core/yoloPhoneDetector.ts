import * as ort from 'onnxruntime-web'
import type { DetectedPhoneBox } from '../types/focus'

function assetBaseUrl() {
  const envBase = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
  return envBase.endsWith('/') ? envBase : `${envBase}/`
}

export const YOLO_PHONE_MODEL_URL = `${assetBaseUrl()}models/yolo11n_640.onnx`
export const ORT_JSEP_WASM_URL = `${assetBaseUrl()}ort/ort-wasm-simd-threaded.jsep.wasm`
export const YOLO_INPUT_SIZE = 640
export const COCO_CELL_PHONE_CLASS_ID = 67
const YOLO_NMS_IOU_THRESHOLD = 0.45
const YOLO_MAX_DETECTIONS = 5
const LETTERBOX_FILL = '#727272'

interface DecodedCandidate {
  x1: number
  y1: number
  x2: number
  y2: number
  score: number
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function iou(a: DecodedCandidate, b: DecodedCandidate) {
  const interX1 = Math.max(a.x1, b.x1)
  const interY1 = Math.max(a.y1, b.y1)
  const interX2 = Math.min(a.x2, b.x2)
  const interY2 = Math.min(a.y2, b.y2)
  const interW = Math.max(0, interX2 - interX1)
  const interH = Math.max(0, interY2 - interY1)
  const interArea = interW * interH
  if (interArea <= 0) return 0
  const areaA = Math.max(0, a.x2 - a.x1) * Math.max(0, a.y2 - a.y1)
  const areaB = Math.max(0, b.x2 - b.x1) * Math.max(0, b.y2 - b.y1)
  const union = areaA + areaB - interArea
  return union > 0 ? interArea / union : 0
}

export function decodeYoloCellPhoneBoxes(
  outputData: Float32Array,
  dims: readonly number[],
  scoreThreshold: number,
  padX: number,
  padY: number,
  scaledW: number,
  scaledH: number,
): DetectedPhoneBox[] {
  if (dims.length !== 3 || scaledW <= 0 || scaledH <= 0) return []

  const [, dim1, dim2] = dims
  const candidates: DecodedCandidate[] = []

  // Ultralytics YOLO11 ONNX output shape is [1, 84, 8400] (channels-first).
  if (dim1 === 84 && dim2 > 0) {
    const numAnchors = dim2
    const classRowOffset = (4 + COCO_CELL_PHONE_CLASS_ID) * numAnchors
    for (let i = 0; i < numAnchors; i += 1) {
      const score = outputData[classRowOffset + i]
      if (score < scoreThreshold) continue

      const cx = outputData[i]
      const cy = outputData[numAnchors + i]
      const w = outputData[2 * numAnchors + i]
      const h = outputData[3 * numAnchors + i]

      const x1 = clamp((cx - w / 2 - padX) / scaledW, 0, 1)
      const y1 = clamp((cy - h / 2 - padY) / scaledH, 0, 1)
      const x2 = clamp((cx + w / 2 - padX) / scaledW, 0, 1)
      const y2 = clamp((cy + h / 2 - padY) / scaledH, 0, 1)
      if (x2 - x1 <= 0.005 || y2 - y1 <= 0.005) continue

      candidates.push({ x1, y1, x2, y2, score })
    }
  } else if (dim2 === 84 && dim1 > 0) {
    // Support transposed [1, 8400, 84] layout defensively.
    for (let i = 0; i < dim1; i += 1) {
      const base = i * 84
      const score = outputData[base + 4 + COCO_CELL_PHONE_CLASS_ID]
      if (score < scoreThreshold) continue

      const cx = outputData[base]
      const cy = outputData[base + 1]
      const w = outputData[base + 2]
      const h = outputData[base + 3]

      const x1 = clamp((cx - w / 2 - padX) / scaledW, 0, 1)
      const y1 = clamp((cy - h / 2 - padY) / scaledH, 0, 1)
      const x2 = clamp((cx + w / 2 - padX) / scaledW, 0, 1)
      const y2 = clamp((cy + h / 2 - padY) / scaledH, 0, 1)
      if (x2 - x1 <= 0.005 || y2 - y1 <= 0.005) continue

      candidates.push({ x1, y1, x2, y2, score })
    }
  }

  candidates.sort((a, b) => b.score - a.score)
  const selected: DecodedCandidate[] = []
  for (const candidate of candidates) {
    if (selected.length >= YOLO_MAX_DETECTIONS) break
    if (selected.some((kept) => iou(kept, candidate) > YOLO_NMS_IOU_THRESHOLD)) continue
    selected.push(candidate)
  }

  return selected.map((box) => ({
    originX: box.x1,
    originY: box.y1,
    width: box.x2 - box.x1,
    height: box.y2 - box.y1,
    score: box.score,
  }))
}

export class YoloPhoneDetector {
  private session: ort.InferenceSession | null = null
  private initPromise: Promise<ort.InferenceSession | null> | null = null
  private executionProvider: 'webgpu' | 'wasm' = 'wasm'
  private canvas: HTMLCanvasElement | null = null
  private ctx: CanvasRenderingContext2D | null = null
  private inputBuffer = new Float32Array(3 * YOLO_INPUT_SIZE * YOLO_INPUT_SIZE)
  private generation = 0
  private runningGeneration = 0
  private runningPromise: Promise<DetectedPhoneBox[]> | null = null

  get provider() {
    return this.executionProvider
  }

  async init(): Promise<ort.InferenceSession | null> {
    const gen = this.generation
    if (this.session) return this.session
    if (!this.initPromise) {
      const promise = this.createSession().then((session) => {
        if (this.initPromise === promise && this.generation === gen) {
          this.session = session
          return session
        }
        void session.release()
        return null
      }, (error) => {
        if (this.initPromise === promise) this.initPromise = null
        throw error
      })
      this.initPromise = promise
    }
    const session = await this.initPromise
    if (this.generation !== gen) return null
    return session
  }

  async detect(video: HTMLVideoElement, scoreThreshold: number): Promise<DetectedPhoneBox[]> {
    const gen = this.generation
    while (this.runningPromise) {
      if (this.runningGeneration === gen) return this.runningPromise
      await this.runningPromise.catch(() => undefined)
      if (this.generation !== gen) return []
    }

    const run = this.runDetection(video, scoreThreshold, gen)
    this.runningGeneration = gen
    this.runningPromise = run
    try {
      return await run
    } finally {
      if (this.runningPromise === run) this.runningPromise = null
    }
  }

  private async runDetection(
    video: HTMLVideoElement,
    scoreThreshold: number,
    gen: number,
  ): Promise<DetectedPhoneBox[]> {
    const frameWidth = video.videoWidth
    const frameHeight = video.videoHeight
    if (frameWidth <= 0 || frameHeight <= 0 || this.generation !== gen) return []

    const session = await this.init()
    if (!session || this.generation !== gen) return []

    const { padX, padY, scaledW, scaledH } = this.prepareInputBuffer(video, frameWidth, frameHeight)
    if (this.generation !== gen) return []

    const inputName = session.inputNames[0] ?? 'images'
    const outputName = session.outputNames[0] ?? 'output0'
    const inputTensor = new ort.Tensor('float32', this.inputBuffer, [1, 3, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE])
    let outputTensor: ort.Tensor | undefined

    try {
      const results = await session.run({ [inputName]: inputTensor })
      outputTensor = results[outputName] ?? Object.values(results)[0]
      if (!outputTensor || this.generation !== gen) return []

      const rawData = await outputTensor.getData()
      if (this.generation !== gen) return []

      const data = rawData instanceof Float32Array ? rawData : new Float32Array(rawData as ArrayLike<number>)
      return decodeYoloCellPhoneBoxes(data, outputTensor.dims, scoreThreshold, padX, padY, scaledW, scaledH)
    } finally {
      inputTensor.dispose()
      outputTensor?.dispose()
    }
  }

  async dispose() {
    this.generation += 1
    const disposeGen = this.generation
    const current = this.session
    const running = this.runningPromise
    this.session = null
    this.initPromise = null
    this.canvas = null
    this.ctx = null
    if (running) {
      await running.catch(() => undefined)
    }
    if (this.generation === disposeGen && this.runningPromise === running) {
      this.runningPromise = null
    }
    if (current) await current.release()
  }

  private async createSession(): Promise<ort.InferenceSession> {
    ort.env.wasm.wasmPaths = { wasm: ORT_JSEP_WASM_URL }
    ort.env.wasm.numThreads = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated
      ? Math.min(4, navigator.hardwareConcurrency || 4)
      : 1

    const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator
    if (hasWebGpu) {
      try {
        const session = await ort.InferenceSession.create(YOLO_PHONE_MODEL_URL, {
          executionProviders: ['webgpu', 'wasm'],
        })
        this.executionProvider = 'webgpu'
        return session
      } catch {
        // Fall through to pure WASM SIMD if WebGPU adapter/backend fails.
      }
    }

    const session = await ort.InferenceSession.create(YOLO_PHONE_MODEL_URL, {
      executionProviders: ['wasm'],
    })
    this.executionProvider = 'wasm'
    return session
  }

  private prepareInputBuffer(video: HTMLVideoElement, frameWidth: number, frameHeight: number) {
    if (!this.canvas || !this.ctx) {
      const canvas = document.createElement('canvas')
      canvas.width = YOLO_INPUT_SIZE
      canvas.height = YOLO_INPUT_SIZE
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) throw new Error('Unable to create YOLO preprocessing canvas')
      this.canvas = canvas
      this.ctx = ctx
    }

    const scale = Math.min(YOLO_INPUT_SIZE / frameWidth, YOLO_INPUT_SIZE / frameHeight)
    const scaledW = Math.round(frameWidth * scale)
    const scaledH = Math.round(frameHeight * scale)
    const padX = Math.floor((YOLO_INPUT_SIZE - scaledW) / 2)
    const padY = Math.floor((YOLO_INPUT_SIZE - scaledH) / 2)

    this.ctx.fillStyle = LETTERBOX_FILL
    this.ctx.fillRect(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE)
    this.ctx.drawImage(video, 0, 0, frameWidth, frameHeight, padX, padY, scaledW, scaledH)

    const rgba = this.ctx.getImageData(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE).data
    const pixelCount = YOLO_INPUT_SIZE * YOLO_INPUT_SIZE
    const gOffset = pixelCount
    const bOffset = pixelCount * 2
    const norm = 1 / 255

    for (let i = 0; i < pixelCount; i += 1) {
      const base = i * 4
      this.inputBuffer[i] = rgba[base] * norm
      this.inputBuffer[gOffset + i] = rgba[base + 1] * norm
      this.inputBuffer[bOffset + i] = rgba[base + 2] * norm
    }

    return { padX, padY, scaledW, scaledH }
  }
}
