import {
  FaceLandmarker,
  FilesetResolver,
  HandLandmarker,
  PoseLandmarker,
  type FaceLandmarkerResult,
  type HandLandmarkerResult,
  type Matrix,
  type NormalizedLandmark,
  type PoseLandmarkerResult,
} from '@mediapipe/tasks-vision'
import type { FocusStateMachine } from './focusStateMachine'
import { YoloPhoneDetector } from './yoloPhoneDetector'
import { getTranslations, type AppLang } from '../i18n/translations'
import type { DetectedPhoneBox, DistractionSample, SensitivityLevel, ViolationReason } from '../types/focus'

function assetBaseUrl() {
  const envBase = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/'
  return envBase.endsWith('/') ? envBase : `${envBase}/`
}

export const VISION_WASM_CDN = `${assetBaseUrl()}wasm`
export const FACE_LANDMARKER_MODEL_URL = `${assetBaseUrl()}models/face_landmarker.task`
export const POSE_LANDMARKER_MODEL_URL = `${assetBaseUrl()}models/pose_landmarker_lite.task`
export const HAND_LANDMARKER_MODEL_URL = `${assetBaseUrl()}models/hand_landmarker.task`

export const AUTO_CALIBRATION_DURATION_MS = 500
export const YELLOW_ZONE_BUFFER_MS = 2500
export const RED_ZONE_BUFFER_MS = 1500
export const GAZE_DISTRACTION_BUFFER_MS = 3000
export const PAPER_PHONE_BUFFER_MS = 1500
export const PAPER_LEFT_SEAT_BUFFER_MS = 5000
export const DEFAULT_PHONE_SCORE_THRESHOLD = 0.35
export const PHONE_WINDOW_SIZE = 8
export const PHONE_WINDOW_MIN_HITS = 5
export const EYE_EXERCISE_DURATION_MS = 60_000

export const SENSITIVITY_MULTIPLIERS: Record<SensitivityLevel, number> = {
  LOOSE: 1.25,
  STANDARD: 1.0,
  STRICT: 0.8,
}

// 标准档相对偏转角阈值（统一使用角度制 Degrees）
export const STANDARD_PITCH_SAFE_MIN_DEG = -14
export const STANDARD_PITCH_SAFE_MAX_DEG = 12
export const STANDARD_PITCH_WARN_MIN_DEG = -24
export const STANDARD_PITCH_WARN_MAX_DEG = 22
export const STANDARD_YAW_SAFE_DEG = 20
export const STANDARD_YAW_WARN_DEG = 32
export const STANDARD_PEEK_PITCH_MAX_DEG = -8
export const PEEK_IRIS_Y_THRESHOLD = 0.63

const EYE_EXERCISE_YAW_LIMIT_DEG = 28
const EYE_EXERCISE_PITCH_UP_LIMIT_DEG = 25
const EYE_EXERCISE_PITCH_DOWN_LIMIT_DEG = -18

const BLINK_THRESHOLD = 0.55
const IRIS_X_MIN = 0.35
const IRIS_X_MAX = 0.65
const IRIS_Y_MIN = 0.3
const IRIS_Y_MAX = 0.7
const STANDING_ANGLE_DEGREES = 145
const SQUATTING_ANGLE_DEGREES = 118
const MIN_LANDMARK_VISIBILITY = 0.45
const SQUAT_EMA_ALPHA = 0.45
const MIN_SQUAT_CYCLE_MS = 250
const ACUPRESSURE_DISTANCE_LIMIT = 0.12
const MAX_VALID_EYE_EXERCISE_GAP_MS = 500

const LEFT_LEG_INDICES = [23, 25, 27] as const
const RIGHT_LEG_INDICES = [24, 26, 28] as const
const UPPER_BODY_INDICES = [0, 7, 8, 11, 12] as const
const EYE_ACUPRESSURE_INDICES = [33, 263, 133, 362] as const
const FINGERTIP_INDICES = [8, 12] as const

export type VisionMode = 'IDLE' | 'GAZE' | 'PAPER' | 'SQUAT' | 'EYE_EXERCISE'
export type VisionDelegate = 'CPU' | 'GPU'
export type SquatPhase = 'STANDING' | 'SQUATTING'
export type SquatDetectionSource = 'POSE' | 'UPPER_BODY' | 'FACE_FALLBACK'
export type GazeRuntimeStatus = 'FOCUSED' | 'BUFFERING' | 'COOLDOWN' | 'PAUSED'
export type PostureZone = 'SAFE' | 'YELLOW' | 'RED' | 'NONE'
export type PostureZoneDetail =
  | 'SAFE'
  | 'CALIBRATING'
  | 'NO_FACE'
  | 'PITCH_DOWN_WARN'
  | 'PITCH_DOWN_VIOLATION'
  | 'PITCH_UP_WARN'
  | 'PITCH_UP_VIOLATION'
  | 'YAW_WARN'
  | 'YAW_VIOLATION'
  | 'PEEK_DOWN_WARN'
  | 'GAZE_AWAY'

export interface VisionEngineOptions {
  delegate?: VisionDelegate
  squatTarget?: number
  sensitivity?: SensitivityLevel
  gazePhoneBanEnabled?: boolean
  phoneDetectionThreshold?: number
  paperPhoneBufferMs?: number
  paperLeftSeatBufferMs?: number
}

export interface HeadPose {
  // 头部姿态角统一使用角度制（Degrees）；负 pitch 表示低头。
  yaw: number | null
  pitch: number | null
  roll: number | null
  source: 'MATRIX' | 'LANDMARKS' | 'NONE'
}

export interface PostureBaseline {
  pitch: number
  yaw: number
  sampleCount: number
  calibratedAt: number
}

export interface RelativeHeadPose {
  deltaPitch: number | null
  deltaYaw: number | null
}

export interface PostureThresholds {
  pitchSafeMin: number
  pitchSafeMax: number
  pitchWarnMin: number
  pitchWarnMax: number
  yawSafe: number
  yawWarn: number
  peekPitchMax: number
}

export interface AnalyzeFaceOptions {
  baseline?: PostureBaseline | null
  calibrating?: boolean
  sensitivity?: SensitivityLevel
}

export interface IrisRatios {
  available: boolean
  leftX: number | null
  rightX: number | null
  leftY: number | null
  rightY: number | null
  averageX: number | null
  averageY: number | null
}

export interface GazeAnalysis {
  frameReady: boolean
  faceDetected: boolean
  landmarks: NormalizedLandmark[]
  headPose: HeadPose
  relativePose: RelativeHeadPose
  baseline: PostureBaseline | null
  calibrating: boolean
  sensitivity: SensitivityLevel
  eyeBlinkLeft: number
  eyeBlinkRight: number
  isBlinking: boolean
  irisRatios: IrisRatios
  isGazeAway: boolean
  isPeekingDown: boolean
  zone: PostureZone
  zoneDetail: PostureZoneDetail
  reason: ViolationReason | null
  distractionSample: DistractionSample | null
  isPhoneDetected?: boolean
  phoneBoxes?: DetectedPhoneBox[]
  phoneMaxConfidence?: number
  frameWidth?: number
  frameHeight?: number
}

export interface GazeFrameAnalysis extends GazeAnalysis {
  distractionBufferMs: number
  distractionBufferProgress: number
  runtimeStatus: GazeRuntimeStatus
}

export interface PaperModeAnalysis {
  frameReady: boolean
  isPhoneDetected: boolean
  phoneBoxes: DetectedPhoneBox[]
  maxConfidence: number
  isUserPresent: boolean
  faceDetected: boolean
  upperBodyDetected: boolean
  landmarks: NormalizedLandmark[]
  poseLandmarks: NormalizedLandmark[]
  frameWidth: number
  frameHeight: number
  phoneThreshold: number
  phoneWindowHits: number
  phoneWindowSize: number
  detectorProvider: 'webgpu' | 'wasm'
  reason: ViolationReason | null
  distractionSample: DistractionSample | null
}

export interface PaperModeFrameAnalysis extends PaperModeAnalysis {
  distractionBufferMs: number
  distractionBufferProgress: number
  runtimeStatus: GazeRuntimeStatus
}

export interface VectorPoint {
  x: number
  y: number
  z?: number
  visibility?: number
}

export interface SquatCountSnapshot {
  count: number
  target: number
  phase: SquatPhase
  reachedBottom: boolean
  countedThisFrame: boolean
  completed: boolean
}

