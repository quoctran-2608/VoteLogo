import { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';

interface SpecimenImageProps {
  src: string;
  alt: string;
  code: string;
  className?: string;
  aspectClassName?: string;
  surfaceClassName?: string;
  paddingClassName?: string;
}

/**
 * Editorial gallery image frame:
 * - Strictly preserves original image aspect ratio via object-contain (no cropping/distortion)
 * - Always enables native lazy loading & async decoding for gallery performance
 */
export function SpecimenImage({
  src,
  alt,
  code,
  className = '',
  aspectClassName = 'aspect-[4/3]',
  surfaceClassName = 'bg-[#F7F5F0]',
  paddingClassName = 'p-3 sm:p-4',
}: SpecimenImageProps) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  if (!src || hasError) {
    return (
      <div
        className={[
          aspectClassName,
          'w-full bg-[#F3F1EC] flex flex-col items-center justify-center gap-2 text-[#73736D] px-4 text-center',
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
        'w-full overflow-hidden flex items-center justify-center',
        surfaceClassName,
        paddingClassName,
        className,
      ].join(' ')}
    >
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setHasError(true)}
        className="max-w-full max-h-full w-auto h-auto object-contain transition-transform duration-300 ease-out group-hover:scale-[1.02]"
      />
    </div>
  );
}
