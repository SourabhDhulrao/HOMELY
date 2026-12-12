'use client';

import React from 'react';
import { ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PinterestButtonProps {
  pinUrl?: string;
  fallbackProfileUrl?: string;
  label?: string;
  url?: string;
  media?: string;
  description?: string;
  className?: string;
  size?: 'sm' | 'md';
}

function normalizeHref(raw?: string): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^(www\.)?(pinterest\.com|pin\.it)\//i.test(trimmed)) {
    return `https://${trimmed.replace(/^\/+/, '')}`;
  }
  return '';
}

function PinterestMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M12.017 2C6.486 2 2 6.486 2 12.017c0 4.239 2.636 7.865 6.357 9.317-.088-.792-.167-2.008.035-2.874.183-.782 1.178-4.996 1.178-4.996s-.3-.602-.3-1.491c0-1.396.81-2.439 1.818-2.439.857 0 1.271.644 1.271 1.416 0 .862-.549 2.152-.832 3.347-.237 1.001.502 1.817 1.488 1.817 1.787 0 3.161-1.884 3.161-4.603 0-2.406-1.729-4.089-4.199-4.089-2.86 0-4.539 2.145-4.539 4.362 0 .864.333 1.79.749 2.294.082.1.094.188.07.289-.076.317-.246 1.001-.279 1.14-.044.185-.145.224-.336.135-1.253-.583-2.037-2.415-2.037-3.887 0-3.164 2.299-6.071 6.628-6.071 3.479 0 6.183 2.48 6.183 5.794 0 3.457-2.18 6.238-5.205 6.238-1.016 0-1.972-.528-2.299-1.152l-.625 2.382c-.226.871-.837 1.963-1.246 2.629.939.29 1.936.447 2.968.447 5.531 0 10.017-4.486 10.017-10.017C22.034 6.486 17.548 2 12.017 2z" />
    </svg>
  );
}

export function PinterestButton({
  pinUrl,
  fallbackProfileUrl,
  label = 'Show in Pin',
  className,
  size = 'md',
}: PinterestButtonProps) {
  const targetUrl = normalizeHref(pinUrl) || normalizeHref(fallbackProfileUrl);
  const sizeClasses =
    size === 'sm' ? 'px-3 py-1.5 text-xs gap-1.5' : 'px-4 py-2 text-sm gap-2';

  if (!targetUrl) {
    return (
      <span
        aria-disabled="true"
        title="Pinterest Pin link is not added for this item yet"
        className={cn(
          'inline-flex items-center font-medium tracking-wide rounded-sm transition-colors',
          'bg-warmcream/80 text-charcoal/55 border border-softborder cursor-default select-none',
          sizeClasses,
          className
        )}
      >
        <PinterestMark className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
        <span>Pin Coming Soon</span>
      </span>
    );
  }

  return (
    <a
      href={targetUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label} on Pinterest`}
      title="Open on Pinterest"
      className={cn(
        'inline-flex items-center font-medium tracking-wide rounded-sm transition-all',
        'bg-[#E60023] text-white hover:bg-[#ad081b] shadow-sm',
        sizeClasses,
        className
      )}
    >
      <PinterestMark className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
      <span>{label}</span>
      <ExternalLink className={size === 'sm' ? 'w-3 h-3 opacity-85' : 'w-3.5 h-3.5 opacity-85'} />
    </a>
  );
}
