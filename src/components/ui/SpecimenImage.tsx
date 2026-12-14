import { useEffect, useRef, useState } from 'react';
import { ImageOff } from 'lucide-react';

interface SpecimenImageProps {
  src: string;
  srcSet?: string;
  sizes?: string;
  alt: string;
  code: string;
  priority?: boolean;
  compact?: boolean;
  className?: string;
  aspectClassName?: string;
  surfaceClassName?: string;
  paddingClassName?: string;
}

/**
 * Editorial gallery image frame:
 * - Strictly preserves original image aspect ratio via object-contain (no cropping/distortion)
 * - Supports responsive srcSet/sizes & above-the-fold priority loading (eager + high fetchPriority)
 * - Smooth fade-in reveal with warm placeholder shimmer while loading
 * - Supports `compact` mode for small 1:1 thumbnails (56-72px) without padding crush
 */
export function SpecimenImage({
  src,
  srcSet,
  sizes,
  alt,
  code,
  priority = false,
  compact = false,
  className = '',
  aspectClassName = 'aspect-[4/3]',
  surfaceClassName = 'bg-[#F2EFE6]',
  paddingClassName,
}: SpecimenImageProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [hasError, setHasError] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);

  const resolvedPadding =
    paddingClassName ?? (compact ? 'p-1' : 'p-3 sm:p-4');

  useEffect(() => {
    setHasError(false);
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      setIsLoaded(true);
    } else {
      setIsLoaded(false);
    }
  }, [src, srcSet]);

  if (!src || hasError) {
    return (
      <div
        className={[
          aspectClassName,
          compact ? 'w-full h-full' : 'w-full',
          'bg-[#EFECE2] flex flex-col items-center justify-center text-[#5F665D] text-center select-none',
          compact ? 'gap-0.5 px-1' : 'gap-2 px-4',
          className,
        ].join(' ')}
      >
        <ImageOff
          className={compact ? 'w-3.5 h-3.5 opacity-65 shrink-0' : 'w-5 h-5 opacity-70 shrink-0'}
          aria-hidden="true"
        />
        <span
          className={
            compact
              ? 'text-[10px] leading-none font-semibold truncate max-w-full'
              : 'text-xs font-medium tracking-wide'
          }
        >
          {code}
        </span>
      </div>
    );
  }

  return (
    <div
      className={[
        aspectClassName,
        compact ? 'relative w-full h-full' : 'relative w-full',
        'overflow-hidden flex items-center justify-center',
        surfaceClassName,
        resolvedPadding,
        className,
      ].join(' ')}
    >
      {!isLoaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[#EFECE2]/70 animate-pulse"
        />
      )}
      <img
        ref={imgRef}
        src={src}
        srcSet={srcSet}
        sizes={sizes}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setIsLoaded(true)}
        onError={() => {
          setIsLoaded(true);
          setHasError(true);
        }}
        className={[
          'relative object-contain transition-all duration-300 ease-out group-hover:scale-[1.02]',
          compact ? 'w-full h-full' : 'max-w-full max-h-full w-auto h-auto',
          isLoaded ? 'opacity-100' : 'opacity-0',
        ].join(' ')}
      />
    </div>
  );
}
