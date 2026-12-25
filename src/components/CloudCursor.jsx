import { memo, useEffect, useRef } from 'react';

const MAX_TRAIL_LENGTH = 26;
const MAX_SMOKE_ALPHA = 0.42;

const VERTEX_SHADER = `
attribute vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;

uniform vec2 iResolution;
uniform float iTime;
uniform vec2 iMouse;
uniform vec2 iPrevMouse[${MAX_TRAIL_LENGTH}];
uniform float iTrailLife[${MAX_TRAIL_LENGTH}];
uniform float iOpacity;
uniform float iRadiusBoost;
uniform vec3 iColorA;
uniform vec3 iColorB;
uniform float iShieldFactor;
uniform vec4 iShieldBounds; // xy = center px, zw = radii px

// Sin-free polynomial hash — zero mantissa/sin precision glints across all coordinates
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.02;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 aspect = vec2(iResolution.x / max(iResolution.y, 1.0), 1.0);
  vec2 uv = (gl_FragCoord.xy / iResolution.xy * 2.0 - 1.0) * aspect;
  vec2 mouse = (iMouse * 2.0 - 1.0) * aspect;

  // Boundary shield around centered hero PhotoDots (smooth elliptical mask)
  float shieldMask = 1.0;
  if (iShieldFactor > 0.005) {
    vec2 sd = (gl_FragCoord.xy - iShieldBounds.xy) / max(iShieldBounds.zw, vec2(1.0));
    float shieldDist = length(sd);
    shieldMask = mix(1.0, smoothstep(0.76, 1.04, shieldDist), iShieldFactor);
    if (shieldMask <= 0.002) {
      gl_FragColor = vec4(0.0);
      return;
    }
  }

  float baseRadius = 0.34 + iRadiusBoost * 0.06;
  float activeRadius = baseRadius * (0.5 + 0.5 * iOpacity);
  float weight = 0.0;

  if (activeRadius > 0.001) {
    float dHead = length(uv - mouse);
    if (dHead < activeRadius) {
      weight += (1.0 - smoothstep(0.0, activeRadius, dHead)) * 0.85;
    }

    for (int i = 0; i < ${MAX_TRAIL_LENGTH}; i++) {
      float life = iTrailLife[i];
      if (life > 0.01) {
        float t = 1.0 - float(i) / float(${MAX_TRAIL_LENGTH});
        float ageSpread = 1.0 + (1.0 - life) * 0.65;
        float r = activeRadius * ageSpread;
        vec2 pm = (iPrevMouse[i] * 2.0 - 1.0) * aspect;
        float d = length(uv - pm);
        if (d < r) {
          weight += (1.0 - smoothstep(0.0, r, d)) * (t * t * life * 0.45);
        }
      }
    }
  }

  // Soft-knee saturation prevents overlapping trail samples from blowing out
  weight = (weight / (1.0 + weight * 1.15)) * shieldMask;

  if (weight <= 0.002) {
    gl_FragColor = vec4(0.0);
    return;
  }

  // Fixed FBM scale so cursor speed changes never zoom or reset the smoke field
  const float scale = 2.45;
  vec2 q = vec2(
    fbm(uv * scale + vec2(iTime * 0.15, -iTime * 0.1)),
    fbm(uv * scale + vec2(5.2, 1.3) + vec2(-iTime * 0.12, iTime * 0.14))
  );
  vec2 r = vec2(
    fbm(uv * scale + q * 1.65 + vec2(iTime * 0.19, iTime * 0.09)),
    fbm(uv * scale + q * 1.65 + vec2(8.3, 2.8) - vec2(iTime * 0.13, iTime * 0.17))
  );
  float smoke = fbm(uv * scale + r * 1.1);

  float cloudShape = smoothstep(0.24, 0.78, smoke);
  cloudShape = pow(cloudShape, 1.45);

  float alpha = clamp(cloudShape * weight * iOpacity, 0.0, ${MAX_SMOKE_ALPHA.toFixed(2)});
  vec3 mixedColor = mix(iColorA, iColorB, clamp(r.x * 0.9 + 0.1 * sin(iTime * 0.5), 0.0, 1.0));

  gl_FragColor = vec4(mixedColor * alpha, alpha);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

/**
 * Continuous WebGL FBM smoke cursor overlay placed strictly behind 3D & UI layers (z-1).
 * Stores all cursor coordinates, velocity, and smoke trail state exclusively in refs
 * inside one uninterrupted requestAnimationFrame loop mounted once with [].
 */
const CloudCursor = memo(function CloudCursor({
  isLightMode = false,
  isPaused = false,
  reducedMotion = false,
  morphProgressRef = null,
}) {
  const canvasRef = useRef(null);
  const themeRef = useRef(isLightMode);
  themeRef.current = isLightMode;
  const pausedRef = useRef(isPaused);
  pausedRef.current = isPaused;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const morphRef = useRef(morphProgressRef);
  morphRef.current = morphProgressRef;

  const cursorRef = useRef({
    x: 0.5,
    y: 0.5,
    prevX: 0.5,
    prevY: 0.5,
    smoothX: 0.5,
    smoothY: 0.5,
    vx: 0,
    vy: 0,
    radiusBoost: 0,
    hasMoved: false,
    pointerInside: false,
    puffs2d: [],
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const mqCoarse = window.matchMedia('(pointer: coarse)');
    const mqHover = window.matchMedia('(hover: none)');
    let isTouchOnly = mqCoarse.matches && mqHover.matches;
    const updateInputMode = () => {
      isTouchOnly = mqCoarse.matches && mqHover.matches;
    };
    mqCoarse.addEventListener('change', updateInputMode);
    mqHover.addEventListener('change', updateInputMode);

    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: 'low-power',
    });

    let ctx2d = null;
    let program = null;
    let buffer = null;
    let uniforms = null;

    if (gl) {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
      if (vs && fs) {
        program = gl.createProgram();
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        gl.deleteShader(vs);
        gl.deleteShader(fs);

        if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
          gl.useProgram(program);
          buffer = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.bufferData(
            gl.ARRAY_BUFFER,
            new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
            gl.STATIC_DRAW
          );
          const posLoc = gl.getAttribLocation(program, 'aPosition');
          gl.enableVertexAttribArray(posLoc);
          gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

          uniforms = {
            iResolution: gl.getUniformLocation(program, 'iResolution'),
            iTime: gl.getUniformLocation(program, 'iTime'),
            iMouse: gl.getUniformLocation(program, 'iMouse'),
            iPrevMouse: gl.getUniformLocation(program, 'iPrevMouse'),
            iTrailLife: gl.getUniformLocation(program, 'iTrailLife'),
            iOpacity: gl.getUniformLocation(program, 'iOpacity'),
            iRadiusBoost: gl.getUniformLocation(program, 'iRadiusBoost'),
            iColorA: gl.getUniformLocation(program, 'iColorA'),
            iColorB: gl.getUniformLocation(program, 'iColorB'),
            iShieldFactor: gl.getUniformLocation(program, 'iShieldFactor'),
            iShieldBounds: gl.getUniformLocation(program, 'iShieldBounds'),
          };
          gl.clearColor(0, 0, 0, 0);
        } else {
          gl.deleteProgram(program);
          program = null;
        }
      }
    }

    if (!program) {
      ctx2d = canvas.getContext('2d', { alpha: true });
    }

    const trailCoords = new Float32Array(MAX_TRAIL_LENGTH * 2);
    const trailLife = new Float32Array(MAX_TRAIL_LENGTH);

    let rafId = 0;
    let lastTime = 0;
    let elapsed = 0;
    let opacity = 0;
    let width = 1;
    let height = 1;
    let cssWidth = 1;
    let cssHeight = 1;
    let canvasCleared = true;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const scale = Math.max(1, dpr * 0.85);
      cssWidth = Math.max(1, window.innerWidth);
      cssHeight = Math.max(1, window.innerHeight);
      width = Math.max(1, Math.floor(cssWidth * scale));
      height = Math.max(1, Math.floor(cssHeight * scale));
      canvas.width = width;
      canvas.height = height;
      if (gl && program) {
        gl.viewport(0, 0, width, height);
      }
    };

    resize();

    const clearCanvas = () => {
      if (canvasCleared) return;
      if (gl && program) {
        gl.clear(gl.COLOR_BUFFER_BIT);
      } else if (ctx2d) {
        ctx2d.clearRect(0, 0, width, height);
      }
      canvasCleared = true;
    };

    const getShieldBoundsPx = () => {
      const isMobile = cssWidth < 768;
      const worldHeight = isMobile ? 2.75 : 3.05;
      const yOffset = isMobile ? 0.42 : 0.44;
      const fullWorldHeight = 2 * 5 * Math.tan((50 * Math.PI) / 360);
      const pxPerWorld = cssHeight / fullWorldHeight;

      const scaleX = width / Math.max(cssWidth, 1);
      const scaleY = height / Math.max(cssHeight, 1);

      const cxCss = cssWidth * 0.5;
      const cyCssFromBottom = cssHeight * 0.5 + yOffset * pxPerWorld;
      const rxCss = worldHeight * 0.34 * pxPerWorld + 32;
      const ryCss = worldHeight * 0.47 * pxPerWorld + 32;

      return {
        cx: cxCss * scaleX,
        cy: cyCssFromBottom * scaleY,
        rx: rxCss * scaleX,
        ry: ryCss * scaleY,
        cxCss,
        cyCssFromTop: cssHeight * 0.5 - yOffset * pxPerWorld,
        rxCss,
        ryCss,
      };
    };

    const getShieldFactor = () => {
      const mp = morphRef.current?.current ?? 0;
      if (mp <= 0.1) return 1;
      return Math.max(0, 1 - (mp - 0.1) / 0.4);
    };

    // Pure pointermove handler: ONLY mutates cursorRef & 2D puff pool (never restarts RAF or resets canvas)
    const handlePointerMove = (e) => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      if (isTouchOnly || reducedMotionRef.current || pausedRef.current) return;

      const cur = cursorRef.current;
      const nx = e.clientX / Math.max(cssWidth, 1);
      const ny = 1 - e.clientY / Math.max(cssHeight, 1);

      if (!cur.hasMoved) {
        cur.prevX = nx;
        cur.prevY = ny;
        cur.smoothX = nx;
        cur.smoothY = ny;
        for (let i = 0; i < MAX_TRAIL_LENGTH; i++) {
          trailCoords[i * 2] = nx;
          trailCoords[i * 2 + 1] = ny;
          trailLife[i] = 0;
        }
        cur.hasMoved = true;
      } else {
        cur.prevX = cur.x;
        cur.prevY = cur.y;
      }

      cur.x = nx;
      cur.y = ny;
      cur.vx = nx - cur.prevX;
      cur.vy = ny - cur.prevY;
      cur.pointerInside = true;

      const speed = Math.min(1, Math.hypot(cur.vx, cur.vy) * 20);
      cur.radiusBoost = Math.max(cur.radiusBoost, speed);

      if (ctx2d && cur.puffs2d.length < 48) {
        const shieldFactor = getShieldFactor();
        const shield = getShieldBoundsPx();
        const inShield =
          shieldFactor > 0.35 &&
          Math.pow((e.clientX - shield.cxCss) / shield.rxCss, 2) +
            Math.pow((e.clientY - shield.cyCssFromTop) / shield.ryCss, 2) <=
            1;
        if (!inShield) {
          cur.puffs2d.push({
            x: (e.clientX / cssWidth) * width,
            y: (e.clientY / cssHeight) * height,
            vx: (Math.random() - 0.5) * 18,
            vy: -12 - Math.random() * 14,
            r: 24 + speed * 22,
            life: 0.9,
            maxLife: 0.9,
          });
        }
      }
    };

    const handlePointerEnter = (e) => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      cursorRef.current.pointerInside = true;
    };

    const handlePointerLeave = () => {
      cursorRef.current.pointerInside = false;
    };

    // Single uninterrupted continuous RAF loop mounted once for component lifetime
    const tick = (now) => {
      rafId = requestAnimationFrame(tick);

      const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0.016;
      lastTime = now;

      if (document.hidden || isTouchOnly || reducedMotionRef.current || pausedRef.current) {
        clearCanvas();
        return;
      }

      const cur = cursorRef.current;
      elapsed += dt;

      const targetOpacity = cur.pointerInside && cur.hasMoved ? 1 : 0;
      const fadeRate = targetOpacity > opacity ? 10 : 2.0;
      opacity += (targetOpacity - opacity) * (1 - Math.exp(-fadeRate * dt));
      cur.radiusBoost = Math.max(0, cur.radiusBoost - dt * 1.6);

      if (opacity <= 0.004 && trailLife[0] <= 0.004 && cur.puffs2d.length === 0) {
        opacity = 0;
        clearCanvas();
        return;
      }

      const follow = 1 - Math.exp(-22 * dt);
      const prevSmoothX = cur.smoothX;
      const prevSmoothY = cur.smoothY;
      cur.smoothX += (cur.x - cur.smoothX) * follow;
      cur.smoothY += (cur.y - cur.smoothY) * follow;

      // Smoothly shift trail history every frame without binary moving/stopped jumps
      for (let i = MAX_TRAIL_LENGTH - 1; i > 0; i--) {
        trailCoords[i * 2] = trailCoords[(i - 1) * 2];
        trailCoords[i * 2 + 1] = trailCoords[(i - 1) * 2 + 1];
        trailLife[i] = Math.max(0, trailLife[i - 1] - dt * 0.92);
      }
      trailCoords[0] = prevSmoothX;
      trailCoords[1] = prevSmoothY;
      trailLife[0] = opacity;

      const shieldFactor = getShieldFactor();
      const shield = getShieldBoundsPx();

      if (gl && program && uniforms) {
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(uniforms.iResolution, width, height);
        gl.uniform1f(uniforms.iTime, elapsed);
        gl.uniform2f(uniforms.iMouse, cur.smoothX, cur.smoothY);
        gl.uniform2fv(uniforms.iPrevMouse, trailCoords);
        gl.uniform1fv(uniforms.iTrailLife, trailLife);
        gl.uniform1f(uniforms.iOpacity, opacity);
        gl.uniform1f(uniforms.iRadiusBoost, Math.min(1, cur.radiusBoost));
        gl.uniform1f(uniforms.iShieldFactor, shieldFactor);
        gl.uniform4f(uniforms.iShieldBounds, shield.cx, shield.cy, shield.rx, shield.ry);

        if (themeRef.current) {
          gl.uniform3f(uniforms.iColorA, 0.44, 0.44, 0.48);
          gl.uniform3f(uniforms.iColorB, 0.78, 0.28, 0.06);
        } else {
          gl.uniform3f(uniforms.iColorA, 0.92, 0.30, 0.04);
          gl.uniform3f(uniforms.iColorB, 0.28, 0.24, 0.26);
        }

        gl.drawArrays(gl.TRIANGLES, 0, 6);
        canvasCleared = false;
      } else if (ctx2d) {
        ctx2d.clearRect(0, 0, width, height);
        ctx2d.globalCompositeOperation = 'source-over';
        for (let i = cur.puffs2d.length - 1; i >= 0; i--) {
          const p = cur.puffs2d[i];
          p.life -= dt;
          if (p.life <= 0) {
            cur.puffs2d.splice(i, 1);
            continue;
          }
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.r += 24 * dt;
          const a = Math.min(0.28, (p.life / p.maxLife) * (themeRef.current ? 0.16 : 0.22));
          const grad = ctx2d.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
          if (themeRef.current) {
            grad.addColorStop(0, `rgba(230, 69, 0, ${a * 0.75})`);
            grad.addColorStop(1, 'rgba(230, 69, 0, 0)');
          } else {
            grad.addColorStop(0, `rgba(255, 77, 0, ${a})`);
            grad.addColorStop(0.55, `rgba(70, 60, 58, ${a * 0.55})`);
            grad.addColorStop(1, 'rgba(10, 10, 12, 0)');
          }
          ctx2d.fillStyle = grad;
          ctx2d.beginPath();
          ctx2d.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx2d.fill();
        }
        canvasCleared = cur.puffs2d.length === 0;
      }
    };

    rafId = requestAnimationFrame(tick);

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('pointerenter', handlePointerEnter, { passive: true });
    window.addEventListener('blur', handlePointerLeave, { passive: true });
    document.addEventListener('mouseleave', handlePointerLeave, { passive: true });
    window.addEventListener('resize', resize);

    return () => {
      cancelAnimationFrame(rafId);
      mqCoarse.removeEventListener('change', updateInputMode);
      mqHover.removeEventListener('change', updateInputMode);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerenter', handlePointerEnter);
      window.removeEventListener('blur', handlePointerLeave);
      document.removeEventListener('mouseleave', handlePointerLeave);
      window.removeEventListener('resize', resize);
      if (gl) {
        if (buffer) gl.deleteBuffer(buffer);
        if (program) gl.deleteProgram(program);
      }
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ zIndex: 1 }}
      className="pointer-events-none fixed inset-0 h-screen w-screen"
    />
  );
});

export default CloudCursor;
