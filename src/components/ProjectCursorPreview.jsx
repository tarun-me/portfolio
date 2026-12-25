import { useEffect, useRef } from 'react';
import { PORTFOLIO_CONFIG } from '../config/portfolio';

function ChessWireframeGraphic({ isLightMode }) {
  const accent = isLightMode ? '#E64500' : '#FF4D00';
  const strokeMain = isLightMode ? 'rgba(17, 17, 19, 0.52)' : 'rgba(244, 244, 245, 0.55)';
  const strokeGrid = isLightMode ? 'rgba(17, 17, 19, 0.16)' : 'rgba(255, 255, 255, 0.14)';
  const fillTile = isLightMode ? 'rgba(230, 69, 0, 0.12)' : 'rgba(255, 77, 0, 0.18)';

  return (
    <svg viewBox="0 0 280 120" className="h-28 w-full" aria-hidden="true">
      {/* Tilted isometric 3D board */}
      <g transform="translate(140, 68) scale(1, 0.46) rotate(45)">
        <rect
          x="-64"
          y="-64"
          width="128"
          height="128"
          fill="none"
          stroke={strokeMain}
          strokeWidth="1.5"
        />
        {[-32, 0, 32].map((pos) => (
          <g key={pos}>
            <line x1={pos} y1="-64" x2={pos} y2="64" stroke={strokeGrid} strokeWidth="1" />
            <line x1="-64" y1={pos} x2="64" y2={pos} stroke={strokeGrid} strokeWidth="1" />
          </g>
        ))}
        {/* Active WebGL square highlights */}
        <rect x="0" y="-32" width="32" height="32" fill={fillTile} stroke={accent} strokeWidth="1.2" />
        <rect x="-32" y="0" width="32" height="32" fill={fillTile} />
      </g>

      {/* Stylized 3D piece axis & crown silhouette */}
      <line x1="140" y1="22" x2="140" y2="54" stroke={accent} strokeWidth="1.4" strokeDasharray="3 3" />
      <circle cx="140" cy="20" r="4" fill={accent} />
      <path
        d="M132 54 L140 34 L148 54 Z"
        fill="none"
        stroke={strokeMain}
        strokeWidth="1.5"
      />

      {/* Corner telemetry ticks */}
      <text
        x="10"
        y="18"
        fill={strokeMain}
        fontSize="8.5"
        fontFamily="JetBrains Mono, monospace"
        letterSpacing="1.6"
      >
        STOCKFISH 19 // WEBGL
      </text>
      <text
        x="270"
        y="112"
        textAnchor="end"
        fill={accent}
        fontSize="8"
        fontFamily="JetBrains Mono, monospace"
        letterSpacing="1.4"
      >
        60 FPS ENGINE
      </text>
    </svg>
  );
}

function PipelineGraphic({ isLightMode }) {
  const accent = isLightMode ? '#E64500' : '#FF4D00';
  const strokeNode = isLightMode ? 'rgba(17, 17, 19, 0.36)' : 'rgba(255, 255, 255, 0.24)';
  const nodeFill = isLightMode ? 'rgba(255, 255, 255, 0.65)' : 'rgba(24, 24, 27, 0.72)';
  const labelColor = isLightMode ? '#111113' : '#f4f4f5';
  const mutedColor = isLightMode ? '#52525b' : '#a1a1aa';

  const nodes = [
    { x: 14, label: 'ACTIONS', sub: 'CRON' },
    { x: 82, label: 'SELENIUM', sub: 'SCRAPE' },
    { x: 150, label: 'LLAMA 3.3', sub: 'PARSE' },
    { x: 218, label: 'SUPABASE', sub: 'STORE' },
  ];

  return (
    <svg viewBox="0 0 280 120" className="h-28 w-full" aria-hidden="true">
      {/* Connector trace line */}
      <line
        x1="40"
        y1="62"
        x2="240"
        y2="62"
        stroke={accent}
        strokeWidth="1.2"
        strokeDasharray="4 3"
        opacity="0.7"
      />

      {nodes.map((node, i) => (
        <g key={node.label}>
          <rect
            x={node.x}
            y="42"
            width="52"
            height="40"
            rx="6"
            fill={nodeFill}
            stroke={i === 2 ? accent : strokeNode}
            strokeWidth={i === 2 ? '1.3' : '1'}
          />
          <text
            x={node.x + 26}
            y="59"
            textAnchor="middle"
            fill={labelColor}
            fontSize="7.5"
            fontWeight="600"
            fontFamily="JetBrains Mono, monospace"
          >
            {node.label}
          </text>
          <text
            x={node.x + 26}
            y="72"
            textAnchor="middle"
            fill={i === 2 ? accent : mutedColor}
            fontSize="6.8"
            fontFamily="JetBrains Mono, monospace"
          >
            {node.sub}
          </text>
        </g>
      ))}

      <text
        x="10"
        y="18"
        fill={mutedColor}
        fontSize="8.5"
        fontFamily="JetBrains Mono, monospace"
        letterSpacing="1.6"
      >
        SERVERLESS PIPELINE
      </text>
      <circle cx="266" cy="15" r="3" fill={accent} />
    </svg>
  );
}

/**
 * Floating velocity-tilted glass preview rendered near the cursor on project hover.
 * Tracks pointer coordinates & horizontal velocity strictly in refs via one RAF loop (zero setState).
 */
