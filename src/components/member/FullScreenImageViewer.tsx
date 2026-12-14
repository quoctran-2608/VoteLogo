import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Images,
  Info,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Smartphone,
  Star,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  getCloudinaryResponsiveSrcSet,
  getCloudinaryThumbnailUrl,
  getOptimizedCloudinaryUrl,
} from '../../services/cloudinaryService';
import type { LogoOptionRecord, VotingMethod } from '../../types';
import {
  buildViewerSlides,
  clampNumber,
  clampPanOffset,
  computeFittedArtworkSize,
  computeMaxZoomScale,
  computeZoomAtPoint,
  DEFAULT_MAX_ZOOM_SCALE,
  DOUBLE_TAP_ZOOM_SCALE,
  findInitialSlideIndex,
  HIGH_RES_UPGRADE_SCALE,
  MIN_ZOOM_SCALE,
  nextRotationDeg,
  stepSlideIndex,
  VIEWER_BACKDROP_MAP,
  VIEWER_BACKDROP_OPTIONS,
  type SlideshowIntervalMs,
  type ViewerBackdropTone,
  type ViewerRotationDeg,
} from '../../utils/artViewerModel';
import {
  TOP3_POINTS,
  type Top3RankIndex,
} from '../../utils/votingDraft';

export interface FullScreenImageViewerProps {
  /** Currently targeted option to open (null when closed) */
  option: LogoOptionRecord | null;
  /** Full Admin-ordered options list for continuous cross-option viewing */
  options?: LogoOptionRecord[];
  initialImageIndex: number;
  votingMethod?: VotingMethod;
  isSelected?: boolean;
  isFavorite?: boolean;
  rankIndex?: Top3RankIndex | null;
  exhibitionMode?: boolean;
  onClose: () => void;
  /** Called whenever navigation crosses into another option so parent voting state stays synced */
  onActiveOptionChange?: (optionId: string) => void;
  onToggleSelect?: (optionId: string) => void;
  onToggleFavorite?: (optionId: string) => void;
  onSetRank?: (optionId: string, rankIndex: Top3RankIndex) => void;
}

const HINT_STORAGE_KEY = 'votelogo_art_viewer_hint_seen_v1';
const AUTO_HIDE_DELAY_MS = 3000;
const DOUBLE_TAP_DELAY_MS = 260;
const DOUBLE_TAP_MAX_DIST_PX = 38;
const SWIPE_SWITCH_THRESHOLD_PX = 56;
const SWIPE_DISMISS_THRESHOLD_PX = 96;
const FAST_FLICK_VELOCITY_X = 0.45;
const FAST_FLICK_VELOCITY_Y = 0.55;

interface TouchPoint {
  x: number;
  y: number;
}

