import type { LogoOptionRecord, OptionImageAsset } from '../types';

export type ViewerBackdropTone = 'black' | 'gray' | 'white';
export type ViewerRotationDeg = 0 | 90 | 180 | 270;
export type SlideshowIntervalMs = 5000 | 10000;

export interface ViewerBackdropMeta {
  tone: ViewerBackdropTone;
  label: string;
  bgHex: string;
  swatchClass: string;
  isLightCanvas: boolean;
}

export const VIEWER_BACKDROP_OPTIONS: readonly ViewerBackdropMeta[] = [
  {
    tone: 'black',
    label: 'Đen',
    bgHex: '#080808',
    swatchClass: 'bg-[#080808] border-white/35',
    isLightCanvas: false,
  },
  {
    tone: 'gray',
    label: 'Xám',
    bgHex: '#808080',
    swatchClass: 'bg-[#808080] border-white/40',
    isLightCanvas: false,
  },
  {
    tone: 'white',
    label: 'Trắng',
    bgHex: '#FFFFFF',
    swatchClass: 'bg-[#FFFFFF] border-white/40',
    isLightCanvas: true,
  },
] as const;

export const VIEWER_BACKDROP_MAP: Record<ViewerBackdropTone, ViewerBackdropMeta> = {
  black: VIEWER_BACKDROP_OPTIONS[0],
  gray: VIEWER_BACKDROP_OPTIONS[1],
  white: VIEWER_BACKDROP_OPTIONS[2],
};

