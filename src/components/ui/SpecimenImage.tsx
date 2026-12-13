import { useEffect, useRef, useState } from 'react';
import { ImageOff } from 'lucide-react';

interface SpecimenImageProps {
  src: string;
  srcSet?: string;
  sizes?: string;
  alt: string;
  code: string;
  priority?: boolean;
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
 */
export function SpecimenImage({
  src,
  srcSet,
  sizes,
  alt,
  code,
  priority = false,
  className = '',
  aspectClassName = 'aspect-[4/3]',
  surfaceClassName = 'bg-[#F2EFE6]',
  paddingClassName = 'p-3 sm:p-4',
}: SpecimenImageProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [hasError, setHasError] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);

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
          'w-full bg-[#EFECE2] flex flex-col items-center justify-center gap-2 text-[#5F665D] px-4 text-center',
          className,
        ].join(' ')}
      >
        <ImageOff className="w-5 h-5 opacity-70" aria-hidden="true" />
        <span className="text-xs font-medium tracking-wide">{code}</span>
      </div>
    );
  }

  return (
    <div
      className={[
        aspectClassName,
        'relative w-full overflow-hidden flex items-center justify-center',
        surfaceClassName,
        paddingClassName,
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
          'relative max-w-full max-h-full w-auto h-auto object-contain transition-all duration-300 ease-out group-hover:scale-[1.02]',
          isLoaded ? 'opacity-100' : 'opacity-0',
        ].join(' ')}
      />
    </div>
  );
}