export interface SquatAnalysis extends SquatCountSnapshot {
  frameReady: boolean
  frameWidth: number
  frameHeight: number
  detectionSource: SquatDetectionSource
  poseDetected: boolean
  lowerBodyVisible: boolean
  selectedSide: 'LEFT' | 'RIGHT' | null
  kneeAngle: number | null
  standingFaceY: number | null
  currentFaceY: number | null
  targetDropY: number | null
  dropProgress: number
  landmarks: NormalizedLandmark[]
  feedback: string
}

export interface EyeExerciseEvaluation {
  frameReady: boolean
  faceDetected: boolean
  handDetected: boolean
  eyesClosed: boolean
  eyesFullyClosed: boolean
  headUpright: boolean
  acupressureGesture: boolean
  minimumTouchDistance: number | null
  qualification: 'ACUPRESSURE' | 'CLOSED_REST' | null
  valid: boolean
  feedback: string
  landmarks: NormalizedLandmark[]
  handLandmarks: NormalizedLandmark[][]
}

export interface EyeExerciseAnalysis extends EyeExerciseEvaluation {
  elapsedMs: number
  remainingMs: number
  remainingSeconds: number
  completed: boolean
}

const EMPTY_IRIS_RATIOS: IrisRatios = {
  available: false,
  leftX: null,
  rightX: null,
  leftY: null,
  rightY: null,
  averageX: null,
  averageY: null,
}

