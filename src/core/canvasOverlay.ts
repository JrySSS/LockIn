import type { AppLang } from '../i18n/translations'
import { getTranslations } from '../i18n/translations'
import type { DetectedPhoneBox } from '../types/focus'

export interface CoverViewport {
  renderedWidth: number
  renderedHeight: number
  offsetX: number
  offsetY: number
}

/**
 * Compute how a video frame with `object-cover` maps onto a canvas of size `canvasWidth x canvasHeight`.
 */
export function computeCoverViewport(
  canvasWidth: number,
  canvasHeight: number,
  frameWidth: number,
  frameHeight: number,
): CoverViewport {
  if (frameWidth <= 0 || frameHeight <= 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return {
      renderedWidth: canvasWidth,
      renderedHeight: canvasHeight,
      offsetX: 0,
      offsetY: 0,
    }
  }

  const scale = Math.max(canvasWidth / frameWidth, canvasHeight / frameHeight)
  const renderedWidth = frameWidth * scale
  const renderedHeight = frameHeight * scale
  return {
    renderedWidth,
    renderedHeight,
    offsetX: (canvasWidth - renderedWidth) / 2,
    offsetY: (canvasHeight - renderedHeight) / 2,
  }
}

/**
 * Draw normalized landmark points onto a canvas overlaid on a horizontally mirrored (`-scale-x-100`) `object-cover` video.
 */
export function drawMirroredLandmarks(
  context: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  points: ReadonlyArray<{ x: number; y: number }>,
  frameWidth = 0,
  frameHeight = 0,
  radius = 1,
  fillStyle = 'rgba(244, 244, 246, 0.55)',
  step = 1,
) {
  if (points.length === 0) return
  const viewport = computeCoverViewport(canvasWidth, canvasHeight, frameWidth, frameHeight)
  context.save()
  context.fillStyle = fillStyle
  for (let i = 0; i < points.length; i += step) {
    const point = points[i]
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue
    const drawX = viewport.offsetX + (1 - point.x) * viewport.renderedWidth
    const drawY = viewport.offsetY + point.y * viewport.renderedHeight
    context.beginPath()
    context.arc(drawX, drawY, radius, 0, Math.PI * 2)
    context.fill()
  }
  context.restore()
}

/**
 * Draw normalized phone bounding boxes onto a canvas overlaid on a horizontally mirrored (`-scale-x-100`) video.
 */
export function drawMirroredPhoneBoxes(
  context: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  boxes: DetectedPhoneBox[],
  frameWidth = 0,
  frameHeight = 0,
  compact = false,
  lang: AppLang = 'en',
) {
  if (boxes.length === 0) return
  const viewport = computeCoverViewport(canvasWidth, canvasHeight, frameWidth, frameHeight)

  for (const box of boxes) {
    const drawW = box.width * viewport.renderedWidth
    const drawH = box.height * viewport.renderedHeight
    // Mirror horizontally around canvas center to match `-scale-x-100` video rendering.
    const drawX = viewport.offsetX + (1 - (box.originX + box.width)) * viewport.renderedWidth
    const drawY = viewport.offsetY + box.originY * viewport.renderedHeight

    context.save()
    context.fillStyle = 'rgba(239, 68, 68, 0.14)'
    context.fillRect(drawX, drawY, drawW, drawH)

    context.strokeStyle = '#EF4444'
    context.lineWidth = compact ? 2 : 2.5
    context.strokeRect(drawX, drawY, drawW, drawH)

    const confidence = Math.round(box.score * 100)
    const canvasT = getTranslations(lang).canvas
    const label = compact ? canvasT.phoneCompact(confidence) : canvasT.phoneFull(confidence)
    context.font = compact ? '600 11px system-ui, sans-serif' : '600 12px system-ui, sans-serif'
    const paddingX = compact ? 6 : 8
    const badgeHeight = compact ? 20 : 24
    const textWidth = context.measureText(label).width
    const badgeWidth = textWidth + paddingX * 2
    const badgeX = Math.min(Math.max(4, drawX), Math.max(4, canvasWidth - badgeWidth - 4))
    const badgeY = drawY >= badgeHeight + 6 ? drawY - badgeHeight - 4 : Math.min(canvasHeight - badgeHeight - 4, drawY + 4)

    context.fillStyle = '#EF4444'
    context.beginPath()
    context.roundRect(badgeX, badgeY, badgeWidth, badgeHeight, 6)
    context.fill()

    context.fillStyle = '#FFFFFF'
    context.textBaseline = 'middle'
    context.fillText(label, badgeX + paddingX, badgeY + badgeHeight / 2)
    context.restore()
  }
}
