import { memo, useEffect, useRef } from 'react';

const MAX_RIPPLES = 3;

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Site-wide elastic 2D spring-mass spacetime grid rendered at z-0 strictly behind
 * CloudCursor (z-1), Three.js Canvas (z-10), and all UI sections (z-20+).
 * Stores grid buffers, cursor coordinates, and click ripples strictly in refs.
 */
const GravityMeshBackground = memo(function GravityMeshBackground({
  isLightMode = false,
  reducedMotion = false,
  morphProgressRef = null,
}) {
  const canvasRef = useRef(null);
  const themeRef = useRef(isLightMode);
  themeRef.current = isLightMode;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const morphRef = useRef(morphProgressRef);
  morphRef.current = morphProgressRef;

  const cursorRef = useRef({
    x: -9999,
    y: -9999,
    inside: false,
  });
  const ripplesRef = useRef([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return undefined;

    let cssWidth = 1;
    let cssHeight = 1;
    let dpr = 1;
    let cols = 0;
    let rows = 0;
    let count = 0;
    let restX = new Float32Array(0);
    let restY = new Float32Array(0);
    let posX = new Float32Array(0);
    let posY = new Float32Array(0);
    let velX = new Float32Array(0);
    let velY = new Float32Array(0);
    let tension = new Float32Array(0);
    let rafId = 0;
    let lastTime = 0;

    const buildGrid = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      cssWidth = Math.max(1, window.innerWidth);
      cssHeight = Math.max(1, window.innerHeight);
      canvas.width = Math.max(1, Math.floor(cssWidth * dpr));
      canvas.height = Math.max(1, Math.floor(cssHeight * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const cellSize = cssWidth < 768 ? 68 : 52;
      cols = Math.ceil(cssWidth / cellSize) + 3;
      rows = Math.ceil(cssHeight / cellSize) + 3;
      count = cols * rows;

      restX = new Float32Array(count);
      restY = new Float32Array(count);
      posX = new Float32Array(count);
      posY = new Float32Array(count);
      velX = new Float32Array(count);
      velY = new Float32Array(count);
      tension = new Float32Array(count);

      const offsetX = -cellSize + ((cssWidth % cellSize) * 0.5 - cellSize * 0.5);
      const offsetY = -cellSize + ((cssHeight % cellSize) * 0.5 - cellSize * 0.5);

      for (let r = 0; r < rows; r++) {
        const y = offsetY + r * cellSize;
        for (let c = 0; c < cols; c++) {
          const idx = r * cols + c;
          const x = offsetX + c * cellSize;
          restX[idx] = x;
          restY[idx] = y;
          posX[idx] = x;
          posY[idx] = y;
        }
      }
    };

    buildGrid();

    const getShieldBoundsCss = () => {
      const isMobile = cssWidth < 768;
      const worldHeight = isMobile ? 2.75 : 3.05;
      const yOffset = isMobile ? 0.42 : 0.44;
      const fullWorldHeight = 2 * 5 * Math.tan((50 * Math.PI) / 360);
      const pxPerWorld = cssHeight / fullWorldHeight;

      return {
        cx: cssWidth * 0.5,
        cy: cssHeight * 0.5 - yOffset * pxPerWorld,
        rx: worldHeight * 0.34 * pxPerWorld + 32,
        ry: worldHeight * 0.47 * pxPerWorld + 32,
      };
    };

    const getShieldFactor = () => {
      const mp = morphRef.current?.current ?? 0;
      if (mp <= 0.1) return 1;
      return Math.max(0, 1 - (mp - 0.1) / 0.4);
    };

    const handlePointerMove = (e) => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      cursorRef.current.x = e.clientX;
      cursorRef.current.y = e.clientY;
      cursorRef.current.inside = true;
    };

    const handlePointerLeave = () => {
      cursorRef.current.inside = false;
    };

    const handlePointerDown = (e) => {
      if (reducedMotionRef.current) return;
      const ripples = ripplesRef.current;
      if (ripples.length >= MAX_RIPPLES) {
        ripples.shift();
      }
      ripples.push({
        x: e.clientX,
        y: e.clientY,
        radius: 0,
        age: 0,
        maxAge: 0.95,
        speed: 560,
        strength: 12,
      });
    };

    const renderFrame = (now) => {
      rafId = requestAnimationFrame(renderFrame);
      if (document.hidden) {
        lastTime = now;
        return;
      }

      const rawDt = lastTime ? (now - lastTime) / 1000 : 0.016;
      lastTime = now;
      const dt = Math.min(rawDt, 0.033);
      const dtScale = dt * 60;

      const isReduced = reducedMotionRef.current;
      const isLight = themeRef.current;
      const cur = cursorRef.current;
      const ripples = ripplesRef.current;

      const shieldFactor = getShieldFactor();
      const shield = shieldFactor > 0.005 ? getShieldBoundsCss() : null;

      // Advance active click ripples
      for (let k = ripples.length - 1; k >= 0; k--) {
        const rp = ripples[k];
        rp.age += dt;
        rp.radius += rp.speed * dt;
        if (rp.age >= rp.maxAge) {
          ripples.splice(k, 1);
        }
      }

      const pullRadius = cssWidth < 768 ? 150 : 190;
      const pullRadiusSq = pullRadius * pullRadius;
      const stiffness = 0.095 * dtScale;
      const damping = Math.pow(0.83, dtScale);
      const ringWidth = 84;

      if (!isReduced) {
        for (let i = 0; i < count; i++) {
          const rx = restX[i];
          const ry = restY[i];
          let px = posX[i];
          let py = posY[i];
          let vx = velX[i];
          let vy = velY[i];

          let shieldDamp = 1;
          if (shield) {
            const sdx = (rx - shield.cx) / Math.max(shield.rx, 1);
            const sdy = (ry - shield.cy) / Math.max(shield.ry, 1);
            const sd = Math.hypot(sdx, sdy);
            shieldDamp = 1 - shieldFactor * (1 - smoothstep(0.72, 1.08, sd));
          }

          // Cursor gravity well inward pull
          if (cur.inside && shieldDamp > 0.01) {
            const dx = cur.x - px;
            const dy = cur.y - py;
            const distSq = dx * dx + dy * dy;
            if (distSq > 1 && distSq < pullRadiusSq) {
              const dist = Math.sqrt(distSq);
              const falloff = 1 - dist / pullRadius;
              const pull = falloff * falloff * 0.115 * dtScale * shieldDamp;
              vx += dx * pull;
              vy += dy * pull;
            }
          }

          // Expanding click shockwave ripples
          if (ripples.length > 0 && shieldDamp > 0.01) {
            for (let k = 0; k < ripples.length; k++) {
              const rp = ripples[k];
              const dx = px - rp.x;
              const dy = py - rp.y;
              const dist = Math.hypot(dx, dy);
              const deltaR = Math.abs(dist - rp.radius);
              if (deltaR < ringWidth && dist > 1) {
                const wave = Math.cos((deltaR / ringWidth) * (Math.PI * 0.5));
                const lifeFade = 1 - rp.age / rp.maxAge;
                const push = wave * lifeFade * rp.strength * 0.12 * dtScale * shieldDamp;
                vx += (dx / dist) * push;
                vy += (dy / dist) * push;
              }
            }
          }

          // Elastic spring return to rest coordinates
          vx = (vx + (rx - px) * stiffness) * damping;
          vy = (vy + (ry - py) * stiffness) * damping;
          px += vx;
          py += vy;

          posX[i] = px;
          posY[i] = py;
          velX[i] = vx;
          velY[i] = vy;

          const disp = Math.hypot(px - rx, py - ry);
          tension[i] = Math.min(1, (disp / 28) * shieldDamp);
        }
      }

      ctx.clearRect(0, 0, cssWidth, cssHeight);

      const baseStroke = isLight
        ? 'rgba(17, 17, 19, 0.065)'
        : 'rgba(255, 255, 255, 0.055)';
      const dotBase = isLight
        ? 'rgba(17, 17, 19, 0.12)'
        : 'rgba(255, 255, 255, 0.11)';

      // Pass 1: single batched path for calm resting grid lines
      ctx.lineWidth = 1;
      ctx.strokeStyle = baseStroke;
      ctx.beginPath();

      for (let r = 0; r < rows; r++) {
        const rowOffset = r * cols;
        for (let c = 0; c < cols; c++) {
          const i = rowOffset + c;
          const x = posX[i];
          const y = posY[i];
          const tA = tension[i];

          if (c + 1 < cols) {
            const j = i + 1;
            if (tA < 0.1 && tension[j] < 0.1) {
              ctx.moveTo(x, y);
              ctx.lineTo(posX[j], posY[j]);
            }
          }
          if (r + 1 < rows) {
            const j = i + cols;
            if (tA < 0.1 && tension[j] < 0.1) {
              ctx.moveTo(x, y);
              ctx.lineTo(posX[j], posY[j]);
            }
          }
        }
      }
      ctx.stroke();

      // Pass 2: quantized Industrial Orange tension highlights (max 4 batched strokes)
      const maxAccentAlpha = isLight ? 0.44 : 0.48;
      const bucketStrengths = [0.25, 0.5, 0.75, 1.0];

      for (let b = 0; b < 4; b++) {
        const minT = b === 0 ? 0.1 : b * 0.25;
        const maxT = (b + 1) * 0.25;
        let hasAny = false;
        ctx.beginPath();

        for (let r = 0; r < rows; r++) {
          const rowOffset = r * cols;
          for (let c = 0; c < cols; c++) {
            const i = rowOffset + c;
            const tA = tension[i];

            if (c + 1 < cols) {
              const j = i + 1;
              const tMax = tA > tension[j] ? tA : tension[j];
              if (tMax >= minT && (b === 3 || tMax < maxT)) {
                ctx.moveTo(posX[i], posY[i]);
                ctx.lineTo(posX[j], posY[j]);
                hasAny = true;
              }
            }
            if (r + 1 < rows) {
              const j = i + cols;
              const tMax = tA > tension[j] ? tA : tension[j];
              if (tMax >= minT && (b === 3 || tMax < maxT)) {
                ctx.moveTo(posX[i], posY[i]);
                ctx.lineTo(posX[j], posY[j]);
                hasAny = true;
              }
            }
          }
        }

        if (hasAny) {
          const alpha = (maxAccentAlpha * bucketStrengths[b]).toFixed(3);
          ctx.strokeStyle = isLight
            ? `rgba(230, 69, 0, ${alpha})`
            : `rgba(255, 77, 0, ${alpha})`;
          ctx.stroke();
        }
      }

      // Pass 3: subtle grid intersection dots (calm + Industrial Orange tension nodes)
      ctx.fillStyle = dotBase;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        if (tension[i] < 0.14) {
          ctx.rect(posX[i] - 0.75, posY[i] - 0.75, 1.5, 1.5);
        }
      }
      ctx.fill();

      let hasHotDots = false;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        if (tension[i] >= 0.14) {
          ctx.rect(posX[i] - 1.25, posY[i] - 1.25, 2.5, 2.5);
          hasHotDots = true;
        }
      }
      if (hasHotDots) {
        ctx.fillStyle = isLight ? 'rgba(230, 69, 0, 0.56)' : 'rgba(255, 77, 0, 0.65)';
        ctx.fill();
      }

      // Softly clear grid inside centered hero PhotoDots portrait shield
      if (shield && shieldFactor > 0.01) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        const maxR = Math.max(shield.rx, shield.ry);
        ctx.translate(shield.cx, shield.cy);
        ctx.scale(shield.rx / maxR, shield.ry / maxR);
        const grad = ctx.createRadialGradient(0, 0, maxR * 0.35, 0, 0, maxR * 1.05);
        grad.addColorStop(0, `rgba(0, 0, 0, ${(0.88 * shieldFactor).toFixed(3)})`);
        grad.addColorStop(0.7, `rgba(0, 0, 0, ${(0.52 * shieldFactor).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, maxR * 1.05, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };

    window.addEventListener('resize', buildGrid, { passive: true });
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('mouseleave', handlePointerLeave, { passive: true });
    window.addEventListener('blur', handlePointerLeave, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });

    rafId = requestAnimationFrame(renderFrame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', buildGrid);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('mouseleave', handlePointerLeave);
      window.removeEventListener('blur', handlePointerLeave);
      window.removeEventListener('pointerdown', handlePointerDown);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-screen w-screen"
    />
  );
});

export default GravityMeshBackground;