function degrees(radians: number) {
  return radians * 180 / Math.PI
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function isFinitePoint(point: VectorPoint | undefined): point is VectorPoint {
  return Boolean(point && Number.isFinite(point.x) && Number.isFinite(point.y))
}

function emptyHeadPose(): HeadPose {
  return { yaw: null, pitch: null, roll: null, source: 'NONE' }
}

function blendshapeScore(result: FaceLandmarkerResult, name: string) {
  const categories = result.faceBlendshapes[0]?.categories ?? []
  return categories.find((category) => category.categoryName === name)?.score ?? 0
}

export function estimateHeadPose(landmarks: NormalizedLandmark[], matrix?: Matrix): HeadPose {
  if (matrix && matrix.data.length >= 16 && matrix.data.every(Number.isFinite)) {
    const data = matrix.data
    const horizontalScale = Math.hypot(data[9], data[10])
    return {
      yaw: toDegrees(Math.atan2(-data[8], horizontalScale)),
      pitch: toDegrees(Math.atan2(-data[9], data[10])),
      roll: toDegrees(Math.atan2(data[4], data[0])),
      source: 'MATRIX',
    }
  }

  const nose = landmarks[1]
  const leftEar = landmarks[234]
  const rightEar = landmarks[454]
  const forehead = landmarks[10]
  const chin = landmarks[152]
  if (![nose, leftEar, rightEar, forehead, chin].every(isFinitePoint)) return emptyHeadPose()

  const earWidth = Math.abs(rightEar.x - leftEar.x)
  const faceHeight = Math.abs(chin.y - forehead.y)
  if (earWidth < 0.0001 || faceHeight < 0.0001) return emptyHeadPose()

  const earMidpointX = (leftEar.x + rightEar.x) / 2
  const faceMidpointY = (forehead.y + chin.y) / 2
  const neutralNoseOffset = faceHeight * 0.08

  const verticalNoseOffset = nose.y - faceMidpointY - neutralNoseOffset

  return {
    yaw: toDegrees(Math.atan2(2 * (nose.x - earMidpointX), earWidth)),
    pitch: toDegrees(Math.atan2(-verticalNoseOffset, faceHeight * 0.5)),
    roll: toDegrees(Math.atan2(rightEar.y - leftEar.y, rightEar.x - leftEar.x)),
    source: 'LANDMARKS',
  }
}

function normalizedRatio(value: number, firstBoundary: number, secondBoundary: number) {
  const span = Math.abs(secondBoundary - firstBoundary)
  if (span < 0.00001) return null
  return (value - Math.min(firstBoundary, secondBoundary)) / span
}

function eyeRatios(
  landmarks: NormalizedLandmark[],
  irisIndex: number,
  horizontalIndices: readonly [number, number],
  verticalIndices: readonly [number, number],
) {
  const iris = landmarks[irisIndex]
  const firstHorizontal = landmarks[horizontalIndices[0]]
  const secondHorizontal = landmarks[horizontalIndices[1]]
  const firstVertical = landmarks[verticalIndices[0]]
  const secondVertical = landmarks[verticalIndices[1]]
  if (![iris, firstHorizontal, secondHorizontal, firstVertical, secondVertical].every(isFinitePoint)) {
    return { x: null, y: null }
  }

  return {
    x: normalizedRatio(iris.x, firstHorizontal.x, secondHorizontal.x),
    y: normalizedRatio(iris.y, firstVertical.y, secondVertical.y),
  }
}

export function calculateIrisRatios(landmarks: NormalizedLandmark[]): IrisRatios {
  const left = eyeRatios(landmarks, 468, [33, 133], [159, 145])
  const right = eyeRatios(landmarks, 473, [362, 263], [386, 374])
  const averageX = left.x !== null && right.x !== null ? (left.x + right.x) / 2 : null
  const averageY = left.y !== null && right.y !== null ? (left.y + right.y) / 2 : null
  const available = averageX !== null && averageY !== null

  return {
    available,
    leftX: left.x,
    rightX: right.x,
    leftY: left.y,
    rightY: right.y,
    averageX,
    averageY,
  }
}

export function toDegrees(radians: number) {
  return radians * 180 / Math.PI
}

export function formatSignedDegrees(value: number | null | undefined, fractionDigits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '--'
  const sign = value >= 0 ? '+' : ''
  return `${sign}${value.toFixed(fractionDigits)}°`
}

export function getPostureThresholds(sensitivity: SensitivityLevel = 'STANDARD'): PostureThresholds {
  const scale = SENSITIVITY_MULTIPLIERS[sensitivity]
  const round = (value: number) => Math.round(value * 100) / 100
  return {
    pitchSafeMin: round(STANDARD_PITCH_SAFE_MIN_DEG * scale),
    pitchSafeMax: round(STANDARD_PITCH_SAFE_MAX_DEG * scale),
    pitchWarnMin: round(STANDARD_PITCH_WARN_MIN_DEG * scale),
    pitchWarnMax: round(STANDARD_PITCH_WARN_MAX_DEG * scale),
    yawSafe: round(STANDARD_YAW_SAFE_DEG * scale),
    yawWarn: round(STANDARD_YAW_WARN_DEG * scale),
    peekPitchMax: round(STANDARD_PEEK_PITCH_MAX_DEG * scale),
  }
}

export function analyzeFaceResult(
  result: FaceLandmarkerResult,
  options: AnalyzeFaceOptions = {},
): GazeAnalysis {
  const sensitivity: SensitivityLevel = options.sensitivity ?? 'STANDARD'
  const baseline = options.baseline ?? null
  const calibrating = Boolean(options.calibrating)
  const landmarks = result.faceLandmarks[0] ?? []

  if (landmarks.length === 0) {
    return {
      frameReady: true,
      faceDetected: false,
      landmarks: [],
      headPose: emptyHeadPose(),
      relativePose: { deltaPitch: null, deltaYaw: null },
      baseline,
      calibrating,
      sensitivity,
      eyeBlinkLeft: 0,
      eyeBlinkRight: 0,
      isBlinking: false,
      irisRatios: { ...EMPTY_IRIS_RATIOS },
      isGazeAway: false,
      isPeekingDown: false,
      zone: calibrating ? 'SAFE' : 'NONE',
      zoneDetail: calibrating ? 'CALIBRATING' : 'NO_FACE',
      reason: calibrating ? null : 'LEFT_SEAT',
      distractionSample: calibrating
        ? { distracted: false, clearBuffer: true }
        : { distracted: true, reason: 'LEFT_SEAT' },
    }
  }

  const headPose = estimateHeadPose(landmarks, result.facialTransformationMatrixes[0])
  const deltaPitch = headPose.pitch !== null
    ? (baseline ? headPose.pitch - baseline.pitch : headPose.pitch)
    : null
  const deltaYaw = headPose.yaw !== null
    ? (baseline ? headPose.yaw - baseline.yaw : headPose.yaw)
    : null
  const relativePose: RelativeHeadPose = { deltaPitch, deltaYaw }

  const eyeBlinkLeft = blendshapeScore(result, 'eyeBlinkLeft')
  const eyeBlinkRight = blendshapeScore(result, 'eyeBlinkRight')
  const isBlinking = eyeBlinkLeft > BLINK_THRESHOLD || eyeBlinkRight > BLINK_THRESHOLD
  const irisRatios = calculateIrisRatios(landmarks)

  if (calibrating) {
    return {
      frameReady: true,
      faceDetected: true,
      landmarks,
      headPose,
      relativePose,
      baseline,
      calibrating: true,
      sensitivity,
      eyeBlinkLeft,
      eyeBlinkRight,
      isBlinking,
      irisRatios,
      isGazeAway: false,
      isPeekingDown: false,
      zone: 'SAFE',
      zoneDetail: 'CALIBRATING',
      reason: null,
      distractionSample: { distracted: false, clearBuffer: true },
    }
  }

  const thresholds = getPostureThresholds(sensitivity)
  const isPeekingDown = Boolean(
    !isBlinking &&
    irisRatios.available &&
    irisRatios.averageY !== null &&
    deltaPitch !== null &&
    deltaPitch <= thresholds.peekPitchMax &&
    deltaPitch >= thresholds.pitchSafeMin &&
    irisRatios.averageY > PEEK_IRIS_Y_THRESHOLD,
  )
  const isGazeAway = Boolean(
    !isBlinking &&
    irisRatios.available &&
    irisRatios.averageX !== null &&
    irisRatios.averageY !== null &&
    (irisRatios.averageX < IRIS_X_MIN ||
      irisRatios.averageX > IRIS_X_MAX ||
      irisRatios.averageY < IRIS_Y_MIN ||
      irisRatios.averageY > IRIS_Y_MAX),
  )

  let zone: PostureZone = 'SAFE'
  let zoneDetail: PostureZoneDetail = 'SAFE'
  let reason: ViolationReason | null = null
  let bufferLimitMs: number | undefined

  if (deltaPitch !== null && deltaPitch < thresholds.pitchWarnMin) {
    zone = 'RED'
    zoneDetail = 'PITCH_DOWN_VIOLATION'
    reason = 'HEAD_PITCH'
    bufferLimitMs = RED_ZONE_BUFFER_MS
  } else if (deltaPitch !== null && deltaPitch > thresholds.pitchWarnMax) {
    zone = 'RED'
    zoneDetail = 'PITCH_UP_VIOLATION'
    reason = 'HEAD_PITCH'
    bufferLimitMs = RED_ZONE_BUFFER_MS
  } else if (deltaYaw !== null && Math.abs(deltaYaw) > thresholds.yawWarn) {
    zone = 'RED'
    zoneDetail = 'YAW_VIOLATION'
    reason = 'HEAD_TURN'
    bufferLimitMs = RED_ZONE_BUFFER_MS
  } else if (deltaPitch !== null && deltaPitch < thresholds.pitchSafeMin) {
    zone = 'YELLOW'
    zoneDetail = 'PITCH_DOWN_WARN'
    reason = 'HEAD_PITCH'
    bufferLimitMs = YELLOW_ZONE_BUFFER_MS
  } else if (deltaPitch !== null && deltaPitch > thresholds.pitchSafeMax) {
    zone = 'YELLOW'
    zoneDetail = 'PITCH_UP_WARN'
    reason = 'HEAD_PITCH'
    bufferLimitMs = YELLOW_ZONE_BUFFER_MS
  } else if (deltaYaw !== null && Math.abs(deltaYaw) > thresholds.yawSafe) {
    zone = 'YELLOW'
    zoneDetail = 'YAW_WARN'
    reason = 'HEAD_TURN'
    bufferLimitMs = YELLOW_ZONE_BUFFER_MS
  } else if (isPeekingDown) {
    zone = 'YELLOW'
    zoneDetail = 'PEEK_DOWN_WARN'
    reason = 'GAZE_OFF_SCREEN'
    bufferLimitMs = YELLOW_ZONE_BUFFER_MS
  } else if (isGazeAway) {
    zone = 'YELLOW'
    zoneDetail = 'GAZE_AWAY'
    reason = 'GAZE_OFF_SCREEN'
    bufferLimitMs = YELLOW_ZONE_BUFFER_MS
  }

  return {
    frameReady: true,
    faceDetected: true,
    landmarks,
    headPose,
    relativePose,
    baseline,
    calibrating: false,
    sensitivity,
    eyeBlinkLeft,
    eyeBlinkRight,
    isBlinking,
    irisRatios,
    isGazeAway,
    isPeekingDown,
    zone,
    zoneDetail,
    reason,
    distractionSample: reason
      ? { distracted: true, reason, bufferLimitMs }
      : { distracted: false, clearBuffer: true },
  }
}

export function calculateKneeAngle(hip: VectorPoint, knee: VectorPoint, ankle: VectorPoint) {
  const hipVector = {
    x: hip.x - knee.x,
    y: hip.y - knee.y,
    z: (hip.z ?? 0) - (knee.z ?? 0),
  }
  const ankleVector = {
    x: ankle.x - knee.x,
    y: ankle.y - knee.y,
    z: (ankle.z ?? 0) - (knee.z ?? 0),
  }
  const hipLength = Math.hypot(hipVector.x, hipVector.y, hipVector.z)
  const ankleLength = Math.hypot(ankleVector.x, ankleVector.y, ankleVector.z)
  if (hipLength < 0.00001 || ankleLength < 0.00001) return null

  const dotProduct =
    hipVector.x * ankleVector.x + hipVector.y * ankleVector.y + hipVector.z * ankleVector.z
  const cosine = clamp(dotProduct / (hipLength * ankleLength), -1, 1)
  return degrees(Math.acos(cosine))
}

function normalizeSquatTarget(target: number) {
  return Number.isFinite(target) ? clamp(Math.round(target), 5, 20) : 10
}

export class SquatCounter {
  private count = 0
  private target: number
  private phase: SquatPhase = 'STANDING'
  private reachedBottom = false
  private smoothedAngle: number | null = null
  private bottomAt = 0
  private lastCountedAt = -Infinity

  constructor(target = 10) {
    this.target = normalizeSquatTarget(target)
  }

  setTarget(target: number) {
    this.target = normalizeSquatTarget(target)
  }

  reset(target = this.target) {
    this.target = normalizeSquatTarget(target)
    this.count = 0
    this.phase = 'STANDING'
    this.reachedBottom = false
    this.smoothedAngle = null
    this.bottomAt = 0
    this.lastCountedAt = -Infinity
  }

  syncCount(count: number) {
    if (this.count === count) return
    this.count = count
    this.phase = 'STANDING'
    this.reachedBottom = false
    this.smoothedAngle = null
  }

  update(kneeAngle: number, timestamp = Date.now()): SquatCountSnapshot {
    let countedThisFrame = false
    const angle = this.smoothedAngle === null ? kneeAngle : this.smoothedAngle + SQUAT_EMA_ALPHA * (kneeAngle - this.smoothedAngle)
    this.smoothedAngle = angle

    if (angle > STANDING_ANGLE_DEGREES) {
      if (this.phase === 'SQUATTING' && this.reachedBottom && this.count < this.target &&
        timestamp - Math.max(this.bottomAt, this.lastCountedAt) >= MIN_SQUAT_CYCLE_MS) {
        this.count += 1
        this.lastCountedAt = timestamp
        countedThisFrame = true
      }
      this.phase = 'STANDING'
      this.reachedBottom = false
    } else if (angle < SQUATTING_ANGLE_DEGREES && this.phase === 'STANDING' && this.count < this.target) {
      this.phase = 'SQUATTING'
      this.reachedBottom = true
      this.bottomAt = timestamp
    }

    return this.getSnapshot(countedThisFrame)
  }

  getSnapshot(countedThisFrame = false): SquatCountSnapshot {
    return {
      count: this.count,
      target: this.target,
      phase: this.phase,
      reachedBottom: this.reachedBottom,
      countedThisFrame,
      completed: this.count >= this.target,
    }
  }
}

export interface FaceSquatMetrics {
  faceCenterY: number
  faceHeight: number
}

export interface FaceSquatSnapshot extends SquatCountSnapshot {
  standingFaceY: number | null
  currentFaceY: number | null
  targetDropY: number | null
  dropProgress: number
}

export class UpperBodySquatCounter {
  private count = 0
  private target: number
  private phase: SquatPhase = 'STANDING'
  private reachedBottom = false
  private standingY: number | null = null
  private lastY: number | null = null
  private targetDropY: number | null = null
  private lastDropProgress = 0
  private lastCountedAt = -Infinity

  constructor(target = 10) {
    this.target = normalizeSquatTarget(target)
  }

  setTarget(target: number) {
    this.target = normalizeSquatTarget(target)
  }

  reset(target = this.target) {
    this.setTarget(target)
    this.count = 0
    this.lastCountedAt = -Infinity
    this.recalibrate()
  }

  syncCount(count: number) {
    if (this.count === count) return
    this.count = count
    this.phase = 'STANDING'
    this.reachedBottom = false
    this.lastY = null
    this.lastDropProgress = 0
  }

  recalibrate() {
    this.phase = 'STANDING'
    this.reachedBottom = false
    this.standingY = null
    this.lastY = null
    this.targetDropY = null
    this.lastDropProgress = 0
  }

  update(shoulderY: number, shoulderWidth: number, timestamp = Date.now()): FaceSquatSnapshot {
    const smoothedY = this.lastY === null ? shoulderY : this.lastY + SQUAT_EMA_ALPHA * (shoulderY - this.lastY)
    if (this.standingY === null || smoothedY < this.standingY) {
      this.standingY = smoothedY
    } else if (this.phase === 'STANDING' && smoothedY - this.standingY < 0.035) {
      this.standingY = 0.94 * this.standingY + 0.06 * smoothedY
    }

    const desiredDrop = clamp(shoulderWidth * 0.68, 0.14, 0.28)
    const effectiveDrop = Math.max(0.10, Math.min(desiredDrop, 0.84 - this.standingY))
    const drop = smoothedY - this.standingY
    let countedThisFrame = false
    if (this.count < this.target) {
      if (this.phase === 'STANDING' && drop >= effectiveDrop) {
        this.phase = 'SQUATTING'
        this.reachedBottom = true
      } else if (this.phase === 'SQUATTING' && drop <= effectiveDrop * 0.35 &&
        timestamp - this.lastCountedAt >= MIN_SQUAT_CYCLE_MS) {
        this.count += 1
        this.lastCountedAt = timestamp
        countedThisFrame = true
        this.phase = 'STANDING'
        this.reachedBottom = false
      }
    }
    this.lastY = smoothedY
    this.targetDropY = this.standingY + effectiveDrop
    this.lastDropProgress = clamp(drop / effectiveDrop, 0, 1)
    return this.getSnapshot(countedThisFrame)
  }

  handleTransientOutOfFrame(): SquatPhase {
    if (this.phase === 'STANDING' && this.count < this.target && this.lastDropProgress >= 0.72 &&
      this.lastY !== null && this.lastY >= 0.68) {
      this.phase = 'SQUATTING'
      this.reachedBottom = true
    }
    return this.phase
  }

  getSnapshot(countedThisFrame = false): FaceSquatSnapshot {
    return {
      count: this.count,
      target: this.target,
      phase: this.phase,
      reachedBottom: this.reachedBottom,
      countedThisFrame,
      completed: this.count >= this.target,
      standingFaceY: this.standingY,
      currentFaceY: this.lastY,
      targetDropY: this.targetDropY,
      dropProgress: this.lastDropProgress,
    }
  }
}

export function extractFaceSquatMetrics(landmarks: NormalizedLandmark[]): FaceSquatMetrics | null {
  const forehead = landmarks[10]
  const chin = landmarks[152]
  if (!isFinitePoint(forehead) || !isFinitePoint(chin)) return null
  const faceHeight = Math.abs(chin.y - forehead.y)
  if (faceHeight < 0.04) return null
  return {
    faceCenterY: (forehead.y + chin.y) / 2,
    faceHeight,
  }
}

export class FaceSquatCounter {
  private count = 0
  private target: number
  private phase: SquatPhase = 'STANDING'
  private reachedBottom = false
  private standingFaceY: number | null = null
  private lastFaceY: number | null = null
  private lastTargetDropY: number | null = null
  private lastDropProgress = 0

  constructor(target = 10) {
    this.target = normalizeSquatTarget(target)
  }

  setTarget(target: number) {
    this.target = normalizeSquatTarget(target)
  }

  reset(target = this.target) {
    this.target = normalizeSquatTarget(target)
    this.count = 0
    this.recalibrate()
  }

  syncCount(count: number) {
    if (this.count === count) return
    this.count = count
    this.phase = 'STANDING'
    this.reachedBottom = false
  }

  recalibrate() {
    this.phase = 'STANDING'
    this.reachedBottom = false
    this.standingFaceY = null
    this.lastFaceY = null
    this.lastTargetDropY = null
    this.lastDropProgress = 0
  }

  update(faceCenterY: number, faceHeight: number): FaceSquatSnapshot {
    let countedThisFrame = false

    if (this.standingFaceY === null) {
      this.standingFaceY = faceCenterY
    } else if (this.phase === 'STANDING') {
      if (faceCenterY < this.standingFaceY) {
        this.standingFaceY = faceCenterY
      } else if (faceCenterY - this.standingFaceY < 0.04) {
        this.standingFaceY = this.standingFaceY * 0.92 + faceCenterY * 0.08
      }
    }

    const desiredDrop = clamp(Math.max(0.16, faceHeight * 1.0), 0.16, 0.32)
    const effectiveDrop = Math.max(0.12, Math.min(desiredDrop, 0.84 - this.standingFaceY))
    const targetDropY = this.standingFaceY + effectiveDrop
    const drop = faceCenterY - this.standingFaceY
    const dropProgress = clamp(drop / effectiveDrop, 0, 1)

    if (this.phase === 'STANDING' && drop >= effectiveDrop && this.count < this.target) {
      this.phase = 'SQUATTING'
      this.reachedBottom = true
    } else if (
      this.phase === 'SQUATTING' &&
      this.reachedBottom &&
      drop <= effectiveDrop * 0.35 &&
      this.count < this.target
    ) {
      this.count += 1
      countedThisFrame = true
      this.phase = 'STANDING'
      this.reachedBottom = false
    }

    this.lastFaceY = faceCenterY
    this.lastTargetDropY = targetDropY
    this.lastDropProgress = dropProgress
    return this.getSnapshot(countedThisFrame)
  }

  getSnapshot(countedThisFrame = false): FaceSquatSnapshot {
    return {
      count: this.count,
      target: this.target,
      phase: this.phase,
      reachedBottom: this.reachedBottom,
      countedThisFrame,
      completed: this.count >= this.target,
      standingFaceY: this.standingFaceY,
      currentFaceY: this.lastFaceY,
      targetDropY: this.lastTargetDropY,
      dropProgress: this.lastDropProgress,
    }
  }
}

function landmarkConfidence(landmarks: NormalizedLandmark[], indices: readonly [number, number, number]) {
  const points = indices.map((index) => landmarks[index])
  if (!points.every((point) => isFinitePoint(point) && (point.visibility ?? 1) >= MIN_LANDMARK_VISIBILITY &&
    point.x >= 0.02 && point.x <= 0.98 && point.y >= 0.02 && point.y <= 0.98)) return 0
  return points.reduce((total, point) => total + (point.visibility ?? 1), 0) / points.length
}

function selectLowerBody(result: PoseLandmarkerResult) {
  const normalized = result.landmarks[0] ?? []
  if (normalized.length === 0) return null

  const leftConfidence = landmarkConfidence(normalized, LEFT_LEG_INDICES)
  const rightConfidence = landmarkConfidence(normalized, RIGHT_LEG_INDICES)
  const useLeft = leftConfidence >= rightConfidence
  const confidence = useLeft ? leftConfidence : rightConfidence
  const indices = useLeft ? LEFT_LEG_INDICES : RIGHT_LEG_INDICES
  if (confidence < MIN_LANDMARK_VISIBILITY) return null
  const [hip, knee, ankle] = indices.map((index) => ({ x: normalized[index].x, y: normalized[index].y, z: 0 }))
  const kneeAngle = calculateKneeAngle(hip, knee, ankle)
  if (kneeAngle === null) return null

  return { kneeAngle, side: useLeft ? 'LEFT' as const : 'RIGHT' as const }
}

export function isVisibleSquatShoulder(point: NormalizedLandmark | undefined): point is NormalizedLandmark {
  return isFinitePoint(point) && (point.visibility ?? 0) >= 0.35 &&
    point.x >= -0.05 && point.x <= 1.05 && point.y >= 0.02 && point.y <= 0.96
}

function minimumAcupressureDistance(face: NormalizedLandmark[], hands: NormalizedLandmark[][]) {
  let minimum: number | null = null
  const eyePoints = EYE_ACUPRESSURE_INDICES.map((index) => face[index]).filter(isFinitePoint)
  if (eyePoints.length === 0) return null

  for (const hand of hands) {
    for (const fingertipIndex of FINGERTIP_INDICES) {
      const fingertip = hand[fingertipIndex]
      if (!isFinitePoint(fingertip)) continue
      for (const eyePoint of eyePoints) {
        const distance = Math.hypot(fingertip.x - eyePoint.x, fingertip.y - eyePoint.y)
        minimum = minimum === null ? distance : Math.min(minimum, distance)
      }
    }
  }
  return minimum
}

export function evaluateEyeExercise(
  faceResult: FaceLandmarkerResult,
  handResult: HandLandmarkerResult,
  lang: AppLang = 'en',
): EyeExerciseEvaluation {
  const v = getTranslations(lang).vision
  const gaze = analyzeFaceResult(faceResult)
  const face = gaze.landmarks
  const hands = handResult.landmarks
  const eyesClosed = gaze.eyeBlinkLeft > 0.5 && gaze.eyeBlinkRight > 0.5
  const eyesFullyClosed = gaze.eyeBlinkLeft > 0.55 && gaze.eyeBlinkRight > 0.55
  const headUpright = Boolean(
    gaze.faceDetected &&
    gaze.headPose.yaw !== null &&
    gaze.headPose.pitch !== null &&
    Math.abs(gaze.headPose.yaw) <= EYE_EXERCISE_YAW_LIMIT_DEG &&
    gaze.headPose.pitch <= EYE_EXERCISE_PITCH_UP_LIMIT_DEG &&
    gaze.headPose.pitch >= EYE_EXERCISE_PITCH_DOWN_LIMIT_DEG,
  )
  const minimumTouchDistance = gaze.faceDetected ? minimumAcupressureDistance(face, hands) : null
  const acupressureGesture = minimumTouchDistance !== null && minimumTouchDistance < ACUPRESSURE_DISTANCE_LIMIT
  const qualification = eyesClosed && acupressureGesture
    ? 'ACUPRESSURE'
    : eyesFullyClosed && headUpright
      ? 'CLOSED_REST'
      : null

  let feedback: string = v.centerFace
  if (gaze.faceDetected) {
    if (qualification === 'ACUPRESSURE') feedback = v.acupressureOk
    else if (qualification === 'CLOSED_REST') feedback = v.closedRestOk
    else if (!eyesClosed) feedback = v.closeEyes
    else if (eyesFullyClosed && !headUpright) feedback = v.liftHead
    else feedback = v.eyePrompt
  }

  return {
    frameReady: true,
    faceDetected: gaze.faceDetected,
    handDetected: hands.some((hand) => hand.length > 0),
    eyesClosed,
    eyesFullyClosed,
    headUpright,
    acupressureGesture,
    minimumTouchDistance,
    qualification,
    valid: qualification !== null,
    feedback,
    landmarks: face,
    handLandmarks: hands,
  }
}

function videoReady(video: HTMLVideoElement) {
  return video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0 && video.videoHeight > 0
}

function normalizePhoneThreshold(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_PHONE_SCORE_THRESHOLD
  return Math.round(clamp(value, 0.2, 0.85) * 100) / 100
}

function hasUpperBodyPresence(result: PoseLandmarkerResult): { present: boolean; landmarks: NormalizedLandmark[] } {
  const landmarks = result.landmarks[0] ?? []
  if (landmarks.length === 0) return { present: false, landmarks: [] }

  let visibleUpperCount = 0
  for (const index of UPPER_BODY_INDICES) {
    const point = landmarks[index]
    if (
      isFinitePoint(point) &&
      (point.visibility ?? 1) >= 0.35 &&
      point.x >= -0.05 &&
      point.x <= 1.05 &&
      point.y >= -0.05 &&
      point.y <= 1.1
    ) {
      visibleUpperCount += 1
    }
  }
  return { present: visibleUpperCount >= 2, landmarks }
}

export class VisionEngine {
  private delegate: VisionDelegate
  private filesetPromise: ReturnType<typeof FilesetResolver.forVisionTasks> | null = null
  private faceLandmarker: FaceLandmarker | null = null
  private poseLandmarker: PoseLandmarker | null = null
  private handLandmarker: HandLandmarker | null = null
  private yoloPhoneDetector = new YoloPhoneDetector()
  private facePromise: Promise<FaceLandmarker> | null = null
  private posePromise: Promise<PoseLandmarker> | null = null
  private handPromise: Promise<HandLandmarker> | null = null
  private mode: VisionMode = 'IDLE'
  private faceTimestamp = -1
  private poseTimestamp = -1
  private handTimestamp = -1
  private squatCounter: SquatCounter
  private upperBodySquatCounter: UpperBodySquatCounter
  private faceSquatCounter: FaceSquatCounter
  private squatDetectionSource: SquatDetectionSource = 'POSE'
  private preloadedUnlockAssets = false
  private eyeExerciseElapsedMs = 0
  private lastEyeExerciseTimestamp: number | null = null
  private wasEyeExerciseValid = false
  private sensitivity: SensitivityLevel
  private gazePhoneBanEnabled: boolean
  private phoneDetectionThreshold: number
  private paperPhoneBufferMs: number
  private paperLeftSeatBufferMs: number
  private phoneHitWindow: boolean[] = []
  private consecutivePhoneMisses = 0
  private baseline: PostureBaseline | null = null
  private calibrating = false
  private calibrationStartAt: number | null = null
  private calibrationDurationMs = AUTO_CALIBRATION_DURATION_MS
  private calibrationPitchSum = 0
  private calibrationYawSum = 0
  private calibrationSampleCount = 0
  private lang: AppLang = 'en'

  constructor(options: VisionEngineOptions = {}) {
    this.delegate = options.delegate ?? 'GPU'
    this.squatCounter = new SquatCounter(options.squatTarget)
    this.upperBodySquatCounter = new UpperBodySquatCounter(options.squatTarget)
    this.faceSquatCounter = new FaceSquatCounter(options.squatTarget)
    this.sensitivity = options.sensitivity ?? 'STANDARD'
    this.gazePhoneBanEnabled = Boolean(options.gazePhoneBanEnabled)
    this.phoneDetectionThreshold = normalizePhoneThreshold(
      options.phoneDetectionThreshold ?? DEFAULT_PHONE_SCORE_THRESHOLD,
    )
    this.paperPhoneBufferMs = clamp(options.paperPhoneBufferMs ?? PAPER_PHONE_BUFFER_MS, 500, 10_000)
    this.paperLeftSeatBufferMs = clamp(options.paperLeftSeatBufferMs ?? PAPER_LEFT_SEAT_BUFFER_MS, 1000, 15_000)
  }

  get activeMode() {
    return this.mode
  }

  setLanguage(lang: AppLang) {
    this.lang = lang
  }

  setSensitivity(sensitivity: SensitivityLevel) {
    this.sensitivity = sensitivity
  }

  setGazePhoneBanEnabled(enabled: boolean) {
    this.gazePhoneBanEnabled = enabled
    if (enabled && this.mode === 'GAZE') {
      void this.initObjectDetector()
    }
  }

  setPhoneDetectionThreshold(threshold: number) {
    this.phoneDetectionThreshold = normalizePhoneThreshold(threshold)
  }

  setPaperBuffers(phoneBufferMs: number, leftSeatBufferMs: number) {
    this.paperPhoneBufferMs = Number.isFinite(phoneBufferMs) ? clamp(phoneBufferMs, 500, 10_000) : PAPER_PHONE_BUFFER_MS
    this.paperLeftSeatBufferMs = Number.isFinite(leftSeatBufferMs)
      ? clamp(leftSeatBufferMs, 1000, 15_000)
      : PAPER_LEFT_SEAT_BUFFER_MS
  }

  resetPaperTracking() {
    this.phoneHitWindow = []
    this.consecutivePhoneMisses = 0
  }

  getBaseline(): PostureBaseline | null {
    return this.baseline ? { ...this.baseline } : null
  }

  startCalibration(durationMs = AUTO_CALIBRATION_DURATION_MS, startedAt: number | null = null) {
    this.baseline = null
    this.calibrating = true
    this.calibrationStartAt = startedAt
    this.calibrationDurationMs = Math.max(0, durationMs)
    this.calibrationPitchSum = 0
    this.calibrationYawSum = 0
    this.calibrationSampleCount = 0
  }

  resetCalibration() {
    this.baseline = null
    this.calibrating = false
    this.calibrationStartAt = null
    this.calibrationPitchSum = 0
    this.calibrationYawSum = 0
    this.calibrationSampleCount = 0
  }

  async setMode(mode: VisionMode) {
    if (mode !== this.mode) {
      this.mode = mode
      if (mode === 'SQUAT') this.resetSquatCounter()
      if (mode === 'PAPER') this.resetPaperTracking()
      if (mode === 'EYE_EXERCISE') this.resetEyeExercise()

      if (mode === 'IDLE') this.releaseFace()
      if (mode === 'IDLE' || mode === 'GAZE' || mode === 'EYE_EXERCISE') this.releasePose()
      if (mode === 'IDLE' || mode === 'GAZE' || mode === 'PAPER' || mode === 'SQUAT') this.releaseHand()
    }

    if (mode === 'GAZE') {
      await Promise.all([
        this.ensureFace(),
        this.gazePhoneBanEnabled ? this.initObjectDetector().catch(() => null) : Promise.resolve(null),
      ])
    }
    if (mode === 'PAPER') {
      await Promise.all([
        this.initObjectDetector(),
        this.ensureFace().catch(() => null),
        this.ensurePose().catch(() => null),
      ])
    }
    if (mode === 'SQUAT') {
      if (this.squatDetectionSource !== 'FACE_FALLBACK') {
        try {
          await this.ensurePose()
          this.releaseFace()
        } catch {
          this.squatDetectionSource = 'FACE_FALLBACK'
          await this.ensureFace()
        }
      } else {
        await this.ensureFace()
      }
    }
    if (mode === 'EYE_EXERCISE') await Promise.all([this.ensureFace(), this.ensureHand()])
  }

  preloadUnlockAssets() {
    if (this.preloadedUnlockAssets || typeof fetch !== 'function') return
    this.preloadedUnlockAssets = true
    void Promise.allSettled([
      fetch(POSE_LANDMARKER_MODEL_URL, { cache: 'force-cache' }),
      fetch(HAND_LANDMARKER_MODEL_URL, { cache: 'force-cache' }),
    ])
  }

  setSquatTarget(target: number) {
    this.squatCounter.setTarget(target)
    this.upperBodySquatCounter.setTarget(target)
    this.faceSquatCounter.setTarget(target)
  }

  resetSquatCounter(target?: number) {
    this.squatCounter.reset(target)
    this.upperBodySquatCounter.reset(target)
    this.faceSquatCounter.reset(target)
    this.squatDetectionSource = 'POSE'
  }

  recalibrateSquatBaseline() {
    this.upperBodySquatCounter.recalibrate()
    this.faceSquatCounter.recalibrate()
  }

  resetEyeExercise() {
    this.eyeExerciseElapsedMs = 0
    this.lastEyeExerciseTimestamp = null
    this.wasEyeExerciseValid = false
  }

  async analyzeGaze(video: HTMLVideoElement, timestamp = Date.now()): Promise<GazeAnalysis> {
    await this.setMode('GAZE')
    const faceLandmarker = this.faceLandmarker
    if (!videoReady(video) || this.mode !== 'GAZE' || !faceLandmarker) {
      return {
        frameReady: false,
        faceDetected: false,
        landmarks: [],
        headPose: emptyHeadPose(),
        relativePose: { deltaPitch: null, deltaYaw: null },
        baseline: this.getBaseline(),
        calibrating: this.calibrating,
        sensitivity: this.sensitivity,
        eyeBlinkLeft: 0,
        eyeBlinkRight: 0,
        isBlinking: false,
        irisRatios: { ...EMPTY_IRIS_RATIOS },
        isGazeAway: false,
        isPeekingDown: false,
        zone: 'NONE',
        zoneDetail: 'NO_FACE',
        reason: null,
        distractionSample: null,
      }
    }

    this.faceTimestamp = Math.max(timestamp, this.faceTimestamp + 0.001)
    const result = faceLandmarker.detectForVideo(video, this.faceTimestamp)
    const landmarks = result.faceLandmarks[0] ?? []
    if (landmarks.length > 0) {
      const pose = estimateHeadPose(landmarks, result.facialTransformationMatrixes[0])
      if (pose.pitch !== null && pose.yaw !== null) {
        if (!this.calibrating && this.baseline === null) {
          this.startCalibration(AUTO_CALIBRATION_DURATION_MS, timestamp)
        }
        if (this.calibrating) {
          if (this.calibrationStartAt === null) this.calibrationStartAt = timestamp
          this.calibrationPitchSum += pose.pitch
          this.calibrationYawSum += pose.yaw
          this.calibrationSampleCount += 1
          this.baseline = {
            pitch: this.calibrationPitchSum / this.calibrationSampleCount,
            yaw: this.calibrationYawSum / this.calibrationSampleCount,
            sampleCount: this.calibrationSampleCount,
            calibratedAt: timestamp,
          }
          if (timestamp - this.calibrationStartAt >= this.calibrationDurationMs) {
            this.calibrating = false
          }
        }
      }
    } else if (
      this.calibrating &&
      this.calibrationSampleCount === 0 &&
      this.calibrationStartAt !== null &&
      timestamp - this.calibrationStartAt >= this.calibrationDurationMs
    ) {
      // If no face is visible after the 0.5s window, stop suppressing LEFT_SEAT detection.
      this.calibrating = false
    }

    const gazeResult = analyzeFaceResult(result, {
      baseline: this.getBaseline(),
      calibrating: this.calibrating,
      sensitivity: this.sensitivity,
    })

    if (!this.gazePhoneBanEnabled) return gazeResult

    const phone = await this.evaluatePhoneWindow(video)
    if (!this.calibrating && phone.shouldReport) {
      return {
        ...gazeResult,
        zone: 'RED',
        reason: 'PHONE_DETECTED',
        distractionSample: phone.distractionSample,
        isPhoneDetected: phone.isPhoneDetected,
        phoneBoxes: phone.phoneBoxes,
        phoneMaxConfidence: phone.maxConfidence,
        frameWidth: video.videoWidth,
        frameHeight: video.videoHeight,
      }
    }

    return {
      ...gazeResult,
      isPhoneDetected: phone.isPhoneDetected,
      phoneBoxes: phone.phoneBoxes,
      phoneMaxConfidence: phone.maxConfidence,
      frameWidth: video.videoWidth,
      frameHeight: video.videoHeight,
    }
  }

  async processGazeFrame(
    video: HTMLVideoElement,
    stateMachine: FocusStateMachine,
    timestamp = Date.now(),
  ): Promise<GazeFrameAnalysis> {
    const analysis = await this.analyzeGaze(video, timestamp)
    stateMachine.setDetectedPhoneBoxes(analysis.phoneBoxes ?? [], false, timestamp)
    if (analysis.distractionSample) stateMachine.reportDistraction(analysis.distractionSample, timestamp)

    const snapshot = stateMachine.getSnapshot(timestamp)
    const bufferLimit = Math.max(1, snapshot.distractionBufferLimitMs || snapshot.config.distractionBufferMs || GAZE_DISTRACTION_BUFFER_MS)
    let runtimeStatus: GazeRuntimeStatus = 'PAUSED'
    if (snapshot.state === 'FOCUSING') {
      if (snapshot.cooldownRemainingMs > 0) runtimeStatus = 'COOLDOWN'
      else if (snapshot.isDistracted || snapshot.distractionBufferMs > 0) runtimeStatus = 'BUFFERING'
      else runtimeStatus = 'FOCUSED'
    }

    return {
      ...analysis,
      distractionBufferMs: snapshot.distractionBufferMs,
      distractionBufferProgress: clamp(snapshot.distractionBufferMs / bufferLimit, 0, 1),
      runtimeStatus,
    }
  }

  async analyzeSquat(video: HTMLVideoElement, timestamp = Date.now()): Promise<SquatAnalysis> {
    const v = getTranslations(this.lang).vision
    await this.setMode('SQUAT')
    if (this.squatDetectionSource === 'FACE_FALLBACK') {
      return this.analyzeFaceSquat(video, timestamp)
    }

    const poseLandmarker = this.poseLandmarker
    const ready = videoReady(video)
    const frameSize = { frameWidth: ready ? video.videoWidth : 0, frameHeight: ready ? video.videoHeight : 0 }
    if (!ready || this.mode !== 'SQUAT' || !poseLandmarker) {
      return {
        ...this.squatCounter.getSnapshot(),
        ...frameSize,
        frameReady: false,
        detectionSource: this.squatDetectionSource,
        poseDetected: false,
        lowerBodyVisible: false,
        selectedSide: null,
        kneeAngle: null,
        standingFaceY: null,
        currentFaceY: null,
        targetDropY: null,
        dropProgress: 0,
        landmarks: [],
        feedback: v.camNotReady,
      }
    }

    try {
      this.poseTimestamp = Math.max(timestamp, this.poseTimestamp + 0.001)
      const result = poseLandmarker.detectForVideo(video, this.poseTimestamp)
      const landmarks = result.landmarks[0] ?? []
      const lowerBody = selectLowerBody(result)
      if (!lowerBody) {
        this.squatDetectionSource = 'UPPER_BODY'
        const shoulders = [landmarks[11], landmarks[12]].filter(isVisibleSquatShoulder)
        let count = this.upperBodySquatCounter.getSnapshot()
        let feedback: string = v.shouldersPrompt
        if (shoulders.length) {
          const shoulderY = shoulders.reduce((total, shoulder) => total + shoulder.y, 0) / shoulders.length
          const [left, right] = shoulders
          const shoulderWidth = right ? Math.hypot(left.x - right.x, left.y - right.y) : 0.22
          count = this.upperBodySquatCounter.update(shoulderY, shoulderWidth, timestamp)
          this.squatCounter.syncCount(count.count)
          this.faceSquatCounter.syncCount(count.count)
          feedback = v.upperSteady
          if (count.completed) feedback = v.squatComplete
          else if (count.countedThisFrame) feedback = v.repCounted(count.count, count.target)
          else if (count.phase === 'SQUATTING') feedback = v.standUp
        } else if (this.upperBodySquatCounter.handleTransientOutOfFrame() === 'SQUATTING') {
          count = this.upperBodySquatCounter.getSnapshot()
          feedback = v.deepSquatStand
        }
        return {
          ...count,
          ...frameSize,
          frameReady: true,
          detectionSource: 'UPPER_BODY',
          poseDetected: shoulders.length > 0,
          lowerBodyVisible: shoulders.length > 0,
          selectedSide: null,
          kneeAngle: null,
          landmarks,
          feedback,
        }
      }

      this.squatDetectionSource = 'POSE'
      const count = this.squatCounter.update(lowerBody.kneeAngle, timestamp)
      this.upperBodySquatCounter.syncCount(count.count)
      this.faceSquatCounter.syncCount(count.count)
      let feedback = v.squatLower(SQUATTING_ANGLE_DEGREES)
      if (count.completed) feedback = v.squatComplete
      else if (count.countedThisFrame) feedback = v.repCounted(count.count, count.target)
      else if (count.phase === 'SQUATTING') feedback = v.standUp
      else if (lowerBody.kneeAngle > STANDING_ANGLE_DEGREES) feedback = v.standingReady

      return {
        ...count,
        ...frameSize,
        frameReady: true,
        detectionSource: 'POSE',
        poseDetected: true,
        lowerBodyVisible: true,
        selectedSide: lowerBody.side,
        kneeAngle: lowerBody.kneeAngle,
        standingFaceY: null,
        currentFaceY: null,
        targetDropY: null,
        dropProgress: 0,
        landmarks,
        feedback,
      }
    } catch {
      this.releasePose()
      this.squatDetectionSource = 'FACE_FALLBACK'
      await this.ensureFace()
      return this.analyzeFaceSquat(video, timestamp)
    }
  }

  private analyzeFaceSquat(video: HTMLVideoElement, timestamp: number): SquatAnalysis {
    const v = getTranslations(this.lang).vision
    const faceLandmarker = this.faceLandmarker
    const snapshot = this.faceSquatCounter.getSnapshot()
    const ready = videoReady(video)
    const frameSize = { frameWidth: ready ? video.videoWidth : 0, frameHeight: ready ? video.videoHeight : 0 }
    if (!ready || this.mode !== 'SQUAT' || !faceLandmarker) {
      return {
        ...snapshot,
        ...frameSize,
        frameReady: false,
        detectionSource: 'FACE_FALLBACK',
        poseDetected: false,
        lowerBodyVisible: false,
        selectedSide: null,
        kneeAngle: null,
        landmarks: [],
        feedback: v.camNotReadyFace,
      }
    }

    this.faceTimestamp = Math.max(timestamp, this.faceTimestamp + 0.001)
    const result = faceLandmarker.detectForVideo(video, this.faceTimestamp)
    const landmarks = result.faceLandmarks[0] ?? []
    const metrics = extractFaceSquatMetrics(landmarks)
    if (!metrics) {
      return {
        ...snapshot,
        ...frameSize,
        frameReady: true,
        detectionSource: 'FACE_FALLBACK',
        poseDetected: landmarks.length > 0,
        lowerBodyVisible: false,
        selectedSide: null,
        kneeAngle: null,
        landmarks,
        feedback: v.faceFallbackNoMetrics,
      }
    }

    const updated = this.faceSquatCounter.update(metrics.faceCenterY, metrics.faceHeight)
    this.squatCounter.syncCount(updated.count)
    this.upperBodySquatCounter.syncCount(updated.count)
    let feedback: string = v.faceFallbackGuide
    if (updated.completed) feedback = v.squatComplete
    else if (updated.countedThisFrame) feedback = v.repCounted(updated.count, updated.target)
    else if (updated.phase === 'SQUATTING') feedback = v.faceStandUp

    return {
      ...updated,
      ...frameSize,
      frameReady: true,
      detectionSource: 'FACE_FALLBACK',
      poseDetected: true,
      lowerBodyVisible: true,
      selectedSide: null,
      kneeAngle: null,
      landmarks,
      feedback,
    }
  }

  async analyzeEyeExercise(video: HTMLVideoElement, timestamp = Date.now()): Promise<EyeExerciseAnalysis> {
    const v = getTranslations(this.lang).vision
    await this.setMode('EYE_EXERCISE')
    const faceLandmarker = this.faceLandmarker
    const handLandmarker = this.handLandmarker
    if (!videoReady(video) || this.mode !== 'EYE_EXERCISE' || !faceLandmarker || !handLandmarker) {
      return this.withEyeExerciseProgress({
        frameReady: false,
        faceDetected: false,
        handDetected: false,
        eyesClosed: false,
        eyesFullyClosed: false,
        headUpright: false,
        acupressureGesture: false,
        minimumTouchDistance: null,
        qualification: null,
        valid: false,
        feedback: v.camNotReady,
        landmarks: [],
        handLandmarks: [],
      })
    }

    this.faceTimestamp = Math.max(timestamp, this.faceTimestamp + 0.001)
    this.handTimestamp = Math.max(timestamp, this.handTimestamp + 0.001)
    const faceResult = faceLandmarker.detectForVideo(video, this.faceTimestamp)
    const handResult = handLandmarker.detectForVideo(video, this.handTimestamp)
    const evaluation = evaluateEyeExercise(faceResult, handResult, this.lang)

    if (this.lastEyeExerciseTimestamp !== null && this.wasEyeExerciseValid && evaluation.valid) {
      const elapsed = Math.max(0, timestamp - this.lastEyeExerciseTimestamp)
      this.eyeExerciseElapsedMs = Math.min(
        EYE_EXERCISE_DURATION_MS,
        this.eyeExerciseElapsedMs + Math.min(elapsed, MAX_VALID_EYE_EXERCISE_GAP_MS),
      )
    }
    this.lastEyeExerciseTimestamp = timestamp
    this.wasEyeExerciseValid = evaluation.valid
    return this.withEyeExerciseProgress(evaluation)
  }

  async initObjectDetector() {
    return this.yoloPhoneDetector.init()
  }

  private async evaluatePhoneWindow(video: HTMLVideoElement) {
    const phoneBoxes = await this.yoloPhoneDetector.detect(video, this.phoneDetectionThreshold)
    const isPhoneDetected = phoneBoxes.length > 0
    const maxConfidence = phoneBoxes[0]?.score ?? 0

    this.phoneHitWindow.push(isPhoneDetected)
    if (this.phoneHitWindow.length > PHONE_WINDOW_SIZE) this.phoneHitWindow.shift()
    this.consecutivePhoneMisses = isPhoneDetected ? 0 : this.consecutivePhoneMisses + 1
    const phoneWindowHits = this.phoneHitWindow.filter(Boolean).length
    const transientPhoneBridge = !isPhoneDetected && this.consecutivePhoneMisses === 1 && phoneWindowHits >= 3
    const expectedPhoneFrames = Math.max(1, Math.round(this.paperPhoneBufferMs / 200))
    const requiredPhoneHits = expectedPhoneFrames >= PHONE_WINDOW_SIZE
      ? PHONE_WINDOW_MIN_HITS
      : Math.min(PHONE_WINDOW_MIN_HITS, Math.max(2, Math.ceil(expectedPhoneFrames * 0.75)))
    const shouldReport = isPhoneDetected || transientPhoneBridge

    return {
      phoneBoxes,
      isPhoneDetected,
      maxConfidence,
      phoneWindowHits,
      shouldReport,
      distractionSample: {
        distracted: true as const,
        reason: 'PHONE_DETECTED' as const,
        bufferLimitMs: this.paperPhoneBufferMs,
        allowTrigger: phoneWindowHits >= requiredPhoneHits,
      },
    }
  }

  async detectPaperModeFrame(video: HTMLVideoElement, timestamp = Date.now()): Promise<PaperModeAnalysis> {
    await this.setMode('PAPER')
    if (!videoReady(video) || this.mode !== 'PAPER') {
      return {
        frameReady: false,
        isPhoneDetected: false,
        phoneBoxes: [],
        maxConfidence: 0,
        isUserPresent: false,
        faceDetected: false,
        upperBodyDetected: false,
        landmarks: [],
        poseLandmarks: [],
        frameWidth: 0,
        frameHeight: 0,
        phoneThreshold: this.phoneDetectionThreshold,
        phoneWindowHits: this.phoneHitWindow.filter(Boolean).length,
        phoneWindowSize: this.phoneHitWindow.length,
        detectorProvider: this.yoloPhoneDetector.provider,
        reason: null,
        distractionSample: null,
      }
    }

    const frameWidth = video.videoWidth
    const frameHeight = video.videoHeight
    const phone = await this.evaluatePhoneWindow(video)
    const { phoneBoxes, isPhoneDetected, maxConfidence, phoneWindowHits } = phone

    let faceDetected = false
    let landmarks: NormalizedLandmark[] = []
    if (this.faceLandmarker) {
      try {
        this.faceTimestamp = Math.max(timestamp, this.faceTimestamp + 0.001)
        const faceResult = this.faceLandmarker.detectForVideo(video, this.faceTimestamp)
        landmarks = faceResult.faceLandmarks[0] ?? []
        faceDetected = landmarks.length > 0
      } catch {
        faceDetected = false
      }
    }

    // 纸笔模式下深低头写字可能遮挡人脸，启用人脸 OR 上半身骨骼双保险判定在座，彻底放行低头。
    let upperBodyDetected = false
    let poseLandmarks: NormalizedLandmark[] = []
    if (!faceDetected && this.poseLandmarker) {
      try {
        this.poseTimestamp = Math.max(timestamp, this.poseTimestamp + 0.001)
        const poseResult = this.poseLandmarker.detectForVideo(video, this.poseTimestamp)
        const upperBody = hasUpperBodyPresence(poseResult)
        upperBodyDetected = upperBody.present
        poseLandmarks = upperBody.landmarks
      } catch {
        upperBodyDetected = false
      }
    }
    const isUserPresent = faceDetected || upperBodyDetected

    let reason: ViolationReason | null = null
    let distractionSample: DistractionSample = { distracted: false, clearBuffer: false }
    if (phone.shouldReport) {
      reason = 'PHONE_DETECTED'
      distractionSample = phone.distractionSample
    } else if (!isUserPresent) {
      reason = 'LEFT_SEAT'
      distractionSample = {
        distracted: true,
        reason: 'LEFT_SEAT',
        bufferLimitMs: this.paperLeftSeatBufferMs,
      }
    }

    return {
      frameReady: true,
      isPhoneDetected,
      phoneBoxes,
      maxConfidence,
      isUserPresent,
      faceDetected,
      upperBodyDetected,
      landmarks,
      poseLandmarks,
      frameWidth,
      frameHeight,
      phoneThreshold: this.phoneDetectionThreshold,
      phoneWindowHits,
      phoneWindowSize: this.phoneHitWindow.length,
      detectorProvider: this.yoloPhoneDetector.provider,
      reason,
      distractionSample,
    }
  }

  async processPaperModeFrame(
    video: HTMLVideoElement,
    stateMachine: FocusStateMachine,
    timestamp = Date.now(),
  ): Promise<PaperModeFrameAnalysis> {
    const analysis = await this.detectPaperModeFrame(video, timestamp)
    stateMachine.setDetectedPhoneBoxes(analysis.phoneBoxes, false, timestamp)
    if (analysis.distractionSample) stateMachine.reportDistraction(analysis.distractionSample, timestamp)

    const snapshot = stateMachine.getSnapshot(timestamp)
    const bufferLimit = Math.max(
      1,
      snapshot.distractionBufferLimitMs || snapshot.config.distractionBufferMs || PAPER_PHONE_BUFFER_MS,
    )
    let runtimeStatus: GazeRuntimeStatus = 'PAUSED'
    if (snapshot.state === 'FOCUSING') {
      if (snapshot.cooldownRemainingMs > 0) runtimeStatus = 'COOLDOWN'
      else if (snapshot.isDistracted || snapshot.distractionBufferMs > 0) runtimeStatus = 'BUFFERING'
      else runtimeStatus = 'FOCUSED'
    }

    return {
      ...analysis,
      distractionBufferMs: snapshot.distractionBufferMs,
      distractionBufferProgress: clamp(snapshot.distractionBufferMs / bufferLimit, 0, 1),
      runtimeStatus,
    }
  }

  dispose() {
    this.mode = 'IDLE'
    this.releaseFace()
    this.releasePose()
    this.releaseHand()
    void this.yoloPhoneDetector.dispose()
    this.resetSquatCounter()
    this.resetPaperTracking()
    this.resetEyeExercise()
    this.resetCalibration()
    this.faceTimestamp = -1
    this.poseTimestamp = -1
    this.handTimestamp = -1
  }

  private withEyeExerciseProgress(evaluation: EyeExerciseEvaluation): EyeExerciseAnalysis {
    const remainingMs = Math.max(0, EYE_EXERCISE_DURATION_MS - this.eyeExerciseElapsedMs)
    return {
      ...evaluation,
      elapsedMs: this.eyeExerciseElapsedMs,
      remainingMs,
      remainingSeconds: Math.ceil(remainingMs / 1000),
      completed: remainingMs === 0,
    }
  }

  private getFileset() {
    if (!this.filesetPromise) {
      const promise = FilesetResolver.forVisionTasks(VISION_WASM_CDN)
      this.filesetPromise = promise
      void promise.catch(() => {
        if (this.filesetPromise === promise) this.filesetPromise = null
      })
    }
    return this.filesetPromise
  }

  private async createWithDelegateFallback<T>(
    factory: (fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>, delegate: VisionDelegate) => Promise<T>,
  ): Promise<T> {
    const fileset = await this.getFileset()
    try {
      return await factory(fileset, this.delegate)
    } catch (primaryError) {
      if (this.delegate === 'CPU') throw primaryError
      return factory(fileset, 'CPU')
    }
  }

  private ensureFace() {
    if (this.faceLandmarker) return Promise.resolve(this.faceLandmarker)
    if (!this.facePromise) {
      const promise = this.createWithDelegateFallback((fileset, delegate) => FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_LANDMARKER_MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numFaces: 1,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
      }))
      this.facePromise = promise
      void promise.then((model) => {
        if (this.facePromise === promise) this.faceLandmarker = model
        else model.close()
      }, () => {
        if (this.facePromise === promise) this.facePromise = null
      })
    }
    return this.facePromise
  }

  private ensurePose() {
    if (this.poseLandmarker) return Promise.resolve(this.poseLandmarker)
    if (!this.posePromise) {
      const promise = this.createWithDelegateFallback((fileset, delegate) => PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: POSE_LANDMARKER_MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputSegmentationMasks: false,
      }))
      this.posePromise = promise
      void promise.then((model) => {
        if (this.posePromise === promise) this.poseLandmarker = model
        else model.close()
      }, () => {
        if (this.posePromise === promise) this.posePromise = null
      })
    }
    return this.posePromise
  }

  private ensureHand() {
    if (this.handLandmarker) return Promise.resolve(this.handLandmarker)
    if (!this.handPromise) {
      const promise = this.createWithDelegateFallback((fileset, delegate) => HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: HAND_LANDMARKER_MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      }))
      this.handPromise = promise
      void promise.then((model) => {
        if (this.handPromise === promise) this.handLandmarker = model
        else model.close()
      }, () => {
        if (this.handPromise === promise) this.handPromise = null
      })
    }
    return this.handPromise
  }

  private releaseFace() {
    this.faceLandmarker?.close()
    this.faceLandmarker = null
    this.facePromise = null
  }

  private releasePose() {
    this.poseLandmarker?.close()
    this.poseLandmarker = null
    this.posePromise = null
  }

  private releaseHand() {
    this.handLandmarker?.close()
    this.handLandmarker = null
    this.handPromise = null
  }
}
