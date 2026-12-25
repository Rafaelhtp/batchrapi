import { useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { cn, isSafeDisplayUrl } from '../../lib/utils';

export function FoodImage({
  src,
  alt,
  className,
}: {
  src?: string | null;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const valid = isSafeDisplayUrl(src) && !failed;

  if (!valid) {
    return (
      <div
        className={cn(
          'flex flex-col items-center justify-center bg-stone-100 text-stone-400 select-none',
          className,
        )}
        role="img"
        aria-label={alt}
      >
        <UtensilsCrossed className="w-7 h-7 mb-1.5 text-stone-400" />
        <span className="text-xs font-medium text-stone-500 px-3 text-center line-clamp-1">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src!}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={cn('object-cover bg-stone-100', className)}
    />
  );
}
