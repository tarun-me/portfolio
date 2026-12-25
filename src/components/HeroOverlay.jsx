import { PORTFOLIO_CONFIG } from '../config/portfolio';

/**
 * Minimal editorial hero typography and scroll cue.
 * Uses pointer-events-none across the entire overlay so cursor interaction
 * with the 3D dot canvas underneath is never blocked.
 */
export default function HeroOverlay({ portraitStatus, fallbackMessage }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between px-6 py-7 sm:px-10 sm:py-9">
      {/* Subtle atmospheric dark vignette & warm ember horizon haze */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'radial-gradient(circle at 50% 44%, rgba(255, 77, 0, 0.08) 0%, rgba(10, 10, 12, 0.25) 52%, rgba(10, 10, 12, 0.88) 100%)',
        }}
      />

      {/* Top micro-header */}
      <header className="flex items-center justify-between text-[10px] tracking-[0.28em] text-zinc-400/80 uppercase font-mono-cue sm:text-xs">
        <span className="flex items-center gap-2">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--accent)] shadow-[0_0_8px_var(--accent)]" />
          PORTFOLIO // STAGE 01
        </span>
        <span className="hidden sm:inline text-zinc-500">INTERACTIVE PARTICLE PORTRAIT</span>
      </header>

      {/* Fallback notice if public/me.png is missing during testing */}
      {portraitStatus === 'fallback' && (
        <div className="mx-auto max-w-md rounded-md border border-[#FF4D00]/40 bg-zinc-950/85 px-4 py-2.5 text-center backdrop-blur-sm">
          <p className="font-mono-cue text-[11px] tracking-[0.16em] text-[#FF7840] uppercase">
            Fallback Mode — Portrait Not Found
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            Add a transparent cutout PNG at <code className="text-zinc-200">public/me.png</code>.
            {fallbackMessage ? ` (${fallbackMessage})` : ''}
          </p>
        </div>
      )}

      {/* Lower-third editorial title lockup + bottom scroll cue */}
      <div className="flex flex-col items-center text-center">
        {/* Bottom gradient scrim so title remains legible over chest dots */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 bottom-0 -z-10 h-56 bg-gradient-to-t from-[#0A0A0C] via-[#0A0A0C]/75 to-transparent"
        />

        <div className="mb-8 flex flex-col items-center sm:mb-10">
          <div className="h-[2px] w-48 bg-gradient-to-r from-transparent via-[var(--accent)] to-transparent accent-rule-glow sm:w-72" />

          <h1 className="font-editorial hero-title-outline mt-2.5 text-3xl font-bold tracking-[0.18em] uppercase sm:text-5xl md:text-6xl">
            {PORTFOLIO_CONFIG.name}
          </h1>

          <div className="mt-2.5 flex w-full items-center gap-3">
            <span className="h-[2px] flex-1 bg-gradient-to-r from-transparent to-[var(--accent)] accent-rule-glow" />
            <p className="font-display text-[11px] font-medium tracking-[0.34em] text-zinc-200/90 uppercase sm:text-xs">
              {PORTFOLIO_CONFIG.subtitle}
            </p>
            <span className="h-[2px] flex-1 bg-gradient-to-l from-transparent to-[var(--accent)] accent-rule-glow" />
          </div>
        </div>

        {/* Bottom scroll cue */}
        <div className="animate-cue flex flex-col items-center gap-2">
          <span className="font-mono-cue text-[10px] tracking-[0.34em] text-[#FF7840] uppercase sm:text-[11px]">
            {PORTFOLIO_CONFIG.scrollCue}
          </span>
          <div className="h-5 w-px bg-gradient-to-b from-[var(--accent)] to-transparent" />
        </div>
      </div>
    </div>
  );
}
