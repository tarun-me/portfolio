import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { createCircleTexture } from '../utils/createCircleTexture';
import {
  createFallbackParticles,
  sampleImageToParticles,
} from '../utils/samplePortraitDots';

const MAGNET_PHYSICS = {
  // Previous radius: 0.4 -> decreased by 10% (0.4 * 0.9 = 0.36)
  radius: 0.36,
  repelStrength: 0.125,
  zPushStrength: -0.065,
  stiffness: 0.24,
  damping: 0.76,
  maxJumpDist: 1.5,
  maxVelocity: 0.24,
  settleEpsilon: 0.0005,
};

// Linear RGB approximation of Industrial Orange (#FF4D00)
const ACCENT_COLOR = new THREE.Color('#FF4D00');
// Deep Signal Orange for Light Mode magnet accent (#E64500)
const LIGHT_ACCENT_COLOR = new THREE.Color('#E64500');

/**
 * Renders the portrait as an interactive 3D particle cloud with tight swept-segment
 * opposite-magnet repulsion in the hero and GSAP-driven morphing into the GLB target.
 */
const PhotoDots = memo(function PhotoDots({
  src = '/me.png',
  morphTargetData = null,
  morphProgressRef = null,
  companionStateRef = null,
  isPausedRef = null,
  isLightMode = false,
  onStatusChange = null,
  onParticleCountReady = null,
}) {
  const { gl } = useThree();
  const pointsRef = useRef(null);
  const materialRef = useRef(null);

  const [particleData, setParticleData] = useState(null);

  const circleTexture = useMemo(() => createCircleTexture(64), []);
  useEffect(() => () => circleTexture.dispose(), [circleTexture]);

  const [isMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    let cancelled = false;
    onStatusChange?.('loading');

    const gridSize = isMobile ? 140 : 250;

    sampleImageToParticles(src, {
      gridSize,
      alphaThreshold: 128,
      worldHeight: isMobile ? 2.75 : 3.05,
      zDepthScale: 0.28,
      yOffset: isMobile ? 0.42 : 0.44,
      brightnessBoost: 1.28,
      darkLift: 0.025,
    })
      .then((data) => {
        if (cancelled) return;
        setParticleData(data);
        onParticleCountReady?.(data.count);
        onStatusChange?.('ready', { count: data.count });
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('[PhotoDots] Portrait load failed, using fallback cloud:', err.message);
        const fallback = createFallbackParticles(isMobile ? 1600 : 2600);
        setParticleData(fallback);
        onParticleCountReady?.(fallback.count);
        onStatusChange?.('fallback', { message: err.message, count: fallback.count });
      });

    return () => {
      cancelled = true;
    };
  }, [src, isMobile, onStatusChange, onParticleCountReady]);

  const { geometry, velocities } = useMemo(() => {
    if (!particleData) return { geometry: null, velocities: null };

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(particleData.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(particleData.colors, 3));
    geo.setAttribute('aRestPos', new THREE.BufferAttribute(particleData.basePositions, 3));
    if (particleData.luminances) {
      geo.setAttribute('aLuminance', new THREE.BufferAttribute(particleData.luminances, 1));
    }
    if (particleData.rawColors) {
      geo.setAttribute('aRawColor', new THREE.BufferAttribute(particleData.rawColors, 3));
    }
    geo.computeBoundingSphere();

    return {
      geometry: geo,
      velocities: new Float32Array(particleData.count * 3),
    };
  }, [particleData]);

  useEffect(() => () => geometry?.dispose(), [geometry]);

  const shaderUniforms = useMemo(
    () => ({
      uIsLight: { value: isLightMode ? 1 : 0 },
      uMorph: { value: 0 },
      uLightAccent: { value: LIGHT_ACCENT_COLOR },
    }),
    // Stable uniform refs so theme toggles never recompile shaders
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    shaderUniforms.uIsLight.value = isLightMode ? 1 : 0;
  }, [isLightMode, shaderUniforms]);

  const handleBeforeCompile = useCallback(
    (shader) => {
      shader.uniforms.uIsLight = shaderUniforms.uIsLight;
      shader.uniforms.uMorph = shaderUniforms.uMorph;
      shader.uniforms.uLightAccent = shaderUniforms.uLightAccent;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec3 aRestPos;
          attribute float aLuminance;
          attribute vec3 aRawColor;
          uniform float uIsLight;
          uniform float uMorph;
          uniform vec3 uLightAccent;
          varying float vLightAlpha;`
        )
        .replace(
          '#include <color_vertex>',
          `#include <color_vertex>
          vLightAlpha = 1.0;
          if (uIsLight > 0.5) {
            float portraitWeight = 1.0 - smoothstep(0.05, 0.45, uMorph);
            float lum = clamp(aLuminance, 0.0, 1.0);

            // Skip/fade brightest highlights so Warm Paper (#F5F4F0) acts as natural highlights
            float highlightFade = 1.0 - smoothstep(0.64, 0.84, lum);
            float shadowWeight = 1.0 - smoothstep(0.06, 0.50, lum);

            // Boost contrast and darken midtones/shadows ~30% in perceptual sRGB space
            float lumContrast = clamp((lum - 0.46) * 1.32 + 0.46, 0.0, 1.0);
            float lumDark = lumContrast * 0.68;

            vec3 rawSrgb = pow(max(aRawColor, vec3(0.0001)), vec3(1.0 / 2.2));
            vec3 exposedSrgb = rawSrgb * (lumDark / max(lum, 0.04));

            // Map shadows toward crisp warm charcoal ink (#18181B / #27272A) while keeping subtle hue
            vec3 inkAnchor = vec3(0.094, 0.094, 0.106);
            vec3 charcoalMid = vec3(lumDark * 0.99, lumDark * 0.985, lumDark * 0.955);
            vec3 inkNeutral = mix(inkAnchor, charcoalMid, smoothstep(0.04, 0.38, lumDark));

            float colorKeep = mix(0.16, 0.44, smoothstep(0.08, 0.45, lum));
            vec3 inkSrgb = clamp(mix(inkNeutral, exposedSrgb, colorKeep), 0.0, 1.0);
            vec3 inkLinear = pow(inkSrgb, vec3(2.2));

            // Subtle Deep Signal Orange (#E64500) tint shift on cursor-repelled dots
            float disp = length(position - aRestPos);
            float repelMask = 1.0 - smoothstep(0.0, 0.15, uMorph);
            float dispTint = smoothstep(0.005, 0.055, disp) * repelMask;
            inkLinear = mix(inkLinear, uLightAccent, dispTint * 0.58);

            vColor.rgb = mix(vColor.rgb, inkLinear, portraitWeight);
            float targetAlpha = mix(0.88, 1.0, shadowWeight) * highlightFade;
            vLightAlpha = mix(1.0, targetAlpha, portraitWeight);
          }`
        )
        .replace(
          'gl_PointSize = size;',
          `gl_PointSize = size;
          if (uIsLight > 0.5) {
            float hlLum = clamp(aLuminance, 0.0, 1.0);
            float hlWeight = 1.0 - smoothstep(0.05, 0.45, uMorph);
            float hlShadow = 1.0 - smoothstep(0.06, 0.50, hlLum);
            float hlShrink = smoothstep(0.62, 0.84, hlLum);
            float hlSizeMul = mix(0.92, 1.38, hlShadow) * mix(1.0, 0.55, hlShrink);
            gl_PointSize *= mix(1.0, hlSizeMul, hlWeight);
          }`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uIsLight;
          varying float vLightAlpha;`
        )
        .replace(
          '#include <alphatest_fragment>',
          `if (uIsLight > 0.5) {
            if (vLightAlpha <= 0.01) discard;
            diffuseColor.a *= vLightAlpha;
          }
          #include <alphatest_fragment>`
        );
    },
    [shaderUniforms]
  );

  useEffect(() => () => geometry?.dispose(), [geometry]);

  const pointerActiveRef = useRef(false);
  const prevMouseRef = useRef({ x: 0, y: 0, initialized: false });

  useEffect(() => {
    const domElement = gl.domElement;

    const handlePointerMoveOrEnter = () => {
      pointerActiveRef.current = true;
    };

    const handlePointerLeave = () => {
      pointerActiveRef.current = false;
      prevMouseRef.current.initialized = false;
    };

    window.addEventListener('pointermove', handlePointerMoveOrEnter, { passive: true });
    document.addEventListener('pointerenter', handlePointerMoveOrEnter, { passive: true });
    document.addEventListener('mouseleave', handlePointerLeave, { passive: true });
    domElement.addEventListener('pointerleave', handlePointerLeave, { passive: true });
    window.addEventListener('blur', handlePointerLeave, { passive: true });

    return () => {
      window.removeEventListener('pointermove', handlePointerMoveOrEnter);
      document.removeEventListener('pointerenter', handlePointerMoveOrEnter);
      document.removeEventListener('mouseleave', handlePointerLeave);
      domElement.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('blur', handlePointerLeave);
    };
  }, [gl]);

  const originVec = useMemo(() => new THREE.Vector3(0, 0, 0), []);
  const wasMorphedRef = useRef(false);
  const lastLightModeRef = useRef(isLightMode);
  const smoothGroupRef = useRef({ x: 0, y: 0, z: 0, scale: 1, rotX: 0, rotY: 0 });

  useFrame((state, delta) => {
    if (!particleData || !geometry || !velocities) return;

    const morphProgress = THREE.MathUtils.clamp(morphProgressRef?.current ?? 0, 0, 1);
    shaderUniforms.uIsLight.value = isLightMode ? 1 : 0;
    shaderUniforms.uMorph.value = morphProgress;
    const hasTarget = Boolean(
      morphTargetData?.positions && morphTargetData.positions.length >= particleData.count * 3
    );

    // Cross-fade dots out from morphProgress 0.85 -> 1.0 once a solid GLB morph target exists
    const dotOpacity =
      !hasTarget || morphProgress <= 0.85
        ? 1
        : Math.max(0, 1 - (morphProgress - 0.85) / 0.15);

    if (materialRef.current) {
      materialRef.current.opacity = dotOpacity;
    }
    if (pointsRef.current) {
      pointsRef.current.visible = dotOpacity > 0.005;
      // Pause all PhotoDots transforms & magnet math once scrolled past the hero morph
      if (!pointsRef.current.visible) return;
    }

    const dt = Math.min(delta, 0.05);

    // Mirror companion position/scale/rotation on the dot cloud so morphing glides smoothly into the LEGO
    if (pointsRef.current && companionStateRef?.current) {
      const targetComp = companionStateRef.current;
      const sg = smoothGroupRef.current;
      const followSmooth = 1 - Math.exp(-9 * dt);
      sg.x = THREE.MathUtils.lerp(sg.x, targetComp.x, followSmooth);
      sg.y = THREE.MathUtils.lerp(sg.y, targetComp.y, followSmooth);
      sg.z = THREE.MathUtils.lerp(sg.z, targetComp.z, followSmooth);
      sg.scale = THREE.MathUtils.lerp(sg.scale, targetComp.scale, followSmooth);
      sg.rotX = THREE.MathUtils.lerp(sg.rotX, targetComp.rotX, followSmooth);
      sg.rotY = THREE.MathUtils.lerp(sg.rotY, targetComp.rotY, followSmooth);

      pointsRef.current.position.set(sg.x, sg.y, sg.z);
      pointsRef.current.scale.setScalar(sg.scale);
      pointsRef.current.rotation.set(sg.rotX, sg.rotY, 0);
    }

    const posAttr = geometry.attributes.position;
    const colorAttr = geometry.attributes.color;
    const positions = posAttr.array;
    const colors = colorAttr.array;
    const { basePositions, baseColors, swirlSeeds, count } = particleData;

    const themeChanged = lastLightModeRef.current !== isLightMode;
    if (themeChanged) {
      lastLightModeRef.current = isLightMode;
      // Refresh colors immediately even if particles are settled
      const colorMul = isLightMode ? 0.82 : 1;
      for (let i = 0; i < count * 3; i++) {
        colors[i] = baseColors[i] * colorMul;
      }
      colorAttr.needsUpdate = true;
    }

    // Frame-rate-independent dt scaling (clamped to avoid huge steps on tab switches)
    const dtScale = dt * 60;
    const stiffness = MAGNET_PHYSICS.stiffness * dtScale;
    const damping = Math.pow(MAGNET_PHYSICS.damping, dtScale);

    // Skip heavy per-particle integration while Contact modal is open and dots are settled
    const isModalOpen = Boolean(isPausedRef?.current);
    const isMorphing = morphProgress > 0.0005;
    if (isModalOpen && !isMorphing && !wasMorphedRef.current) {
      return;
    }

    const repelFade = morphProgress < 0.15 ? 1 - morphProgress / 0.15 : 0;
    const isRepelActive =
      !isModalOpen && pointerActiveRef.current && morphProgress < 0.15 && repelFade > 0.001;

    const radius = MAGNET_PHYSICS.radius;
    const radiusSq = radius * radius;
    const repelStrength = MAGNET_PHYSICS.repelStrength * repelFade * dtScale;
    const zPushStrength = MAGNET_PHYSICS.zPushStrength * repelFade * dtScale;
    const maxVelocity = MAGNET_PHYSICS.maxVelocity;
    const maxVelocitySq = maxVelocity * maxVelocity;
    const eps = MAGNET_PHYSICS.settleEpsilon;

    let mouseX = 0;
    let mouseY = 0;
    let prevX = 0;
    let prevY = 0;
    let segDx = 0;
    let segDy = 0;
    let segLenSq = 0;
    let minX = 0;
    let maxX = 0;
    let minY = 0;
    let maxY = 0;

    if (isRepelActive) {
      const vp = state.viewport.getCurrentViewport(state.camera, originVec);
      const ptsPos = pointsRef.current?.position;
      const ptsScale = pointsRef.current?.scale.x || 1;
      mouseX = (state.pointer.x * (vp.width / 2) - (ptsPos ? ptsPos.x : 0)) / ptsScale;
      mouseY = (state.pointer.y * (vp.height / 2) - (ptsPos ? ptsPos.y : 0)) / ptsScale;

      const prev = prevMouseRef.current;
      if (!prev.initialized) {
        prev.x = mouseX;
        prev.y = mouseY;
        prev.initialized = true;
      } else {
        const jumpDx = mouseX - prev.x;
        const jumpDy = mouseY - prev.y;
        // Teleport guard: snap prevMouse if cursor jumps > 1.5 world units in one frame
        if (jumpDx * jumpDx + jumpDy * jumpDy > MAGNET_PHYSICS.maxJumpDist * MAGNET_PHYSICS.maxJumpDist) {
          prev.x = mouseX;
          prev.y = mouseY;
        }
      }

      prevX = prev.x;
      prevY = prev.y;
      segDx = mouseX - prevX;
      segDy = mouseY - prevY;
      segLenSq = segDx * segDx + segDy * segDy;

      // Swept AABB bounding box expanded by magnet radius for fast culling
      minX = (prevX < mouseX ? prevX : mouseX) - radius;
      maxX = (prevX > mouseX ? prevX : mouseX) + radius;
      minY = (prevY < mouseY ? prevY : mouseY) - radius;
      maxY = (prevY > mouseY ? prevY : mouseY) + radius;

      prev.x = mouseX;
      prev.y = mouseY;
    } else {
      prevMouseRef.current.initialized = false;
    }

    const targetPositions = morphTargetData?.positions;
    const targetColors = morphTargetData?.colors;

    // Mid-morph swirl & Industrial Orange shift peaking around morphProgress 0.4–0.6
    const swirlEnvelope = Math.pow(Math.max(0, Math.sin(morphProgress * Math.PI)), 2.0);
    const accentMix = swirlEnvelope * 0.78;
    const elapsed = state.clock.elapsedTime;
    const needsColorUpdate = morphProgress > 0.001 || wasMorphedRef.current;

    let posDirty = false;

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;

      let px = positions[i3];
      let py = positions[i3 + 1];
      let pz = positions[i3 + 2];

      let vx = velocities[i3];
      let vy = velocities[i3 + 1];
      let vz = velocities[i3 + 2];

      const bx = basePositions[i3];
      const by = basePositions[i3 + 1];
      const bz = basePositions[i3 + 2];

      let tx = bx;
      let ty = by;
      let tz = bz;

      if (hasTarget && isMorphing) {
        tx = bx + (targetPositions[i3] - bx) * morphProgress;
        ty = by + (targetPositions[i3 + 1] - by) * morphProgress;
        tz = bz + (targetPositions[i3 + 2] - bz) * morphProgress;
      }

      if (swirlEnvelope > 0.001) {
        const angle = swirlSeeds[i3] + morphProgress * 4.5 + elapsed * 0.8;
        const amp = swirlSeeds[i3 + 1] * swirlEnvelope * 0.65;
        tx += Math.cos(angle) * amp;
        ty += Math.sin(angle * 0.8) * amp * 0.45;
        tz += Math.sin(angle) * amp + swirlSeeds[i3 + 2] * swirlEnvelope * 0.55;
      }

      const inSweptAabb =
        isRepelActive && px >= minX && px <= maxX && py >= minY && py <= maxY;

      // Skip spring/integration for dots already settled at their resting target
      if (
        !inSweptAabb &&
        !isMorphing &&
        Math.abs(tx - px) < eps &&
        Math.abs(ty - py) < eps &&
        Math.abs(tz - pz) < eps &&
        Math.abs(vx) < eps &&
        Math.abs(vy) < eps &&
        Math.abs(vz) < eps
      ) {
        continue;
      }

      // Swept segment magnetic repulsion (prevents gaps during rapid cursor flicks)
      if (inSweptAabb) {
        let t = 0;
        if (segLenSq > 1e-8) {
          t = ((px - prevX) * segDx + (py - prevY) * segDy) / segLenSq;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
        }
        const closestX = prevX + t * segDx;
        const closestY = prevY + t * segDy;
        const dx = px - closestX;
        const dy = py - closestY;
        const distSq = dx * dx + dy * dy;

        if (distSq < radiusSq) {
          const dist = Math.sqrt(distSq);
          const falloff = 1 - dist / radius;
          const repel = falloff * falloff;

          if (dist > 0.001) {
            const invDist = 1 / dist;
            vx += dx * invDist * repel * repelStrength;
            vy += dy * invDist * repel * repelStrength;
          }

          vz += repel * zPushStrength;

          // Clamp max per-dot velocity so rapid flicks stay crisp without blasting dots away
          const vSq = vx * vx + vy * vy + vz * vz;
          if (vSq > maxVelocitySq) {
            const vScale = maxVelocity / Math.sqrt(vSq);
            vx *= vScale;
            vy *= vScale;
            vz *= vScale;
          }
        }
      }

      // Stiff spring toward target position
      vx += (tx - px) * stiffness;
      vy += (ty - py) * stiffness;
      vz += (tz - pz) * stiffness;

      vx *= damping;
      vy *= damping;
      vz *= damping;

      px += vx * dtScale;
      py += vy * dtScale;
      pz += vz * dtScale;

      positions[i3] = px;
      positions[i3 + 1] = py;
      positions[i3 + 2] = pz;

      velocities[i3] = vx;
      velocities[i3 + 1] = vy;
      velocities[i3 + 2] = vz;

      posDirty = true;

      if (needsColorUpdate) {
        const colorMul = isLightMode ? 0.82 : 1;
        const br = baseColors[i3] * colorMul;
        const bg = baseColors[i3 + 1] * colorMul;
        const bb = baseColors[i3 + 2] * colorMul;

        const tr = hasTarget && targetColors ? br + (targetColors[i3] - br) * morphProgress : br;
        const tg = hasTarget && targetColors ? bg + (targetColors[i3 + 1] - bg) * morphProgress : bg;
        const tb = hasTarget && targetColors ? bb + (targetColors[i3 + 2] - bb) * morphProgress : bb;

        colors[i3] = tr + (ACCENT_COLOR.r - tr) * accentMix;
        colors[i3 + 1] = tg + (ACCENT_COLOR.g - tg) * accentMix;
        colors[i3 + 2] = tb + (ACCENT_COLOR.b - tb) * accentMix;
      }
    }

    if (posDirty) {
      posAttr.needsUpdate = true;
    }
    if (needsColorUpdate) {
      colorAttr.needsUpdate = true;
      wasMorphedRef.current = morphProgress > 0.001;
    }
  });

  if (!geometry) return null;

  return (
    <points ref={pointsRef} geometry={geometry} frustumCulled={false}>
      <pointsMaterial
        ref={materialRef}
        size={isMobile ? 0.028 : 0.022}
        map={circleTexture}
        alphaTest={0.05}
        vertexColors
        transparent
        opacity={1}
        sizeAttenuation
        depthWrite
        onBeforeCompile={handleBeforeCompile}
        customProgramCacheKey={() => 'photo-dots-halftone-v1'}
      />
    </points>
  );
});

export default PhotoDots;
