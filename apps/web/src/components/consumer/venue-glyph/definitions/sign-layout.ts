import type { CSSProperties } from 'react';

import { cn } from '@/lib/utils';

/**
 * Where a hero's sign sits: always centred, or centred on a phone and toward
 * the right from `lg` up, where the page title takes the left; or toward the
 * right at every width (the phone flagship card, which keeps its badge on the
 * left).
 */
export type VenueSignAlign = 'center' | 'endFromSm' | 'end';

export const signBoxClass = (align: VenueSignAlign): string =>
  cn(
    'absolute inset-0 flex items-center justify-center',
    align === 'endFromSm' && 'lg:justify-end lg:pr-[14%]',
    align === 'end' && 'justify-end pr-[13%]',
  );

/** The sign svg's size, larger from `lg` up when `large` is given. */
export const signSize = (
  size: number,
  large: number | undefined,
): {
  width: number;
  height: number;
  className?: string;
  style: CSSProperties;
} => ({
  width: size,
  height: size,
  ...(large !== undefined && {
    className: 'w-(--vn-size) lg:w-(--vn-size-sm)',
  }),
  style: {
    overflow: 'visible',
    ...(large !== undefined && {
      '--vn-size': `${size}px`,
      '--vn-size-sm': `${large}px`,
      height: 'auto',
      aspectRatio: '1',
    }),
  },
});
