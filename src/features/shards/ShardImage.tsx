import { useEffect, useState } from 'react';
import { getShardImage } from '../../lib/idb';

export interface ShardImageProps {
  imageId?: string;
  imageUrl?: string;
  alt: string;
  variant?: 'card' | 'thumb' | 'inline';
  className?: string;
}

const VARIANT_CLASSES: Record<NonNullable<ShardImageProps['variant']>, string> = {
  thumb:
    'h-[60px] w-20 shrink-0 overflow-hidden rounded-lg border border-white/12 bg-black/30 sm:h-[84px] sm:w-28',
  inline:
    'aspect-[4/3] w-full max-w-[220px] shrink-0 overflow-hidden rounded-xl border border-white/12 bg-black/30',
  card:
    'aspect-[4/3] w-full max-w-[260px] shrink-0 overflow-hidden rounded-xl border border-white/15 bg-black/30 sm:w-52 md:w-60',
};

function isSafeImageSrc(src?: string): string | null {
  const clean = src?.trim();
  if (!clean) return null;
  if (
    clean.startsWith('https://') ||
    clean.startsWith('http://') ||
    clean.startsWith('data:image/') ||
    clean.startsWith('blob:')
  ) {
    return clean;
  }
  return null;
}

export function ShardImage({
  imageId,
  imageUrl,
  alt,
  variant = 'card',
  className,
}: ShardImageProps) {
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let createdObjectUrl: string | null = null;

    setResolvedSrc(null);
    setLoadFailed(false);

    const safeFallback = isSafeImageSrc(imageUrl);

    if (!imageId) {
      if (safeFallback) {
        setResolvedSrc(safeFallback);
      }
      return () => {
        cancelled = true;
      };
    }

    void getShardImage(imageId)
      .then((blob) => {
        if (cancelled) return;
        if (blob && blob.size > 0) {
          createdObjectUrl = URL.createObjectURL(blob);
          setResolvedSrc(createdObjectUrl);
        } else if (safeFallback) {
          setResolvedSrc(safeFallback);
        }
      })
      .catch(() => {
        if (!cancelled && safeFallback) {
          setResolvedSrc(safeFallback);
        }
      });

    return () => {
      cancelled = true;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
        createdObjectUrl = null;
      }
    };
  }, [imageId, imageUrl]);

  if (!resolvedSrc || loadFailed) {
    return null;
  }

  const accessibleAlt = alt.trim() ? `${alt.trim()} illustration` : 'Study term illustration';

  return (
    <div className={`${VARIANT_CLASSES[variant]} ${className ?? ''}`}>
      <img
        src={resolvedSrc}
        alt={accessibleAlt}
        loading="eager"
        decoding="async"
        onError={() => setLoadFailed(true)}
        onLoad={(e) => {
          if (e.currentTarget.naturalWidth === 0) {
            setLoadFailed(true);
          }
        }}
        className="h-full w-full object-cover"
      />
    </div>
  );
}