export interface ViewerSlide {
  slideId: string;
  option: LogoOptionRecord;
  optionIndex: number;
  image: OptionImageAsset;
  imageIndexInOption: number;
  optionImageCount: number;
  isFirstInOption: boolean;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface RectSize {
  width: number;
  height: number;
}

export const MIN_ZOOM_SCALE = 1;
export const DEFAULT_MAX_ZOOM_SCALE = 4;
export const DOUBLE_TAP_ZOOM_SCALE = 2.5;
export const HIGH_RES_UPGRADE_SCALE = 2.2;

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Flattens logo options (preserving exact Admin order) into a single continuous
 * slide sequence so users can swipe seamlessly across variants and into the next option.
 */
export function buildViewerSlides(
  options?: readonly LogoOptionRecord[] | null,
  fallbackOption?: LogoOptionRecord | null
): ViewerSlide[] {
  const sourceOptions: LogoOptionRecord[] = [];

  if (options && options.length > 0) {
    for (const opt of options) {
      if (opt && opt.images.length > 0) {
        sourceOptions.push(opt);
      }
    }
    if (
      fallbackOption &&
      fallbackOption.images.length > 0 &&
      !sourceOptions.some((o) => o.optionId === fallbackOption.optionId)
    ) {
      sourceOptions.push(fallbackOption);
    }
  } else if (fallbackOption && fallbackOption.images.length > 0) {
    sourceOptions.push(fallbackOption);
  }

  const slides: ViewerSlide[] = [];

  sourceOptions.forEach((opt, optionIndex) => {
    const count = opt.images.length;
    opt.images.forEach((img, imageIndexInOption) => {
      slides.push({
        slideId: `${opt.optionId}::${img.id || imageIndexInOption}`,
        option: opt,
        optionIndex,
        image: img,
        imageIndexInOption,
        optionImageCount: count,
        isFirstInOption: imageIndexInOption === 0,
      });
    });
  });

  return slides;
}

/**
 * Finds the starting slide index for a given optionId and imageIndex within that option.
 */
export function findInitialSlideIndex(
  slides: readonly ViewerSlide[],
  optionId: string | undefined,
  imageIndex: number
): number {
  if (slides.length === 0) return 0;
  if (!optionId) return 0;

  const optionSlides: Array<{ slide: ViewerSlide; globalIndex: number }> = [];
  for (let i = 0; i < slides.length; i++) {
    if (slides[i].option.optionId === optionId) {
      optionSlides.push({ slide: slides[i], globalIndex: i });
    }
  }

  if (optionSlides.length === 0) return 0;

  const safeImageIdx = clampNumber(
    Math.floor(imageIndex),
    0,
    optionSlides.length - 1
  );
  return optionSlides[safeImageIdx].globalIndex;
}

/**
 * Wraps or steps to the next/previous slide index safely.
 */
export function stepSlideIndex(
  currentIndex: number,
  delta: -1 | 1,
  totalSlides: number
): number {
  if (totalSlides <= 1) return 0;
  return (currentIndex + delta + totalSlides) % totalSlides;
}

/**
 * Returns the next 90-degree clockwise rotation step.
 */
export function nextRotationDeg(current: ViewerRotationDeg): ViewerRotationDeg {
  if (current === 0) return 90;
  if (current === 90) return 180;
  if (current === 180) return 270;
  return 0;
}

/**
 * Computes a sensible maximum zoom scale between 3x and 5x based on artwork resolution
 * relative to the current viewport so high-resolution logos can zoom up to 5x while
 * lower-resolution previews avoid excessive blur.
 */
export function computeMaxZoomScale(
  naturalWidth: number,
  naturalHeight: number,
  viewportWidth: number,
  viewportHeight: number
): number {
  if (
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    naturalWidth <= 0 ||
    naturalHeight <= 0
  ) {
    return DEFAULT_MAX_ZOOM_SCALE;
  }

  const longestNatural = Math.max(naturalWidth, naturalHeight);
  const longestViewport = Math.max(320, viewportWidth, viewportHeight);
  const resolutionRatio = longestNatural / longestViewport;

  if (longestNatural >= 1600 || resolutionRatio >= 2.0) {
    return 5;
  }
  if (longestNatural >= 1000 || resolutionRatio >= 1.25) {
    return 4;
  }
  return 3;
}

/**
 * Computes the visual width & height of an object-contain artwork inside a stage at scale 1,
 * accounting for 90° / 270° rotation.
 */
export function computeFittedArtworkSize(params: {
  naturalWidth: number;
  naturalHeight: number;
  stageWidth: number;
  stageHeight: number;
  rotationDeg: ViewerRotationDeg;
}): RectSize {
  const { naturalWidth, naturalHeight, stageWidth, stageHeight, rotationDeg } =
    params;

  const safeStageW = Math.max(1, stageWidth);
  const safeStageH = Math.max(1, stageHeight);

  if (naturalWidth <= 0 || naturalHeight <= 0) {
    return { width: safeStageW, height: safeStageH };
  }

  const isQuarterTurn = rotationDeg === 90 || rotationDeg === 270;
  const effectiveW = isQuarterTurn ? naturalHeight : naturalWidth;
  const effectiveH = isQuarterTurn ? naturalWidth : naturalHeight;

  const fitScale = Math.min(safeStageW / effectiveW, safeStageH / effectiveH);
  return {
    width: Math.max(1, effectiveW * fitScale),
    height: Math.max(1, effectiveH * fitScale),
  };
}

/**
 * Clamps pan offsets strictly so the zoomed artwork never disappears outside the viewport.
 */
export function clampPanOffset(params: {
  panX: number;
  panY: number;
  scale: number;
  stageWidth: number;
  stageHeight: number;
  fittedWidth: number;
  fittedHeight: number;
}): Point2D {
  const {
    panX,
    panY,
    scale,
    stageWidth,
    stageHeight,
    fittedWidth,
    fittedHeight,
  } = params;

  if (scale <= 1.01) {
    return { x: 0, y: 0 };
  }

  const scaledW = fittedWidth * scale;
  const scaledH = fittedHeight * scale;

  const edgeBreathX = scaledW > stageWidth ? Math.min(16, stageWidth * 0.04) : 0;
  const edgeBreathY = scaledH > stageHeight ? Math.min(16, stageHeight * 0.04) : 0;

  const maxX = Math.max(0, (scaledW - stageWidth) / 2 + edgeBreathX);
  const maxY = Math.max(0, (scaledH - stageHeight) / 2 + edgeBreathY);

  return {
    x: clampNumber(panX, -maxX, maxX),
    y: clampNumber(panY, -maxY, maxY),
  };
}

/**
 * Computes the next clamped (scale, pan) anchored at a specific pointer/tap coordinate
 * so double-tap or wheel zoom zooms directly into the point the user touched.
 */
export function computeZoomAtPoint(params: {
  targetScale: number;
  maxScale: number;
  currentScale: number;
  currentPan: Point2D;
  clientX?: number;
  clientY?: number;
  stageRect: { left: number; top: number; width: number; height: number } | null;
  fittedWidth: number;
  fittedHeight: number;
}): { scale: number; pan: Point2D } {
  const {
    targetScale,
    maxScale,
    currentScale,
    currentPan,
    clientX,
    clientY,
    stageRect,
    fittedWidth,
    fittedHeight,
  } = params;

  const clampedScale = clampNumber(targetScale, MIN_ZOOM_SCALE, maxScale);

  if (clampedScale <= 1.02) {
    return { scale: 1, pan: { x: 0, y: 0 } };
  }

  if (!stageRect || clientX === undefined || clientY === undefined) {
    const ratio = clampedScale / Math.max(1, currentScale);
    return {
      scale: clampedScale,
      pan: clampPanOffset({
        panX: currentPan.x * ratio,
        panY: currentPan.y * ratio,
        scale: clampedScale,
        stageWidth: stageRect?.width ?? fittedWidth,
        stageHeight: stageRect?.height ?? fittedHeight,
        fittedWidth,
        fittedHeight,
      }),
    };
  }

  const centerX = stageRect.left + stageRect.width / 2;
  const centerY = stageRect.top + stageRect.height / 2;
  const offsetX = clientX - centerX;
  const offsetY = clientY - centerY;
  const ratio = clampedScale / Math.max(1, currentScale);

  const rawX = currentPan.x * ratio - offsetX * (ratio - 1);
  const rawY = currentPan.y * ratio - offsetY * (ratio - 1);

  return {
    scale: clampedScale,
    pan: clampPanOffset({
      panX: rawX,
      panY: rawY,
      scale: clampedScale,
      stageWidth: stageRect.width,
      stageHeight: stageRect.height,
      fittedWidth,
      fittedHeight,
    }),
  };
}
