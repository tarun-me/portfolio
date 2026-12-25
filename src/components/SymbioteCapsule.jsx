import { memo, useEffect, useRef, useState } from 'react';

/**
 * Architectural Symbiote Containment Capsule fixed in the bottom-right corner.
 * Sits at z-50 above the z-40 raymarched VenomSymbiote canvas so the transparent
 * curved glass tube visually traps the live glossy 3D symbiote inside.
 */
const SymbioteCapsule = memo(function SymbioteCapsule({
  phase = 'free', // 'free' | 'capturing' | 'entering' | 'contained' | 'releasing'
  isLightMode = false,
  onToggle,
  capsuleHostRef,
}) {
  const buttonRef = useRef(null);
  const tubeRef = useRef(null);
  const mouthRef = useRef(null);
  const [isTouch, setIsTouch] = useState(false);

  useEffect(() => {
    const coarse =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches ||
        window.matchMedia?.('(hover: none)').matches);
    setIsTouch(Boolean(coarse));
  }, []);

  // Keep shared DOM geometry ref updated for VenomSymbiote targeting, clipping, and rim tethers
  useEffect(() => {
    if (isTouch || !capsuleHostRef) return undefined;

    const syncGeometry = () => {
      const btn = buttonRef.current;
      const tube = tubeRef.current;
      const mouth = mouthRef.current;
      if (!btn || !tube || !mouth) return;

      const br = btn.getBoundingClientRect();
      const tr = tube.getBoundingClientRect();
      const mr = mouth.getBoundingClientRect();

      const host = capsuleHostRef.current || {};
      host.el = tube;
      host.buttonEl = btn;
      host.rect = {
        left: br.left,
        top: br.top,
        right: br.right,
        bottom: br.bottom,
        width: br.width,
        height: br.height,
      };
      host.cx = tr.left + tr.width * 0.5;
      host.cy = tr.top + tr.height * 0.5;
      // Inner glass wall bounds (inset 2px inside the 1px border stroke)
      host.innerRect = {
        left: tr.left + 2,
        top: tr.top + 2,
        right: tr.right - 2,
        bottom: tr.bottom - 2,
        width: Math.max(10, tr.width - 4),
        height: Math.max(10, tr.height - 4),
      };
      // Mouth opening rim rect for capture entry & release melted-root tar strands
      host.mouthRect = {
        left: mr.left + 1,
        top: mr.top,
        right: mr.right - 1,
        bottom: mr.bottom + 2,
        width: Math.max(10, mr.width - 2),
        height: Math.max(4, mr.height + 2),
      };
      host.mouthX = mr.left + mr.width * 0.5;
      host.mouthY = mr.top + mr.height * 0.5;
      host.visible = br.width > 0 && br.height > 0;
      capsuleHostRef.current = host;
    };

    syncGeometry();
    window.addEventListener('resize', syncGeometry, { passive: true });
    return () => window.removeEventListener('resize', syncGeometry);
  }, [isTouch, capsuleHostRef, phase]);

  if (isTouch) return null;

  const isCapOpen =
    phase === 'capturing' || phase === 'entering' || phase === 'releasing';
  const isContained = phase === 'contained';
  const isTransitioning =
    phase === 'capturing' || phase === 'entering' || phase === 'releasing';
  const label = isContained ? 'RELEASE' : 'CONTAIN';

  const borderStroke = isLightMode
    ? 'rgba(17, 17, 19, 0.28)'
    : 'rgba(255, 255, 255, 0.24)';
  const glassEdgeLeft = isLightMode
    ? 'rgba(17, 17, 19, 0.14)'
    : 'rgba(255, 255, 255, 0.16)';
  const glassEdgeRight = isLightMode
    ? 'rgba(17, 17, 19, 0.08)'
    : 'rgba(255, 255, 255, 0.09)';
  const tickColor = isLightMode
    ? 'rgba(17, 17, 19, 0.34)'
    : 'rgba(255, 255, 255, 0.28)';

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onToggle}
      aria-pressed={isContained}
      aria-label={
        isContained
          ? 'Release symbiote from containment capsule'
          : 'Contain symbiote inside glass capsule'
      }
      data-venom-capsule="true"
      className={`symbiote-capsule-btn group fixed right-6 bottom-6 z-50 flex cursor-pointer flex-col items-center gap-2 select-none focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-4 ${
        isLightMode
          ? 'focus-visible:ring-offset-[#F5F4F0]'
          : 'focus-visible:ring-offset-[#0A0A0C]'
      }`}
    >
      {/* Vertical Glass Cylinder Assembly */}
      <span className="relative flex flex-col items-center">
        {/* Subtle ambient floor contact shadow */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-1 left-1/2 h-2 w-12 -translate-x-1/2 rounded-full blur-[4px]"
          style={{
            background: isLightMode
              ? 'rgba(0, 0, 0, 0.22)'
              : 'rgba(0, 0, 0, 0.72)',
          }}
        />

        {/* Top Movable Obsidian Cap */}
        <span
          aria-hidden="true"
          className="symbiote-cap relative z-20 flex h-[15px] w-[48px] flex-col items-center justify-between overflow-hidden rounded-t-[6px] rounded-b-[2px] border transition-transform duration-300"
          style={{
            background:
              'linear-gradient(90deg, #070709 0%, #1c1d22 24%, #2b2d36 38%, #0d0e11 72%, #050507 100%)',
            borderColor: isCapOpen
              ? 'var(--accent)'
              : 'rgba(255, 255, 255, 0.16)',
            boxShadow: isCapOpen
              ? '0 4px 16px rgba(255, 77, 0, 0.3), inset 0 1px 0 rgba(255, 255, 255, 0.22)'
              : '0 2px 6px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.2)',
            transformOrigin: 'right bottom',
            transform: isCapOpen
              ? 'translateY(-18px) translateX(7px) rotate(22deg)'
              : 'translateY(0px) rotate(0deg)',
            transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          {/* Knurled grip highlight */}
          <span className="mt-[2px] h-[1px] w-7 rounded-full bg-white/20" />
          {/* Industrial Orange status LED hairline embedded in cap rim */}
          <span
            className={`mb-[2px] h-[2px] w-5 rounded-full transition-all duration-300 ${
              isTransitioning
                ? 'symbiote-led-pulse'
                : isContained
                  ? 'symbiote-led-breathe'
                  : ''
            }`}
            style={{
              backgroundColor: 'var(--accent)',
              opacity: isCapOpen ? 1 : isContained ? 0.92 : 0.48,
              boxShadow: isCapOpen
                ? '0 0 10px var(--accent), 0 0 3px #fff'
                : isContained
                  ? '0 0 8px var(--accent)'
                  : '0 0 4px rgba(255, 77, 0, 0.35)',
            }}
          />
        </span>

        {/* Mouth Collar Rim (anchor plane for entry funnel + release tar strands) */}
        <span
          ref={mouthRef}
          aria-hidden="true"
          className="relative z-10 h-[5px] w-[44px] border-x border-t transition-colors duration-200"
          style={{
            background:
              'linear-gradient(90deg, rgba(14,14,18,0.92) 0%, rgba(44,46,54,0.82) 32%, rgba(16,16,20,0.9) 100%)',
            borderColor: isCapOpen ? 'var(--accent)' : borderStroke,
            boxShadow: isCapOpen ? '0 0 10px rgba(255, 77, 0, 0.35)' : 'none',
          }}
        />

        {/* Crisp Transparent 1px Glassmorphism Cylinder Tube */}
        <span
          ref={tubeRef}
          aria-hidden="true"
          className="relative z-10 h-[86px] w-[42px] overflow-hidden border-x transition-colors duration-200"
          style={{
            borderColor: isCapOpen
              ? 'rgba(255, 77, 0, 0.55)'
              : borderStroke,
            // Transparent center so the z-40 raymarched Venom symbiote shows crisply inside
            background: isLightMode
              ? `linear-gradient(90deg, ${glassEdgeLeft} 0%, rgba(255,255,255,0.06) 22%, rgba(255,255,255,0.02) 74%, ${glassEdgeRight} 100%)`
              : `linear-gradient(90deg, ${glassEdgeLeft} 0%, rgba(255,255,255,0.03) 20%, rgba(255,255,255,0.01) 76%, ${glassEdgeRight} 100%)`,
            boxShadow: isLightMode
              ? 'inset 2px 0 5px rgba(255,255,255,0.48), inset -2px 0 4px rgba(17,17,19,0.09)'
              : 'inset 2px 0 6px rgba(255,255,255,0.12), inset -2px 0 6px rgba(0,0,0,0.35)',
          }}
        >
          {/* Primary vertical specular glass reflection */}
          <span
            className="pointer-events-none absolute top-1 bottom-1 left-[5px] w-[3px] rounded-full"
            style={{
              background: isLightMode
                ? 'linear-gradient(180deg, rgba(255,255,255,0.85) 0%, rgba(255,255,255,0.22) 48%, rgba(255,255,255,0.52) 100%)'
                : 'linear-gradient(180deg, rgba(255,255,255,0.52) 0%, rgba(255,255,255,0.08) 52%, rgba(255,255,255,0.28) 100%)',
            }}
          />
          {/* Secondary crisp rim highlight */}
          <span
            className="pointer-events-none absolute top-2 bottom-2 left-[10px] w-[1px]"
            style={{
              background: isLightMode
                ? 'linear-gradient(180deg, rgba(255,255,255,0.48) 0%, transparent 65%)'
                : 'linear-gradient(180deg, rgba(255,255,255,0.24) 0%, transparent 65%)',
            }}
          />
          {/* Opposite edge internal refraction hairline */}
          <span
            className="pointer-events-none absolute top-2 bottom-2 right-[3px] w-[1.5px] rounded-full"
            style={{
              background: isLightMode
                ? 'linear-gradient(180deg, rgba(17,17,19,0.12) 0%, rgba(255,255,255,0.35) 55%, rgba(17,17,19,0.12) 100%)'
                : 'linear-gradient(180deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.04) 60%, rgba(255,255,255,0.14) 100%)',
            }}
          />

          {/* Minimal etched architectural measurement ticks */}
          <span
            className="pointer-events-none absolute top-[20px] right-[5px] h-[1px] w-[5px]"
            style={{ backgroundColor: tickColor }}
          />
          <span
            className="pointer-events-none absolute top-[43px] right-[5px] h-[1px] w-[7px]"
            style={{ backgroundColor: tickColor }}
          />
          <span
            className="pointer-events-none absolute top-[66px] right-[5px] h-[1px] w-[5px]"
            style={{ backgroundColor: tickColor }}
          />

          {/* Orange pulse aura inside mouth during capture/release */}
          <span
            className="pointer-events-none absolute inset-x-0 top-0 h-8 transition-opacity duration-300"
            style={{
              opacity: isCapOpen ? 0.55 : 0,
              background:
                'linear-gradient(180deg, rgba(255, 77, 0, 0.42) 0%, transparent 100%)',
            }}
          />
        </span>

        {/* Bottom Sealed Obsidian End-Cap */}
        <span
          aria-hidden="true"
          className="relative z-20 flex h-[14px] w-[48px] flex-col items-center justify-center rounded-t-[2px] rounded-b-[7px] border"
          style={{
            background:
              'linear-gradient(90deg, #070709 0%, #1b1c21 25%, #262830 39%, #0c0d10 72%, #050507 100%)',
            borderColor: 'rgba(255, 255, 255, 0.14)',
            boxShadow:
              '0 8px 20px rgba(0, 0, 0, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.14)',
          }}
        >
          <span
            className="h-[1px] w-6 rounded-full transition-opacity duration-300"
            style={{
              backgroundColor: 'var(--accent)',
              opacity: isContained ? 0.85 : 0.25,
            }}
          />
        </span>
      </span>

      {/* Crisp Monospace Status Label */}
      <span
        className="flex items-center gap-1.5 font-mono-cue text-[9.5px] font-medium tracking-[0.22em] transition-colors duration-200 group-hover:text-[var(--accent)]"
        style={{
          color: isContained || isCapOpen ? 'var(--accent)' : 'var(--text-muted)',
        }}
      >
        <span
          className={`inline-block h-[4.5px] w-[4.5px] rounded-full ${
            isTransitioning
              ? 'symbiote-led-pulse'
              : isContained
                ? 'symbiote-led-breathe'
                : ''
          }`}
          style={{
            backgroundColor:
              isContained || isCapOpen ? 'var(--accent)' : 'var(--text-muted)',
            boxShadow:
              isContained || isCapOpen ? '0 0 6px var(--accent)' : 'none',
          }}
        />
        {label}
      </span>
    </button>
  );
});

export default SymbioteCapsule;
