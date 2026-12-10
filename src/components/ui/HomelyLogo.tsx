'use client';

import React from 'react';
import Image from 'next/image';
import { cn } from '@/lib/utils';

export type HomelyLogoVariant = 'light' | 'dark';
export type HomelyLogoSize = 'xs' | 'sm' | 'nav' | 'md' | 'lg' | 'xl';

interface HomelyLogoProps {
  variant?: HomelyLogoVariant;
  size?: HomelyLogoSize;
  /** Aligns flush with the top edge so the pendant cord appears to hang from the top bar */
  hanging?: boolean;
  priority?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<HomelyLogoSize, string> = {
  xs: 'h-12 w-auto',
  sm: 'h-14 w-auto',
  nav: 'h-[70px] sm:h-[76px] w-auto',
  md: 'h-20 w-auto',
  lg: 'h-24 sm:h-28 w-auto',
  xl: 'h-32 sm:h-36 w-auto',
};

export function HomelyLogo({
  variant = 'light',
  size = 'md',
  hanging = false,
  priority = false,
  className,
}: HomelyLogoProps) {
  const src =
    variant === 'dark' ? '/brand/homely-logo-light.png' : '/brand/homely-logo.png';

  return (
    <span
      className={cn(
        'relative inline-flex items-center justify-center select-none group/logo',
        hanging && 'items-start',
        className
      )}
    >
      {/* Subtle warm radial glow behind the pendant bulb that softly warms on hover */}
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute right-[7%] top-[41%] h-[28%] w-[28%] rounded-full blur-md transition-all duration-500',
          variant === 'dark'
            ? 'bg-amber-300/20 opacity-75 group-hover/logo:opacity-100 group-hover/logo:scale-125'
            : 'bg-amber-400/25 opacity-60 group-hover/logo:opacity-100 group-hover/logo:scale-125'
        )}
      />
      <Image
        src={src}
        alt="HOMELY"
        width={933}
        height={876}
        priority={priority}
        className={cn(
          'relative z-10 object-contain transition-transform duration-300 group-hover/logo:scale-[1.015]',
          SIZE_CLASSES[size]
        )}
      />
    </span>
  );
}