export default function ProjectCursorPreview({
  hoveredProjectId,
  pointerRef,
  isLightMode,
  isPaused,
  reducedMotion,
}) {
  const cardRef = useRef(null);
  const lastProjectRef = useRef(PORTFOLIO_CONFIG.projects[0]);

  const animRef = useRef({
    active: false,
    x: 0,
    y: 0,
    prevX: 0,
    rot: 0,
    opacity: 0,
    scale: 0.92,
    rafId: 0,
    lastTs: 0,
    initialized: false,
  });

  if (hoveredProjectId) {
    const found = PORTFOLIO_CONFIG.projects.find((p) => p.id === hoveredProjectId);
    if (found) {
      lastProjectRef.current = found;
    }
  }

  useEffect(() => {
    const isFinePointer =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

    if (!isFinePointer) return undefined;

    const shouldShow = Boolean(hoveredProjectId) && !isPaused;
    const st = animRef.current;
    st.active = shouldShow;

    if (shouldShow && !st.initialized && pointerRef?.current) {
      st.x = pointerRef.current.x;
      st.y = pointerRef.current.y;
      st.prevX = st.x;
      st.initialized = true;
    }

    const tick = (now) => {
      const card = cardRef.current;
      if (!card) {
        st.rafId = 0;
        return;
      }

      const rawDt = st.lastTs ? (now - st.lastTs) / 1000 : 0.016;
      st.lastTs = now;
      const dt = Math.min(rawDt, 0.05);
      const lerpAlpha = reducedMotion ? 1 : 1 - Math.pow(1 - 0.14, dt * 60);
      const fadeAlpha = reducedMotion ? 1 : 1 - Math.pow(1 - 0.18, dt * 60);

      const ptr = pointerRef?.current;
      if (ptr && ptr.hasMoved) {
        const cardW = 304;
        const cardH = 216;
        const rawTargetX = ptr.x + 28;
        const rawTargetY = ptr.y - cardH - 18;
        const clampedX = Math.min(
          Math.max(16, rawTargetX),
          Math.max(16, window.innerWidth - cardW - 16)
        );
        const clampedY = Math.min(
          Math.max(76, rawTargetY < 76 ? ptr.y + 24 : rawTargetY),
          Math.max(76, window.innerHeight - cardH - 16)
        );

        st.x += (clampedX - st.x) * lerpAlpha;
        st.y += (clampedY - st.y) * lerpAlpha;

        const velX = st.x - st.prevX;
        st.prevX = st.x;
        const targetRot = reducedMotion
          ? 0
          : Math.max(-7, Math.min(7, velX * 0.42));
        st.rot += (targetRot - st.rot) * lerpAlpha;
      }

      const targetOp = st.active ? 1 : 0;
      const targetScale = st.active ? 1 : 0.92;
      st.opacity += (targetOp - st.opacity) * fadeAlpha;
      st.scale += (targetScale - st.scale) * fadeAlpha;

      card.style.opacity = st.opacity < 0.01 ? '0' : st.opacity.toFixed(3);
      card.style.transform = `translate3d(${st.x.toFixed(1)}px, ${st.y.toFixed(
        1
      )}px, 0) scale(${st.scale.toFixed(3)}) rotate(${st.rot.toFixed(2)}deg)`;

      if (st.active || st.opacity > 0.01 || Math.abs(st.rot) > 0.05) {
        st.rafId = requestAnimationFrame(tick);
      } else {
        st.rafId = 0;
        st.lastTs = 0;
        st.initialized = false;
      }
    };

    if ((shouldShow || st.opacity > 0.01) && !st.rafId) {
      st.rafId = requestAnimationFrame(tick);
    }

    return () => {
      if (st.rafId) {
        cancelAnimationFrame(st.rafId);
        st.rafId = 0;
      }
    };
  }, [hoveredProjectId, isPaused, pointerRef, reducedMotion]);

  const project = lastProjectRef.current;
  if (!project) return null;

  return (
    <div
      ref={cardRef}
      aria-hidden="true"
      className="pointer-events-none fixed top-0 left-0 z-30 hidden w-[304px] will-change-transform md:block"
      style={{ opacity: 0, transform: 'translate3d(-9999px, -9999px, 0)' }}
    >
      <div
        className="glass-surface overflow-hidden rounded-2xl p-4 shadow-2xl"
        style={{
          background: isLightMode
            ? 'linear-gradient(180deg, rgba(255, 255, 255, 0.94) 0%, rgba(248, 247, 244, 0.9) 100%)'
            : 'linear-gradient(180deg, rgba(20, 20, 24, 0.94) 0%, rgba(12, 12, 16, 0.92) 100%)',
        }}
      >
        <div
          className="rounded-xl border px-2 py-1"
          style={{
            borderColor: isLightMode
              ? 'rgba(17, 17, 19, 0.08)'
              : 'rgba(255, 255, 255, 0.08)',
            background: isLightMode
              ? 'rgba(17, 17, 19, 0.03)'
              : 'rgba(9, 9, 11, 0.55)',
          }}
        >
          {project.id === '01' ? (
            <ChessWireframeGraphic isLightMode={isLightMode} />
          ) : (
            <PipelineGraphic isLightMode={isLightMode} />
          )}
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="font-sharp theme-text-primary text-sm font-bold tracking-[-0.01em]">
            {project.title}
          </span>
          <span className="font-mono-cue theme-text-accent text-[10px] tracking-[0.14em] uppercase">
            {project.tag}
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {project.tech.slice(0, 3).map((item) => (
            <span
              key={item}
              className="theme-chip rounded-md px-2 py-0.5 font-mono-cue text-[10px]"
            >
              {item}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
