import { useEffect, useState } from 'react';
import { PORTFOLIO_CONFIG } from '../config/portfolio';

/**
 * Minimal preloader overlay that fades out smoothly once the hero dot portrait
 * has sampled and mounted, preventing a blank-canvas flash on first paint.
 */
export default function Preloader({ isReady }) {
  const [unmounted, setUnmounted] = useState(false);

  useEffect(() => {
    if (!isReady) return undefined;
    const timer = setTimeout(() => setUnmounted(true), 480);
    return () => clearTimeout(timer);
  }, [isReady]);

  if (unmounted) return null;

  return (
    <div
      aria-hidden={isReady}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[var(--bg-page)] transition-opacity duration-500 ease-out ${
        isReady ? 'pointer-events-none opacity-0' : 'pointer-events-auto opacity-100'
      }`}
    >
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="h-2 w-2 rounded-full bg-[var(--accent)] shadow-[0_0_12px_rgba(255,77,0,0.65)]" />
        <p className="font-editorial theme-text-primary text-xl font-bold tracking-[0.18em] uppercase sm:text-2xl">
          {PORTFOLIO_CONFIG.name}
        </p>
        <p className="font-mono-cue theme-text-muted text-[11px] tracking-[0.22em] uppercase">
          Initializing particle field
        </p>
      </div>
    </div>
  );
}