function getTouchDistance(a: TouchPoint, b: TouchPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function getTouchMidpoint(a: TouchPoint, b: TouchPoint): TouchPoint {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function readHintAlreadySeen(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(HINT_STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

function markHintSeen(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HINT_STORAGE_KEY, '1');
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function supportsOrientationLockApi(): boolean {
  if (typeof screen === 'undefined' || !screen.orientation) return false;
  const orientation = screen.orientation as ScreenOrientation & {
    lock?: (orientation: string) => Promise<void>;
  };
  return typeof orientation.lock === 'function';
}

export function FullScreenImageViewer({
  option,
  options,
  initialImageIndex,
  votingMethod = 'single_choice',
  isSelected = false,
  isFavorite = false,
  rankIndex = null,
  exhibitionMode = false,
  onClose,
  onActiveOptionChange,
  onToggleSelect,
  onToggleFavorite,
  onSetRank,
}: FullScreenImageViewerProps) {
  const isOpen = Boolean(option && option.images.length > 0);

  const slides = useMemo(
    () => (isOpen ? buildViewerSlides(options, option) : []),
    [isOpen, options, option]
  );

  // DOM refs for zero-rerender 60fps gesture transforms & focus management
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const transformLayerRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const activeThumbRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const savedScrollYRef = useRef<number>(0);

  // Lifecycle & history back-button refs
  const wasOpenRef = useRef(false);
  const pushedHistoryRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const onActiveOptionChangeRef = useRef(onActiveOptionChange);
  onCloseRef.current = onClose;
  onActiveOptionChangeRef.current = onActiveOptionChange;

  // Live visual state
  const [slideIndex, setSlideIndex] = useState(0);
  const [backdropTone, setBackdropTone] = useState<ViewerBackdropTone>('black');
  const [rotationDeg, setRotationDeg] = useState<ViewerRotationDeg>(0);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const [showThumbnails, setShowThumbnails] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isImmersiveFallback, setIsImmersiveFallback] = useState(false);
  const [isOrientationLocked, setIsOrientationLocked] = useState(false);
  const [orientationNotice, setOrientationNotice] = useState<string | null>(null);

  // Slideshow state (never auto-starts)
  const [isSlideshowPlaying, setIsSlideshowPlaying] = useState(false);
  const [slideshowIntervalMs, setSlideshowIntervalMs] =
    useState<SlideshowIntervalMs>(5000);
  const [slideFadeKey, setSlideFadeKey] = useState(0);

  // First-time-only hint
  const [showFirstTimeHint, setShowFirstTimeHint] = useState(false);

  // Reduced motion preference
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  // Settled zoom & image metrics (updated on gesture settle, NOT every touchmove frame)
  const [displayScale, setDisplayScale] = useState(1);
  const [maxZoomScale, setMaxZoomScale] = useState(DEFAULT_MAX_ZOOM_SCALE);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const [imageLoading, setImageLoading] = useState(true);
  const [imageError, setImageError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [highResReadyUrl, setHighResReadyUrl] = useState<string | null>(null);

  // Auto-hide protection flags
  const [isControlsFocused, setIsControlsFocused] = useState(false);
  const isPointerOverControlsRef = useRef(false);
  const autoHideTimerRef = useRef<number | null>(null);

  // Direct-DOM 60fps gesture transform state (refs + rAF)
  const transformRef = useRef({
    scale: 1,
    panX: 0,
    panY: 0,
    swipeX: 0,
    swipeY: 0,
  });
  const rafIdRef = useRef<number | null>(null);
  const transitionTimerRef = useRef<number | null>(null);

  // Refs mirroring latest layout metrics for gesture callbacks
  const stageSizeRef = useRef(stageSize);
  const naturalSizeRef = useRef(naturalSize);
  const rotationRef = useRef<ViewerRotationDeg>(0);
  const maxZoomRef = useRef(DEFAULT_MAX_ZOOM_SCALE);
  const totalSlidesRef = useRef(0);
  const reducedMotionRef = useRef(false);
  stageSizeRef.current = stageSize;
  naturalSizeRef.current = naturalSize;
  rotationRef.current = rotationDeg;
  maxZoomRef.current = maxZoomScale;
  totalSlidesRef.current = slides.length;
  reducedMotionRef.current = prefersReducedMotion;

  // Touch & mouse gesture state machine refs
  const touchModeRef = useRef<
    'none' | 'pan' | 'pinch' | 'pinch-cooldown' | 'swipe-x' | 'swipe-y'
  >('none');
  const touchStartRef = useRef({
    x: 0,
    y: 0,
    panX: 0,
    panY: 0,
    time: 0,
    moved: false,
  });
  const pinchStartRef = useRef({
    distance: 1,
    scale: 1,
    panX: 0,
    panY: 0,
    midX: 0,
    midY: 0,
  });
  const lastTouchEndMsRef = useRef(0);
  const lastTapRef = useRef({ time: 0, x: 0, y: 0 });
  const singleTapTimerRef = useRef<number | null>(null);

  const isMouseDraggingRef = useRef(false);
  const mouseDragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0, moved: false });

  const supportsNativeFullscreen =
    typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);
  const canLockOrientation = useMemo(() => supportsOrientationLockApi(), []);

  // Safe current slide resolution
  const safeSlideIndex =
    slides.length > 0 ? clampNumber(slideIndex, 0, slides.length - 1) : 0;
  const activeSlide = slides[safeSlideIndex] ?? null;
  const activeOption = activeSlide?.option ?? option;
  const activeImage = activeSlide?.image ?? null;
  const hasMultipleSlides = slides.length > 1;
  const isZoomed = displayScale > 1.05;

  // Detect prefers-reduced-motion
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  // Helper: flush transform directly to DOM node (no React re-render during gestures)
  const applyTransformDomNow = useCallback((animate: boolean) => {
    const layer = transformLayerRef.current;
    const { scale, panX, panY, swipeX, swipeY } = transformRef.current;

    if (layer) {
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
        transitionTimerRef.current = null;
      }

      if (animate && !reducedMotionRef.current) {
        layer.style.transition = 'transform 210ms cubic-bezier(0.22, 1, 0.36, 1)';
        transitionTimerRef.current = window.setTimeout(() => {
          if (transformLayerRef.current) {
            transformLayerRef.current.style.transition = '';
          }
          transitionTimerRef.current = null;
        }, 220);
      } else {
        layer.style.transition = '';
      }

      const tx = panX + swipeX;
      const ty = panY + swipeY;
      layer.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
    }

    if (containerRef.current) {
      if (swipeY > 0) {
        const opacity = Math.max(0.42, 1 - swipeY / 320);
        containerRef.current.style.opacity = opacity.toFixed(3);
      } else {
        containerRef.current.style.opacity = '1';
      }
    }
  }, []);

  const scheduleDomTransform = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = window.requestAnimationFrame(() => {
      rafIdRef.current = null;
      applyTransformDomNow(false);
    });
  }, [applyTransformDomNow]);

  // Compute current fitted artwork size inside stage
  const getCurrentFittedSize = useCallback(() => {
    const rect = stageRef.current?.getBoundingClientRect();
    const stageW = rect?.width || stageSizeRef.current.width || window.innerWidth;
    const stageH = rect?.height || stageSizeRef.current.height || window.innerHeight;
    return {
      stageW,
      stageH,
      rect: rect ?? { left: 0, top: 0, width: stageW, height: stageH },
      fitted: computeFittedArtworkSize({
        naturalWidth: naturalSizeRef.current.width,
        naturalHeight: naturalSizeRef.current.height,
        stageWidth: stageW,
        stageHeight: stageH,
        rotationDeg: rotationRef.current,
      }),
    };
  }, []);

  // Reset transform cleanly (used on slide change, double-tap reset, and viewer open)
  const resetTransform = useCallback(
    (animate: boolean) => {
      transformRef.current = {
        scale: 1,
        panX: 0,
        panY: 0,
        swipeX: 0,
        swipeY: 0,
      };
      applyTransformDomNow(animate);
      setDisplayScale(1);
    },
    [applyTransformDomNow]
  );

  const resetAllViewAdjustments = useCallback(
    (animate = true) => {
      setRotationDeg(0);
      rotationRef.current = 0;
      resetTransform(animate);
    },
    [resetTransform]
  );

  // Pause slideshow cleanly whenever user takes manual control
  const pauseSlideshow = useCallback(() => {
    setIsSlideshowPlaying(false);
  }, []);

  const dismissHint = useCallback(() => {
    setShowFirstTimeHint(false);
  }, []);

  // Safe exit from native fullscreen & orientation lock
  const exitFullscreenAndOrientationSafe = useCallback(() => {
    try {
      if (typeof screen !== 'undefined' && screen.orientation?.unlock) {
        screen.orientation.unlock();
      }
    } catch {
      // Orientation unlock is optional
    }
    setIsOrientationLocked(false);

    if (typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {
        // Ignore browser exit errors
      });
    }
    setIsNativeFullscreen(false);
    setIsImmersiveFallback(false);
  }, []);

  // Unified close handler (cleanly manages history state so mobile Back never double-pops)
  const closeViewer = useCallback(
    (fromPopState = false) => {
      setIsSlideshowPlaying(false);
      setIsMenuOpen(false);
      setIsInfoOpen(false);
      setOrientationNotice(null);
      exitFullscreenAndOrientationSafe();
      resetAllViewAdjustments(false);

      if (!fromPopState && pushedHistoryRef.current) {
        pushedHistoryRef.current = false;
        try {
          window.history.back();
        } catch {
          // Ignore if history API is restricted
        }
      } else {
        pushedHistoryRef.current = false;
      }

      onCloseRef.current();
    },
    [exitFullscreenAndOrientationSafe, resetAllViewAdjustments]
  );

  // Zoom to target scale anchored at optional client point
  const zoomToScale = useCallback(
    (
      targetScale: number,
      clientX?: number,
      clientY?: number,
      animate = true
    ) => {
      dismissHint();
      if (targetScale > 1.05) {
        pauseSlideshow();
      }
      const { rect, fitted } = getCurrentFittedSize();
      const next = computeZoomAtPoint({
        targetScale,
        maxScale: maxZoomRef.current,
        currentScale: transformRef.current.scale,
        currentPan: {
          x: transformRef.current.panX,
          y: transformRef.current.panY,
        },
        clientX,
        clientY,
        stageRect: rect,
        fittedWidth: fitted.width,
        fittedHeight: fitted.height,
      });

      transformRef.current = {
        scale: next.scale,
        panX: next.pan.x,
        panY: next.pan.y,
        swipeX: 0,
        swipeY: 0,
      };
      applyTransformDomNow(animate);
      setDisplayScale(Math.round(next.scale * 100) / 100);
    },
    [applyTransformDomNow, dismissHint, getCurrentFittedSize, pauseSlideshow]
  );

  const toggleDoubleTapZoom = useCallback(
    (clientX: number, clientY: number) => {
      dismissHint();
      if (transformRef.current.scale > 1.05) {
        resetTransform(true);
      } else {
        const target = Math.min(DOUBLE_TAP_ZOOM_SCALE, maxZoomRef.current);
        zoomToScale(target, clientX, clientY, true);
      }
    },
    [dismissHint, resetTransform, zoomToScale]
  );

  // Navigate to a specific slide index (resets zoom, pan & rotation)
  const goToSlide = useCallback(
    (nextIdx: number, manual = true) => {
      if (totalSlidesRef.current <= 1) return;
      if (manual) {
        pauseSlideshow();
        dismissHint();
      }
      const safeNext = clampNumber(nextIdx, 0, totalSlidesRef.current - 1);
      setSlideIndex(safeNext);
      setSlideFadeKey((k) => k + 1);
      setRotationDeg(0);
      rotationRef.current = 0;
      resetTransform(false);
    },
    [dismissHint, pauseSlideshow, resetTransform]
  );

  const handlePrevSlide = useCallback(
    (manual = true) => {
      if (totalSlidesRef.current <= 1) return;
      if (manual) {
        pauseSlideshow();
        dismissHint();
      }
      setSlideIndex((prev) =>
        stepSlideIndex(prev, -1, totalSlidesRef.current)
      );
      setSlideFadeKey((k) => k + 1);
      setRotationDeg(0);
      rotationRef.current = 0;
      resetTransform(false);
    },
    [dismissHint, pauseSlideshow, resetTransform]
  );

  const handleNextSlide = useCallback(
    (manual = true) => {
      if (totalSlidesRef.current <= 1) return;
      if (manual) {
        pauseSlideshow();
        dismissHint();
      }
      setSlideIndex((prev) =>
        stepSlideIndex(prev, 1, totalSlidesRef.current)
      );
      setSlideFadeKey((k) => k + 1);
      setRotationDeg(0);
      rotationRef.current = 0;
      resetTransform(false);
    },
    [dismissHint, pauseSlideshow, resetTransform]
  );

  // --- Session Initialization (ONLY on closed -> open transition so cross-option swiping never resets!) ---
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;

      // Capture focus & scroll position before locking
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      savedScrollYRef.current = window.scrollY;

      // Push lightweight history entry for Android/iOS/browser Back button
      try {
        const currentState =
          window.history.state && typeof window.history.state === 'object'
            ? window.history.state
            : {};
        window.history.pushState(
          { ...currentState, votelogoArtViewer: true },
          ''
        );
        pushedHistoryRef.current = true;
      } catch {
        pushedHistoryRef.current = false;
      }

      // Compute starting slide cleanly
      const startIdx = findInitialSlideIndex(
        slides,
        option?.optionId,
        initialImageIndex
      );
      setSlideIndex(startIdx);
      setSlideFadeKey((k) => k + 1);

      // Default to calm #080808 dark focus mode
      setBackdropTone('black');
      setRotationDeg(0);
      rotationRef.current = 0;
      setChromeVisible(true);
      setIsMenuOpen(false);
      setIsInfoOpen(false);
      setShowThumbnails(false);
      setIsSlideshowPlaying(false);
      setOrientationNotice(null);
      resetTransform(false);

      // Show brief 1-line gesture hint ONLY on very first open
      if (!readHintAlreadySeen()) {
        setShowFirstTimeHint(true);
        markHintSeen();
      } else {
        setShowFirstTimeHint(false);
      }

      // Move keyboard focus inside viewer dialog
      window.requestAnimationFrame(() => {
        closeButtonRef.current?.focus({ preventScroll: true });
      });
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      setIsSlideshowPlaying(false);
      setIsMenuOpen(false);
      setIsInfoOpen(false);
      exitFullscreenAndOrientationSafe();

      // Restore previous focus & exact scroll position
      const prevEl = previousFocusRef.current;
      const savedY = savedScrollYRef.current;
      previousFocusRef.current = null;
      window.requestAnimationFrame(() => {
        if (Math.abs(window.scrollY - savedY) > 2) {
          window.scrollTo({ top: savedY, behavior: 'auto' });
        }
        if (prevEl && document.contains(prevEl)) {
          prevEl.focus({ preventScroll: true });
        }
      });
    }
  }, [
    isOpen,
    slides,
    option?.optionId,
    initialImageIndex,
    resetTransform,
    exitFullscreenAndOrientationSafe,
  ]);

  // Keep parent informed when cross-option navigation changes the active option (for Voting buttons)
  const lastReportedOptionIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen || !activeSlide) {
      lastReportedOptionIdRef.current = null;
      return;
    }
    const nextOptionId = activeSlide.option.optionId;
    if (lastReportedOptionIdRef.current !== nextOptionId) {
      lastReportedOptionIdRef.current = nextOptionId;
      onActiveOptionChangeRef.current?.(nextOptionId);
    }
  }, [isOpen, activeSlide]);

  // Listen for browser Back button (popstate) while open
  useEffect(() => {
    if (!isOpen) return;
    const handlePopState = () => {
      if (pushedHistoryRef.current) {
        closeViewer(true);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isOpen, closeViewer]);

  // Body scroll lock while open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    const prevOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.overscrollBehavior = prevOverscroll;
    };
  }, [isOpen]);

  // Measure stage dimensions & recalculate pan clamping on resize / orientationchange
  useEffect(() => {
    if (!isOpen) return;

    const recalcStage = () => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect) return;
      setStageSize({ width: rect.width, height: rect.height });
      stageSizeRef.current = { width: rect.width, height: rect.height };

      const nextMax = computeMaxZoomScale(
        naturalSizeRef.current.width,
        naturalSizeRef.current.height,
        rect.width,
        rect.height
      );
      setMaxZoomScale(nextMax);
      maxZoomRef.current = nextMax;

      if (transformRef.current.scale > 1.01) {
        const clampedScale = clampNumber(
          transformRef.current.scale,
          MIN_ZOOM_SCALE,
          nextMax
        );
        const fitted = computeFittedArtworkSize({
          naturalWidth: naturalSizeRef.current.width,
          naturalHeight: naturalSizeRef.current.height,
          stageWidth: rect.width,
          stageHeight: rect.height,
          rotationDeg: rotationRef.current,
        });
        const clampedPan = clampPanOffset({
          panX: transformRef.current.panX,
          panY: transformRef.current.panY,
          scale: clampedScale,
          stageWidth: rect.width,
          stageHeight: rect.height,
          fittedWidth: fitted.width,
          fittedHeight: fitted.height,
        });
        transformRef.current.scale = clampedScale;
        transformRef.current.panX = clampedPan.x;
        transformRef.current.panY = clampedPan.y;
        applyTransformDomNow(false);
        setDisplayScale(Math.round(clampedScale * 100) / 100);
      }
    };

    recalcStage();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && stageRef.current) {
      ro = new ResizeObserver(recalcStage);
      ro.observe(stageRef.current);
    }

    const handleOrientation = () => {
      window.setTimeout(recalcStage, 120);
    };
    window.addEventListener('resize', recalcStage);
    window.addEventListener('orientationchange', handleOrientation);

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', recalcStage);
      window.removeEventListener('orientationchange', handleOrientation);
    };
  }, [isOpen, applyTransformDomNow]);

  // Sync native fullscreen status
  useEffect(() => {
    if (!isOpen) return;
    const handleFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsNativeFullscreen(active);
      if (!active) {
        try {
          screen.orientation?.unlock?.();
        } catch {
          // ignore
        }
        setIsOrientationLocked(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
    };
  }, [isOpen]);

  // Reset image load state when active slide changes
  const activeSecureUrl = activeImage?.secureUrl ?? '';
  useEffect(() => {
    if (!isOpen || !activeSecureUrl) return;
    setImageLoading(true);
    setImageError(false);
    setHighResReadyUrl(null);
    setNaturalSize({
      width: activeImage?.width ?? 0,
      height: activeImage?.height ?? 0,
    });
  }, [isOpen, activeSecureUrl, activeImage?.width, activeImage?.height, retryNonce]);

  // Seamless high-res Cloudinary upgrade when zoomed deeply (>= 2.2x)
  useEffect(() => {
    if (!isOpen || !activeSecureUrl || displayScale < HIGH_RES_UPGRADE_SCALE) {
      return;
    }
    const highResUrl = getOptimizedCloudinaryUrl(activeSecureUrl, 2400, 'good');
    if (highResReadyUrl === highResUrl) return;

    let cancelled = false;
    const loader = new Image();
    loader.decoding = 'async';
    loader.referrerPolicy = 'no-referrer';
    loader.onload = () => {
      if (!cancelled) {
        setHighResReadyUrl(highResUrl);
      }
    };
    loader.src = highResUrl;

    return () => {
      cancelled = true;
    };
  }, [isOpen, activeSecureUrl, displayScale, highResReadyUrl]);

  // Preload ONLY previous & next slide (never all project images)
  useEffect(() => {
    if (!isOpen || slides.length <= 1) return;
    const prevIdx = stepSlideIndex(safeSlideIndex, -1, slides.length);
    const nextIdx = stepSlideIndex(safeSlideIndex, 1, slides.length);
    const neighborIndices = prevIdx === nextIdx ? [nextIdx] : [nextIdx, prevIdx];

    for (const idx of neighborIndices) {
      const targetUrl = slides[idx]?.image?.secureUrl;
      if (!targetUrl) continue;
      const preloader = new Image();
      preloader.decoding = 'async';
      preloader.referrerPolicy = 'no-referrer';
      preloader.src = getOptimizedCloudinaryUrl(targetUrl, 1600, 'good');
    }
  }, [isOpen, slides, safeSlideIndex]);

  // Scroll active thumbnail into view when strip is open
  useEffect(() => {
    if (!isOpen || !showThumbnails || !activeThumbRef.current) return;
    activeThumbRef.current.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    });
  }, [isOpen, showThumbnails, safeSlideIndex, prefersReducedMotion]);

  // Auto-hide first-time gesture hint after 3.2s
  useEffect(() => {
    if (!isOpen || !showFirstTimeHint) return;
    const timer = window.setTimeout(() => setShowFirstTimeHint(false), 3200);
    return () => window.clearTimeout(timer);
  }, [isOpen, showFirstTimeHint]);

  // Focus Mode: auto-hide chrome after 3s inactivity (paused when menu/info/controls active)
  const scheduleAutoHide = useCallback(() => {
    if (autoHideTimerRef.current !== null) {
      window.clearTimeout(autoHideTimerRef.current);
      autoHideTimerRef.current = null;
    }
    if (
      !isOpen ||
      !chromeVisible ||
      isMenuOpen ||
      isInfoOpen ||
      isControlsFocused ||
      isPointerOverControlsRef.current
    ) {
      return;
    }
    autoHideTimerRef.current = window.setTimeout(() => {
      if (
        !isPointerOverControlsRef.current &&
        !isMenuOpen &&
        !isInfoOpen
      ) {
        setChromeVisible(false);
      }
    }, AUTO_HIDE_DELAY_MS);
  }, [isOpen, chromeVisible, isMenuOpen, isInfoOpen, isControlsFocused]);

  useEffect(() => {
    scheduleAutoHide();
    return () => {
      if (autoHideTimerRef.current !== null) {
        window.clearTimeout(autoHideTimerRef.current);
        autoHideTimerRef.current = null;
      }
    };
  }, [scheduleAutoHide, safeSlideIndex, displayScale, showThumbnails]);

  // Art Slideshow timer (auto-pauses on zoom/info/single-slide/close)
  useEffect(() => {
    if (
      !isOpen ||
      !isSlideshowPlaying ||
      slides.length <= 1 ||
      isInfoOpen ||
      isZoomed
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      handleNextSlide(false);
    }, slideshowIntervalMs);
    return () => window.clearInterval(timer);
  }, [
    isOpen,
    isSlideshowPlaying,
    slides.length,
    isInfoOpen,
    isZoomed,
    slideshowIntervalMs,
    handleNextSlide,
  ]);

  // Clean up rAF & tap timers on unmount
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
      }
      if (autoHideTimerRef.current !== null) {
        window.clearTimeout(autoHideTimerRef.current);
      }
    };
  }, []);

  // Fullscreen toggle (Native API + CSS Immersive Fallback)
  const handleToggleFullscreen = useCallback(async () => {
    dismissHint();
    setIsMenuOpen(false);

    if (supportsNativeFullscreen && containerRef.current) {
      try {
        if (!document.fullscreenElement) {
          await containerRef.current.requestFullscreen();
          setIsNativeFullscreen(true);
          setIsImmersiveFallback(false);
        } else {
          await document.exitFullscreen();
          setIsNativeFullscreen(false);
        }
        return;
      } catch {
        // Fall through to CSS immersive fullscreen fallback
      }
    }

    setIsImmersiveFallback((prev) => {
      const next = !prev;
      setChromeVisible(!next);
      return next;
    });
  }, [dismissHint, supportsNativeFullscreen]);

  // User-triggered Landscape Orientation Lock (graceful fallback if unsupported/blocked)
  const handleToggleLandscapeLock = useCallback(async () => {
    setOrientationNotice(null);
    if (!canLockOrientation) {
      setOrientationNotice(
        'Trình duyệt không hỗ trợ khóa hướng ngang. Bạn có thể xoay điện thoại hoặc dùng "Xoay ảnh 90°".'
      );
      return;
    }

    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
      unlock?: () => void;
    };

    if (isOrientationLocked) {
      try {
        orientation.unlock?.();
      } catch {
        // ignore
      }
      setIsOrientationLocked(false);
      return;
    }

    try {
      // Many mobile browsers require native fullscreen before allowing orientation lock
      if (
        supportsNativeFullscreen &&
        !document.fullscreenElement &&
        containerRef.current
      ) {
        try {
          await containerRef.current.requestFullscreen();
        } catch {
          // Still attempt lock even if fullscreen rejected
        }
      }
      await orientation.lock?.('landscape');
      setIsOrientationLocked(true);
    } catch {
      setOrientationNotice(
        'Trình duyệt không cho phép khóa hướng ngang. Hãy xoay điện thoại hoặc dùng "Xoay ảnh 90°".'
      );
    }
  }, [canLockOrientation, isOrientationLocked, supportsNativeFullscreen]);

  // Independent 90° image rotation (does not depend on device orientation lock)
  const handleRotate90 = useCallback(() => {
    dismissHint();
    pauseSlideshow();
    setRotationDeg((prev) => {
      const next = nextRotationDeg(prev);
      rotationRef.current = next;
      return next;
    });
    resetTransform(true);
  }, [dismissHint, pauseSlideshow, resetTransform]);

  // Keyboard shortcuts for desktop accessibility & power navigation
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (isMenuOpen) {
          setIsMenuOpen(false);
        } else if (isInfoOpen) {
          setIsInfoOpen(false);
        } else if (transformRef.current.scale > 1.05) {
          resetTransform(true);
        } else if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        } else if (isImmersiveFallback) {
          setIsImmersiveFallback(false);
          setChromeVisible(true);
        } else {
          closeViewer(false);
        }
      } else if (event.key === 'ArrowLeft' && totalSlidesRef.current > 1) {
        event.preventDefault();
        handlePrevSlide(true);
      } else if (event.key === 'ArrowRight' && totalSlidesRef.current > 1) {
        event.preventDefault();
        handleNextSlide(true);
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        zoomToScale(transformRef.current.scale + 0.5);
      } else if (event.key === '-') {
        event.preventDefault();
        zoomToScale(transformRef.current.scale - 0.5);
      } else if (event.key === '0') {
        event.preventDefault();
        resetAllViewAdjustments(true);
      } else if (event.key === 'i' || event.key === 'I') {
        event.preventDefault();
        setIsInfoOpen((prev) => {
          const next = !prev;
          if (next) {
            pauseSlideshow();
            setIsMenuOpen(false);
          }
          return next;
        });
      } else if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        void handleToggleFullscreen();
      } else if (event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        handleRotate90();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    isMenuOpen,
    isInfoOpen,
    isImmersiveFallback,
    closeViewer,
    handleNextSlide,
    handlePrevSlide,
    handleRotate90,
    handleToggleFullscreen,
    pauseSlideshow,
    resetAllViewAdjustments,
    resetTransform,
    zoomToScale,
  ]);

  // --- Touch Gesture Engine (Pinch, Pan, Double-Tap, Single-Tap, Swipe-X, Swipe-Down) ---
  const handleTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    // Close overflow menu when interacting with artwork stage
    if (isMenuOpen) {
      setIsMenuOpen(false);
    }

    if (event.touches.length === 2) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      const p1 = { x: event.touches[0].clientX, y: event.touches[0].clientY };
      const p2 = { x: event.touches[1].clientX, y: event.touches[1].clientY };
      const mid = getTouchMidpoint(p1, p2);

      touchModeRef.current = 'pinch';
      dismissHint();
      pauseSlideshow();

      pinchStartRef.current = {
        distance: Math.max(10, getTouchDistance(p1, p2)),
        scale: transformRef.current.scale,
        panX: transformRef.current.panX,
        panY: transformRef.current.panY,
        midX: mid.x,
        midY: mid.y,
      };
      return;
    }

    if (event.touches.length === 1) {
      const t = event.touches[0];
      touchModeRef.current = transformRef.current.scale > 1.05 ? 'pan' : 'none';
      touchStartRef.current = {
        x: t.clientX,
        y: t.clientY,
        panX: transformRef.current.panX,
        panY: transformRef.current.panY,
        time: Date.now(),
        moved: false,
      };
    }
  };

  const handleTouchMove = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (event.touches.length === 2 && touchModeRef.current === 'pinch') {
      const p1 = { x: event.touches[0].clientX, y: event.touches[0].clientY };
      const p2 = { x: event.touches[1].clientX, y: event.touches[1].clientY };
      const dist = getTouchDistance(p1, p2);
      const mid = getTouchMidpoint(p1, p2);

      const nextScale = clampNumber(
        pinchStartRef.current.scale * (dist / pinchStartRef.current.distance),
        MIN_ZOOM_SCALE,
        maxZoomRef.current
      );

      const { rect, fitted } = getCurrentFittedSize();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const ratio = nextScale / Math.max(1, pinchStartRef.current.scale);
      const startOffsetX = pinchStartRef.current.midX - centerX;
      const startOffsetY = pinchStartRef.current.midY - centerY;

      const rawX =
        pinchStartRef.current.panX * ratio -
        startOffsetX * (ratio - 1) +
        (mid.x - pinchStartRef.current.midX);
      const rawY =
        pinchStartRef.current.panY * ratio -
        startOffsetY * (ratio - 1) +
        (mid.y - pinchStartRef.current.midY);

      const clampedPan = clampPanOffset({
        panX: rawX,
        panY: rawY,
        scale: nextScale,
        stageWidth: rect.width,
        stageHeight: rect.height,
        fittedWidth: fitted.width,
        fittedHeight: fitted.height,
      });

      transformRef.current = {
        scale: nextScale,
        panX: clampedPan.x,
        panY: clampedPan.y,
        swipeX: 0,
        swipeY: 0,
      };
      scheduleDomTransform();
      return;
    }

    if (event.touches.length !== 1 || touchModeRef.current === 'pinch-cooldown') {
      return;
    }

    const t = event.touches[0];
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;

    if (Math.hypot(dx, dy) > 10) {
      touchStartRef.current.moved = true;
    }

    // While zoomed: ALWAYS pan (never swipe-switch or swipe-dismiss)
    if (touchModeRef.current === 'pan' || transformRef.current.scale > 1.05) {
      touchModeRef.current = 'pan';
      pauseSlideshow();
      const { stageW, stageH, fitted } = getCurrentFittedSize();
      const clampedPan = clampPanOffset({
        panX: touchStartRef.current.panX + dx,
        panY: touchStartRef.current.panY + dy,
        scale: transformRef.current.scale,
        stageWidth: stageW,
        stageHeight: stageH,
        fittedWidth: fitted.width,
        fittedHeight: fitted.height,
      });
      transformRef.current.panX = clampedPan.x;
      transformRef.current.panY = clampedPan.y;
      transformRef.current.swipeX = 0;
      transformRef.current.swipeY = 0;
      scheduleDomTransform();
      return;
    }

    // At 1x scale: lock cleanly to horizontal swipe-switch or downward swipe-dismiss
    if (touchModeRef.current === 'none' && touchStartRef.current.moved) {
      if (Math.abs(dx) > Math.abs(dy) * 1.2 && totalSlidesRef.current > 1) {
        touchModeRef.current = 'swipe-x';
        pauseSlideshow();
        dismissHint();
      } else if (dy > 12 && Math.abs(dy) > Math.abs(dx) * 1.25) {
        touchModeRef.current = 'swipe-y';
        pauseSlideshow();
        dismissHint();
      }
    }

    if (touchModeRef.current === 'swipe-x') {
      transformRef.current.swipeX = dx;
      transformRef.current.swipeY = 0;
      scheduleDomTransform();
    } else if (touchModeRef.current === 'swipe-y') {
      transformRef.current.swipeX = 0;
      transformRef.current.swipeY = Math.max(0, dy);
      scheduleDomTransform();
    }
  };

  const handleTouchEnd = (event: ReactTouchEvent<HTMLDivElement>) => {
    lastTouchEndMsRef.current = Date.now();

    if (touchModeRef.current === 'pinch') {
      if (event.touches.length === 1) {
        // Smooth handoff from 2-finger pinch to 1-finger pan if still zoomed
        if (transformRef.current.scale > 1.05) {
          const remaining = event.touches[0];
          touchModeRef.current = 'pan';
          touchStartRef.current = {
            x: remaining.clientX,
            y: remaining.clientY,
            panX: transformRef.current.panX,
            panY: transformRef.current.panY,
            time: Date.now(),
            moved: true,
          };
        } else {
          touchModeRef.current = 'pinch-cooldown';
          resetTransform(true);
        }
        return;
      }

      touchModeRef.current = 'none';
      if (transformRef.current.scale <= 1.05) {
        resetTransform(true);
      } else {
        setDisplayScale(Math.round(transformRef.current.scale * 100) / 100);
      }
      return;
    }

    if (touchModeRef.current === 'pinch-cooldown') {
      if (event.touches.length === 0) {
        touchModeRef.current = 'none';
      }
      return;
    }

    const mode = touchModeRef.current;
    touchModeRef.current = 'none';
    const elapsedMs = Math.max(16, Date.now() - touchStartRef.current.time);

    if (mode === 'swipe-x') {
      const offsetX = transformRef.current.swipeX;
      const velocityX = Math.abs(offsetX) / elapsedMs;
      transformRef.current.swipeX = 0;
      transformRef.current.swipeY = 0;

      if (
        offsetX <= -SWIPE_SWITCH_THRESHOLD_PX ||
        (offsetX <= -28 && velocityX >= FAST_FLICK_VELOCITY_X)
      ) {
        handleNextSlide(true);
      } else if (
        offsetX >= SWIPE_SWITCH_THRESHOLD_PX ||
        (offsetX >= 28 && velocityX >= FAST_FLICK_VELOCITY_X)
      ) {
        handlePrevSlide(true);
      } else {
        applyTransformDomNow(true);
      }
      return;
    }

    if (mode === 'swipe-y') {
      const offsetY = transformRef.current.swipeY;
      const velocityY = offsetY / elapsedMs;
      transformRef.current.swipeX = 0;
      transformRef.current.swipeY = 0;

      if (
        offsetY >= SWIPE_DISMISS_THRESHOLD_PX ||
        (offsetY >= 48 && velocityY >= FAST_FLICK_VELOCITY_Y)
      ) {
        closeViewer(false);
      } else {
        applyTransformDomNow(true);
      }
      return;
    }

    if (mode === 'pan') {
      if (transformRef.current.scale <= 1.05) {
        resetTransform(true);
      } else {
        setDisplayScale(Math.round(transformRef.current.scale * 100) / 100);
      }
      return;
    }

    // Pure tap: distinguish Double-Tap vs Single-Tap cleanly
    if (!touchStartRef.current.moved && event.changedTouches.length === 1) {
      const tap = event.changedTouches[0];
      const now = Date.now();
      const prev = lastTapRef.current;
      const isDoubleTap =
        now - prev.time < DOUBLE_TAP_DELAY_MS &&
        Math.hypot(tap.clientX - prev.x, tap.clientY - prev.y) <
          DOUBLE_TAP_MAX_DIST_PX;

      if (isDoubleTap) {
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastTapRef.current = { time: 0, x: 0, y: 0 };
        toggleDoubleTapZoom(tap.clientX, tap.clientY);
      } else {
        lastTapRef.current = { time: now, x: tap.clientX, y: tap.clientY };
        if (singleTapTimerRef.current !== null) {
          window.clearTimeout(singleTapTimerRef.current);
        }
        singleTapTimerRef.current = window.setTimeout(() => {
          singleTapTimerRef.current = null;
          dismissHint();
          if (isInfoOpen) {
            setIsInfoOpen(false);
          } else {
            setChromeVisible((visible) => !visible);
          }
        }, DOUBLE_TAP_DELAY_MS);
      }
    }
  };

  // --- Desktop Mouse Handlers (Click-Toggle Chrome, Double-Click Zoom, Drag Pan, Wheel Zoom) ---
  const handleMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (Date.now() - lastTouchEndMsRef.current < 500) return;
    if (event.button !== 0) return;
    if (isMenuOpen) {
      setIsMenuOpen(false);
    }
    if (transformRef.current.scale <= 1.05) return;

    event.preventDefault();
    isMouseDraggingRef.current = true;
    pauseSlideshow();
    mouseDragStartRef.current = {
      x: event.clientX,
      y: event.clientY,
      panX: transformRef.current.panX,
      panY: transformRef.current.panY,
      moved: false,
    };
  };

  const handleMouseMove = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!isMouseDraggingRef.current) return;
    const dx = event.clientX - mouseDragStartRef.current.x;
    const dy = event.clientY - mouseDragStartRef.current.y;
    if (Math.hypot(dx, dy) > 4) {
      mouseDragStartRef.current.moved = true;
    }

    const { stageW, stageH, fitted } = getCurrentFittedSize();
    const clampedPan = clampPanOffset({
      panX: mouseDragStartRef.current.panX + dx,
      panY: mouseDragStartRef.current.panY + dy,
      scale: transformRef.current.scale,
      stageWidth: stageW,
      stageHeight: stageH,
      fittedWidth: fitted.width,
      fittedHeight: fitted.height,
    });
    transformRef.current.panX = clampedPan.x;
    transformRef.current.panY = clampedPan.y;
    scheduleDomTransform();
  };

  const handleMouseUp = () => {
    isMouseDraggingRef.current = false;
  };

  const handleStageClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (Date.now() - lastTouchEndMsRef.current < 500) return;
    if (mouseDragStartRef.current.moved) {
      mouseDragStartRef.current.moved = false;
      return;
    }
    // Single click on desktop toggles focus mode chrome (delayed slightly so double-click cancels it)
    if (event.detail === 1) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
      singleTapTimerRef.current = window.setTimeout(() => {
        singleTapTimerRef.current = null;
        dismissHint();
        if (isMenuOpen) {
          setIsMenuOpen(false);
        } else if (isInfoOpen) {
          setIsInfoOpen(false);
        } else {
          setChromeVisible((visible) => !visible);
        }
      }, 220);
    }
  };

  const handleDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (Date.now() - lastTouchEndMsRef.current < 500) return;
    if (singleTapTimerRef.current !== null) {
      window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
    toggleDoubleTapZoom(event.clientX, event.clientY);
  };

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const delta = event.deltaY < 0 ? 0.35 : -0.35;
    zoomToScale(
      transformRef.current.scale + delta,
      event.clientX,
      event.clientY,
      false
    );
  };

  if (!isOpen || !activeSlide || !activeOption || !activeImage) {
    return null;
  }

  const backdropMeta = VIEWER_BACKDROP_MAP[backdropTone];
  const isQuarterRotated = rotationDeg === 90 || rotationDeg === 270;
  const isFullscreenActive = isNativeFullscreen || isImmersiveFallback;
  const hasViewAdjustments = displayScale > 1.05 || rotationDeg !== 0;

  // Determine optimal image URL (upgrades to 2400px seamlessly once preloaded at deep zoom)
  const standardSrc = getOptimizedCloudinaryUrl(
    activeImage.secureUrl,
    1600,
    'good'
  );
  const standardSrcSet = getCloudinaryResponsiveSrcSet(
    activeImage.secureUrl,
    [960, 1400, 1800],
    'good'
  );
  const resolvedSrc =
    highResReadyUrl && displayScale >= HIGH_RES_UPGRADE_SCALE
      ? highResReadyUrl
      : standardSrc;
  const retrySuffixSrc =
    retryNonce > 0
      ? `${resolvedSrc}${resolvedSrc.includes('?') ? '&' : '?'}retry=${retryNonce}`
      : resolvedSrc;

  // Frame sizing for independent 90°/270° rotation so wide logos fill tall phones cleanly
  const stagePadX = isFullscreenActive ? 12 : 20;
  const stagePadY = isFullscreenActive ? 16 : 24;
  const availW = Math.max(200, (stageSize.width || window.innerWidth) - stagePadX);
  const availH = Math.max(
    200,
    (stageSize.height || window.innerHeight) - stagePadY
  );
  const frameBoxStyle = isQuarterRotated
    ? {
        width: `${Math.round(availH)}px`,
        height: `${Math.round(availW)}px`,
        transform: `rotate(${rotationDeg}deg)`,
      }
    : {
        width: `${Math.round(availW)}px`,
        height: `${Math.round(availH)}px`,
        transform: rotationDeg === 180 ? 'rotate(180deg)' : undefined,
      };

  const controlSurfaceProps = {
    onMouseEnter: () => {
      isPointerOverControlsRef.current = true;
      if (autoHideTimerRef.current !== null) {
        window.clearTimeout(autoHideTimerRef.current);
        autoHideTimerRef.current = null;
      }
    },
    onMouseLeave: () => {
      isPointerOverControlsRef.current = false;
      scheduleAutoHide();
    },
    onFocusCapture: () => {
      setIsControlsFocused(true);
    },
    onBlurCapture: () => {
      setIsControlsFocused(false);
    },
  };

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Trình thưởng lãm tác phẩm — Phương án ${activeOption.code}`}
      className={[
        'fixed inset-0 z-50 h-[100dvh] w-screen overflow-hidden flex flex-col select-none',
        prefersReducedMotion ? '' : 'transition-colors duration-200',
      ].join(' ')}
      style={{ backgroundColor: backdropMeta.bgHex }}
    >
      {/* Floating Top Bar — Minimal Focus Chrome */}
      <header
        {...controlSurfaceProps}
        className={[
          'absolute top-0 left-0 right-0 z-30',
          prefersReducedMotion ? '' : 'transition-all duration-200',
          chromeVisible
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 -translate-y-full pointer-events-none',
        ].join(' ')}
      >
        <div className="flex items-center justify-between gap-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 bg-[#121212]/88 backdrop-blur-md border-b border-white/10 text-white">
          {/* Left: Close + Compact Option Label & Counter */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              ref={closeButtonRef}
              type="button"
              onClick={() => closeViewer(false)}
              aria-label="Đóng trình xem ảnh"
              title="Đóng (Esc)"
              className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 text-white inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="min-w-0">
              <div className="text-sm sm:text-[15px] font-semibold tracking-tight text-white truncate">
                Phương án {activeOption.code}
                {activeOption.conceptName ? ` · ${activeOption.conceptName}` : ''}
              </div>
              <div className="flex items-center gap-2 text-[11px] sm:text-xs text-white/70 tabular-nums">
                {hasMultipleSlides ? (
                  <button
                    type="button"
                    onClick={() => setShowThumbnails((prev) => !prev)}
                    aria-label={
                      showThumbnails ? 'Ẩn dải ảnh nhỏ' : 'Hiện dải ảnh nhỏ'
                    }
                    title="Bấm để ẩn hoặc hiện dải ảnh nhỏ"
                    className="inline-flex items-center gap-1 hover:text-white cursor-pointer transition-colors"
                  >
                    <span>
                      {safeSlideIndex + 1} / {slides.length}
                    </span>
                    {activeSlide.optionImageCount > 1 && (
                      <span className="text-white/45">
                        (biến thể {activeSlide.imageIndexInOption + 1}/
                        {activeSlide.optionImageCount})
                      </span>
                    )}
                  </button>
                ) : (
                  <span>1 / 1</span>
                )}
                {isZoomed && (
                  <span className="text-white/90 font-medium">
                    · {Math.round(displayScale * 100)}%
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right: Slideshow Active Indicator (only when playing) + Fullscreen + Overflow Menu */}
          <div className="flex items-center gap-1.5 shrink-0">
            {isSlideshowPlaying && (
              <button
                type="button"
                onClick={pauseSlideshow}
                aria-label="Tạm dừng trình chiếu"
                title="Tạm dừng trình chiếu"
                className="min-h-[44px] px-3 rounded-xl bg-white/15 hover:bg-white/25 text-white inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-colors"
              >
                <Pause className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Đang chiếu</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleToggleFullscreen()}
              aria-label={
                isFullscreenActive ? 'Thoát toàn màn hình' : 'Xem toàn màn hình'
              }
              title={
                isFullscreenActive ? 'Thoát toàn màn hình (F)' : 'Toàn màn hình (F)'
              }
              className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 text-white inline-flex items-center justify-center cursor-pointer transition-colors"
            >
              {isFullscreenActive ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setOrientationNotice(null);
                setIsMenuOpen((prev) => !prev);
              }}
              aria-label="Tùy chọn hiển thị"
              aria-expanded={isMenuOpen}
              aria-haspopup="menu"
              title="Tùy chọn hiển thị"
              className={[
                'min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center cursor-pointer transition-colors',
                isMenuOpen
                  ? 'bg-white text-[#121212]'
                  : 'bg-white/10 hover:bg-white/20 text-white',
              ].join(' ')}
            >
              <MoreHorizontal className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Overflow Options Menu (...) — Neutral, Minimal, Zero Clutter */}
      {isMenuOpen && chromeVisible && (
        <div
          {...controlSurfaceProps}
          role="menu"
          aria-label="Tùy chọn trình xem ảnh"
          className="absolute right-[max(0.75rem,env(safe-area-inset-right))] top-[calc(max(0.625rem,env(safe-area-inset-top))+3.5rem)] z-40 w-[min(18.5rem,calc(100vw-1.5rem))] rounded-2xl bg-[#161616]/96 backdrop-blur-xl border border-white/12 text-white shadow-2xl p-2 space-y-1.5"
        >
          {/* Background Tone Selector: Black / Neutral Gray / White */}
          <div className="px-2.5 py-2">
            <div className="text-[11px] font-medium text-white/55 mb-2">
              Nền xem tác phẩm
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {VIEWER_BACKDROP_OPTIONS.map((item) => {
                const active = backdropTone === item.tone;
                return (
                  <button
                    key={item.tone}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    onClick={() => setBackdropTone(item.tone)}
                    className={[
                      'min-h-[44px] px-2 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors',
                      active
                        ? 'bg-white/18 border-white/70 text-white'
                        : 'bg-white/5 border-white/10 text-white/75 hover:bg-white/10 hover:text-white',
                    ].join(' ')}
                  >
                    <span
                      aria-hidden="true"
                      className={`w-3 h-3 rounded-full border shrink-0 ${item.swatchClass}`}
                    />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="h-px bg-white/10 mx-1.5" />

          {/* Rotate 90° & Optional Landscape Lock & Reset */}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              handleRotate90();
              setIsMenuOpen(false);
            }}
            className="w-full min-h-[44px] px-3 rounded-xl hover:bg-white/10 text-sm text-white flex items-center justify-between gap-2 cursor-pointer transition-colors"
          >
            <span className="inline-flex items-center gap-2.5">
              <RotateCw className="w-4 h-4 text-white/75" />
              <span>Xoay ảnh 90°</span>
            </span>
            <span className="text-xs text-white/55 tabular-nums">
              {rotationDeg}°
            </span>
          </button>

          {canLockOrientation && (
            <button
              type="button"
              role="menuitem"
              onClick={() => void handleToggleLandscapeLock()}
              className="w-full min-h-[44px] px-3 rounded-xl hover:bg-white/10 text-sm text-white flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-2.5">
                <Smartphone className="w-4 h-4 text-white/75" />
                <span>
                  {isOrientationLocked
                    ? 'Mở khóa xoay màn hình'
                    : 'Khóa hướng ngang'}
                </span>
              </span>
              {isOrientationLocked && (
                <Check className="w-4 h-4 text-white/90" />
              )}
            </button>
          )}

          {orientationNotice && (
            <p className="px-3 py-1.5 text-[11px] leading-relaxed text-white/70 bg-white/6 rounded-lg mx-1">
              {orientationNotice}
            </p>
          )}

          {hasViewAdjustments && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                resetAllViewAdjustments(true);
                setIsMenuOpen(false);
              }}
              className="w-full min-h-[44px] px-3 rounded-xl hover:bg-white/10 text-sm text-white flex items-center gap-2.5 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-4 h-4 text-white/75" />
              <span>Đặt lại góc nhìn</span>
            </button>
          )}

          <div className="h-px bg-white/10 mx-1.5" />

          {/* Slideshow Controls (only when multiple images) */}
          {hasMultipleSlides && (
            <div className="px-2.5 py-1.5 space-y-2">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  if (isSlideshowPlaying) {
                    pauseSlideshow();
                  } else {
                    setIsInfoOpen(false);
                    resetTransform(true);
                    setIsSlideshowPlaying(true);
                    setIsMenuOpen(false);
                  }
                }}
                className="w-full min-h-[44px] px-2.5 rounded-xl bg-white/8 hover:bg-white/15 text-sm text-white flex items-center justify-between gap-2 cursor-pointer transition-colors"
              >
                <span className="inline-flex items-center gap-2.5">
                  {isSlideshowPlaying ? (
                    <Pause className="w-4 h-4 text-white/85" />
                  ) : (
                    <Play className="w-4 h-4 text-white/85" />
                  )}
                  <span>
                    {isSlideshowPlaying
                      ? 'Tạm dừng trình chiếu'
                      : 'Trình chiếu tác phẩm'}
                  </span>
                </span>
                <span className="text-xs text-white/55 tabular-nums">
                  {slideshowIntervalMs / 1000}s
                </span>
              </button>

              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-[11px] text-white/55">Tốc độ chuyển</span>
                <div className="inline-flex items-center gap-1">
                  {([5000, 10000] as SlideshowIntervalMs[]).map((ms) => {
                    const active = slideshowIntervalMs === ms;
                    return (
                      <button
                        key={ms}
                        type="button"
                        onClick={() => setSlideshowIntervalMs(ms)}
                        className={[
                          'min-w-[48px] min-h-[36px] px-2.5 rounded-lg text-xs font-medium tabular-nums cursor-pointer transition-colors',
                          active
                            ? 'bg-white text-[#121212]'
                            : 'bg-white/8 text-white/75 hover:bg-white/15 hover:text-white',
                        ].join(' ')}
                      >
                        {ms / 1000} giây
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {hasMultipleSlides && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setShowThumbnails((prev) => !prev);
                setIsMenuOpen(false);
              }}
              className="w-full min-h-[44px] px-3 rounded-xl hover:bg-white/10 text-sm text-white flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-2.5">
                <Images className="w-4 h-4 text-white/75" />
                <span>
                  {showThumbnails ? 'Ẩn dải ảnh nhỏ' : 'Hiện dải ảnh nhỏ'}
                </span>
              </span>
            </button>
          )}

          {/* Artwork Info Sheet Toggle */}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              pauseSlideshow();
              setIsMenuOpen(false);
              setIsInfoOpen((prev) => !prev);
            }}
            className="w-full min-h-[44px] px-3 rounded-xl hover:bg-white/10 text-sm text-white flex items-center justify-between gap-2 cursor-pointer transition-colors"
          >
            <span className="inline-flex items-center gap-2.5">
              <Info className="w-4 h-4 text-white/75" />
              <span>Thông tin tác phẩm</span>
            </span>
          </button>
        </div>
      )}

      {/* Discreet Corner Exit Button when Chrome is Hidden (Focus Mode Safety Hatch) */}
      {!chromeVisible && (
        <div className="absolute top-[max(0.625rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] z-30 flex items-center gap-2">
          {isImmersiveFallback && (
            <button
              type="button"
              onClick={() => {
                setIsImmersiveFallback(false);
                setChromeVisible(true);
              }}
              aria-label="Thoát chế độ toàn màn hình"
              title="Thoát toàn màn hình"
              className="min-w-[44px] min-h-[44px] rounded-full bg-[#121212]/65 hover:bg-[#121212]/90 backdrop-blur-md border border-white/15 text-white/80 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => closeViewer(false)}
            aria-label="Đóng trình xem ảnh"
            title="Đóng"
            className="min-w-[44px] min-h-[44px] rounded-full bg-[#121212]/65 hover:bg-[#121212]/90 backdrop-blur-md border border-white/15 text-white/80 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Main Image-First Interactive Stage (touch gestures handled ONLY inside stage) */}
      <main
        ref={stageRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onClick={handleStageClick}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        className={[
          'flex-1 min-h-0 relative flex items-center justify-center overflow-hidden touch-none',
          isZoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in',
        ].join(' ')}
      >
        {/* Previous / Next Navigation Arrows (hidden when 1 slide, zoomed, or chrome hidden) */}
        {hasMultipleSlides && chromeVisible && !isZoomed && (
          <>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                handlePrevSlide(true);
              }}
              aria-label="Ảnh trước"
              title="Ảnh trước (←)"
              className="absolute left-[max(0.75rem,env(safe-area-inset-left))] z-20 min-w-[44px] min-h-[44px] rounded-full bg-[#121212]/72 hover:bg-[#121212]/95 border border-white/15 text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                handleNextSlide(true);
              }}
              aria-label="Ảnh tiếp theo"
              title="Ảnh tiếp theo (→)"
              className="absolute right-[max(0.75rem,env(safe-area-inset-right))] z-20 min-w-[44px] min-h-[44px] rounded-full bg-[#121212]/72 hover:bg-[#121212]/95 border border-white/15 text-white flex items-center justify-center cursor-pointer transition-colors"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </>
        )}

        {/* Loading Indicator (subtle, non-intrusive) */}
        {imageLoading && !imageError && (
          <div
            role="status"
            aria-label="Đang tải ảnh tác phẩm"
            className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
          >
            <div
              className={[
                'w-8 h-8 rounded-full border-2 border-t-transparent animate-spin',
                backdropMeta.isLightCanvas
                  ? 'border-[#121212]/35'
                  : 'border-white/45',
              ].join(' ')}
            />
          </div>
        )}

        {/* Image Load Error State with Retry Button */}
        {imageError && (
          <div
            onClick={(event) => event.stopPropagation()}
            className="z-20 max-w-xs mx-4 px-5 py-4 rounded-2xl bg-[#161616]/92 border border-white/15 text-center text-white space-y-3"
          >
            <p className="text-sm text-white/85">
              Không thể tải ảnh này. Vui lòng kiểm tra kết nối và thử lại.
            </p>
            <button
              type="button"
              onClick={() => {
                setImageError(false);
                setImageLoading(true);
                setRetryNonce((n) => n + 1);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-white text-[#121212] hover:bg-white/90 text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Thử lại</span>
            </button>
          </div>
        )}

        {/* Direct-DOM 60fps Gesture Transform Layer */}
        {!imageError && (
          <div
            ref={transformLayerRef}
            className="flex items-center justify-center will-change-transform"
          >
            <div
              key={slideFadeKey}
              style={frameBoxStyle}
              className={[
                'flex items-center justify-center',
                prefersReducedMotion ? '' : 'transition-opacity duration-300',
              ].join(' ')}
            >
              <img
                src={retrySuffixSrc}
                srcSet={
                  highResReadyUrl && displayScale >= HIGH_RES_UPGRADE_SCALE
                    ? undefined
                    : standardSrcSet
                }
                sizes={isQuarterRotated ? '100vh' : '100vw'}
                alt={
                  activeImage.caption ||
                  `Phương án ${activeOption.code} — Ảnh ${
                    activeSlide.imageIndexInOption + 1
                  }`
                }
                fetchPriority="high"
                decoding="async"
                draggable={false}
                referrerPolicy="no-referrer"
                onLoad={(event) => {
                  const el = event.currentTarget;
                  const nw = el.naturalWidth || activeImage.width || 0;
                  const nh = el.naturalHeight || activeImage.height || 0;
                  setNaturalSize({ width: nw, height: nh });
                  naturalSizeRef.current = { width: nw, height: nh };
                  const rect = stageRef.current?.getBoundingClientRect();
                  const nextMax = computeMaxZoomScale(
                    nw,
                    nh,
                    rect?.width || window.innerWidth,
                    rect?.height || window.innerHeight
                  );
                  setMaxZoomScale(nextMax);
                  maxZoomRef.current = nextMax;
                  setImageLoading(false);
                  setImageError(false);
                }}
                onError={() => {
                  setImageLoading(false);
                  setImageError(true);
                }}
                className={[
                  'max-w-full max-h-full w-auto h-auto object-contain pointer-events-none select-none',
                  imageLoading ? 'opacity-0' : 'opacity-100',
                  prefersReducedMotion ? '' : 'transition-opacity duration-200',
                ].join(' ')}
              />
            </div>
          </div>
        )}

        {/* First-Time-Only Minimal Gesture Hint (shown once per browser via localStorage) */}
        {showFirstTimeHint && chromeVisible && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-[calc(max(0.625rem,env(safe-area-inset-top))+4rem)] left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full bg-[#121212]/82 backdrop-blur-md border border-white/12 text-[11px] sm:text-xs text-white/85 whitespace-nowrap"
          >
            Chạm để ẩn thanh công cụ · Chạm 2 lần để phóng to
          </div>
        )}
      </main>

      {/* Artwork Information Bottom Sheet (mobile) / Side Panel (desktop) — Closed by Default */}
      {isInfoOpen && (
        <aside
          {...controlSurfaceProps}
          role="region"
          aria-label="Thông tin tác phẩm"
          className="absolute inset-x-0 bottom-0 sm:inset-x-auto sm:top-[calc(max(0.625rem,env(safe-area-inset-top))+3.75rem)] sm:right-[max(0.75rem,env(safe-area-inset-right))] sm:bottom-[max(1rem,env(safe-area-inset-bottom))] sm:w-96 z-40 max-h-[68dvh] sm:max-h-none rounded-t-2xl sm:rounded-2xl bg-[#161616]/96 backdrop-blur-xl border-t sm:border border-white/12 text-white shadow-2xl flex flex-col overflow-hidden"
        >
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10">
            <div className="min-w-0">
              <div className="text-xs font-medium text-white/55">
                Phương án {activeOption.code}
              </div>
              <h3 className="text-sm sm:text-base font-semibold text-white truncate">
                {activeOption.conceptName || `Phương án ${activeOption.code}`}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setIsInfoOpen(false)}
              aria-label="Đóng thông tin tác phẩm"
              title="Đóng thông tin"
              className="min-w-[44px] min-h-[44px] rounded-xl bg-white/8 hover:bg-white/18 text-white inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-4 pt-3.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] overflow-y-auto space-y-4 text-sm">
            {activeImage.caption && (
              <div className="space-y-1">
                <div className="text-[11px] font-medium uppercase tracking-wider text-white/45">
                  Chú thích ảnh hiện tại
                </div>
                <p className="text-white/90 leading-relaxed">
                  {activeImage.caption}
                </p>
              </div>
            )}

            <div className="space-y-1">
              <div className="text-[11px] font-medium uppercase tracking-wider text-white/45">
                Ý tưởng thiết kế
              </div>
              {activeOption.description ? (
                <p className="text-white/80 leading-relaxed whitespace-pre-wrap">
                  {activeOption.description}
                </p>
              ) : (
                <p className="text-white/50 italic">
                  Phương án này chưa có mô tả ý tưởng chi tiết.
                </p>
              )}
            </div>
          </div>
        </aside>
      )}

      {/* Floating Bottom Bar — Compact Zoom, Optional Thumbnail Strip, and Voting Actions (open rounds only) */}
      <footer
        {...controlSurfaceProps}
        className={[
          'absolute bottom-0 left-0 right-0 z-30',
          prefersReducedMotion ? '' : 'transition-all duration-200',
          chromeVisible && !isInfoOpen
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 translate-y-full pointer-events-none',
        ].join(' ')}
      >
        <div className="pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-[#121212]/88 backdrop-blur-md border-t border-white/10 text-white space-y-2">
          {/* Toggleable Compact Thumbnail Strip (hidden when 1 slide or toggled off) */}
          {hasMultipleSlides && showThumbnails && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 max-w-5xl mx-auto">
              {slides.map((slide, idx) => {
                const isActive = idx === safeSlideIndex;
                return (
                  <button
                    key={slide.slideId}
                    ref={isActive ? activeThumbRef : null}
                    type="button"
                    onClick={() => goToSlide(idx, true)}
                    aria-label={`Phương án ${slide.option.code} — Ảnh ${
                      slide.imageIndexInOption + 1
                    }`}
                    title={`Phương án ${slide.option.code}${
                      slide.image.caption ? `: ${slide.image.caption}` : ''
                    }`}
                    className={[
                      'relative min-w-[48px] h-11 rounded-lg border-2 p-1 bg-[#FFFFFF] flex items-center justify-center shrink-0 overflow-hidden cursor-pointer transition-opacity',
                      isActive
                        ? 'border-white opacity-100'
                        : 'border-white/25 opacity-60 hover:opacity-95',
                    ].join(' ')}
                  >
                    <img
                      src={getCloudinaryThumbnailUrl(
                        slide.image.secureUrl,
                        140,
                        'eco'
                      )}
                      alt={`Phương án ${slide.option.code}`}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="max-w-full max-h-full object-contain"
                    />
                    {slide.isFirstInOption && (
                      <span className="absolute top-0.5 left-0.5 px-1 rounded bg-[#121212]/85 text-[9px] font-semibold text-white leading-tight">
                        {slide.option.code}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Primary Compact Controls Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 max-w-5xl mx-auto">
            {/* Accessible Zoom Controls (- / % / +) */}
            <div className="inline-flex items-center gap-1 rounded-xl bg-white/10 p-0.5 shrink-0">
              <button
                type="button"
                disabled={displayScale <= MIN_ZOOM_SCALE}
                onClick={() => zoomToScale(transformRef.current.scale - 0.5)}
                aria-label="Thu nhỏ"
                title="Thu nhỏ (-)"
                className="min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-white hover:bg-white/15 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => resetAllViewAdjustments(true)}
                aria-label="Đặt lại tỷ lệ gốc 100%"
                title="Đặt lại tỷ lệ gốc (0)"
                className="min-w-[52px] min-h-[44px] px-1.5 rounded-lg text-xs font-medium tabular-nums text-white hover:bg-white/15 cursor-pointer transition-colors"
              >
                {Math.round(displayScale * 100)}%
              </button>
              <button
                type="button"
                disabled={displayScale >= maxZoomScale}
                onClick={() => zoomToScale(transformRef.current.scale + 0.5)}
                aria-label="Phóng to"
                title="Phóng to (+)"
                className="min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-white hover:bg-white/15 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>

            {/* Voting Controls (ONLY in Open Voting mode; completely hidden in Exhibition/Admin) */}
            {!exhibitionMode && onToggleSelect && onToggleFavorite && onSetRank ? (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {votingMethod === 'top_3_ranking' ? (
                  <div className="grid grid-cols-3 gap-1.5">
                    {([0, 1, 2] as Top3RankIndex[]).map((rIdx) => {
                      const active = rankIndex === rIdx;
                      return (
                        <button
                          key={rIdx}
                          type="button"
                          onClick={() =>
                            onSetRank(activeOption.optionId, rIdx)
                          }
                          className={[
                            'min-h-[44px] px-2.5 sm:px-3 rounded-xl text-xs sm:text-sm font-medium whitespace-nowrap cursor-pointer transition-colors border',
                            active
                              ? 'bg-[#2E6B55] text-white border-[#7FA38D]'
                              : 'bg-white/10 text-white hover:bg-white/20 border-white/15',
                          ].join(' ')}
                        >
                          Hạng {rIdx + 1} ({TOP3_POINTS[rIdx]}đ)
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onToggleSelect(activeOption.optionId)}
                      className={[
                        'min-h-[44px] px-4 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-colors',
                        isSelected
                          ? 'bg-[#2E6B55] text-white hover:bg-[#225341]'
                          : 'bg-[#FFFFFF] text-[#121212] hover:bg-white/90',
                      ].join(' ')}
                    >
                      {isSelected && <Check className="w-4 h-4" />}
                      <span>{isSelected ? 'Đã chọn' : 'Chọn'}</span>
                    </button>

                    {votingMethod === 'multiple_with_favorite' && (
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(activeOption.optionId)}
                        className={[
                          'min-h-[44px] px-3.5 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors border',
                          isFavorite
                            ? 'bg-[#8F5D14] text-white border-[#B87D2A]'
                            : 'bg-white/10 text-white hover:bg-white/20 border-white/20',
                        ].join(' ')}
                      >
                        <Star
                          className="w-4 h-4"
                          fill={isFavorite ? 'currentColor' : 'none'}
                        />
                        <span>{isFavorite ? 'Ưu tiên nhất' : 'Ưu tiên'}</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1.5 shrink-0">
                {activeImage.caption && (
                  <span className="hidden md:inline text-xs text-white/65 max-w-xs truncate">
                    {activeImage.caption}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    pauseSlideshow();
                    setIsMenuOpen(false);
                    setIsInfoOpen(true);
                  }}
                  aria-label="Xem thông tin tác phẩm"
                  title="Thông tin tác phẩm (I)"
                  className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white inline-flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer transition-colors"
                >
                  <Info className="w-4 h-4" />
                  <span className="hidden sm:inline">Thông tin</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
