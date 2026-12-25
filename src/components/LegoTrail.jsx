import { memo, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createCircleTexture } from '../utils/createCircleTexture';

const MAX_TRAIL_PARTICLES = 72;

/**
 * Lightweight pooled Industrial Orange ember particle trail emitted behind the solid 3D LEGO
 * when it glides or rotates across sections. Allocates zero objects inside useFrame.
 */
const LegoTrail = memo(function LegoTrail({
  companionStateRef,
  morphProgressRef,
  isPausedRef,
  isMobile = false,
  reducedMotion = false,
}) {
  const pointsRef = useRef(null);
  const texture = useMemo(() => createCircleTexture(32), []);

  useEffect(() => () => texture.dispose(), [texture]);

  const pool = useMemo(() => {
    const positions = new Float32Array(MAX_TRAIL_PARTICLES * 3);
    const colors = new Float32Array(MAX_TRAIL_PARTICLES * 3);
    const velocities = new Float32Array(MAX_TRAIL_PARTICLES * 3);
    const life = new Float32Array(MAX_TRAIL_PARTICLES);
    const maxLife = new Float32Array(MAX_TRAIL_PARTICLES);
    const baseColors = new Float32Array(MAX_TRAIL_PARTICLES * 3);

    // Park inactive particles far off-screen
    for (let i = 0; i < MAX_TRAIL_PARTICLES; i++) {
      positions[i * 3 + 1] = -999;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    return {
      geometry: geo,
      positions,
      colors,
      velocities,
      life,
      maxLife,
      baseColors,
    };
  }, []);

  useEffect(() => () => pool.geometry.dispose(), [pool]);

  const trackerRef = useRef({
    initialized: false,
    prevX: 0,
    prevY: 0,
    prevZ: 0,
    prevRotY: 0,
    cursor: 0,
    seed: 13.37,
  });

  useFrame((_, delta) => {
    if (reducedMotion || isPausedRef?.current) return;

    const dt = Math.min(delta, 0.05);
    const morphProgress = morphProgressRef?.current ?? 0;
    const isSolidVisible = morphProgress > 0.85;

    const comp = companionStateRef.current;
    const yOffset = isMobile ? 0.42 : 0.44;
    const worldX = comp.x;
    const worldY = comp.y + yOffset * comp.scale;
    const worldZ = comp.z;

    const tr = trackerRef.current;
    const { positions, colors, velocities, life, maxLife, baseColors } = pool;

    let emitCount = 0;
    let dx = 0;
    let dy = 0;
    let dz = 0;

    if (isSolidVisible) {
      if (!tr.initialized) {
        tr.prevX = worldX;
        tr.prevY = worldY;
        tr.prevZ = worldZ;
        tr.prevRotY = comp.rotY;
        tr.initialized = true;
      } else {
        dx = worldX - tr.prevX;
        dy = worldY - tr.prevY;
        dz = worldZ - tr.prevZ;
        const moveDist = Math.hypot(dx, dy, dz);
        const rotDelta = Math.abs(comp.rotY - tr.prevRotY);

        if (moveDist > 0.004 || rotDelta > 0.008) {
          emitCount = moveDist > 0.03 ? 3 : moveDist > 0.012 ? 2 : 1;
        }

        tr.prevX = worldX;
        tr.prevY = worldY;
        tr.prevZ = worldZ;
        tr.prevRotY = comp.rotY;
      }
    } else {
      tr.initialized = false;
    }

    // Spawn sparse trailing particles behind the LEGO's glide vector
    for (let e = 0; e < emitCount; e++) {
      const idx = tr.cursor;
      tr.cursor = (tr.cursor + 1) % MAX_TRAIL_PARTICLES;

      // Fast deterministic pseudo-random numbers without allocating arrays/objects
      tr.seed = (tr.seed * 9301 + 49297) % 233280;
      const r1 = tr.seed / 233280 - 0.5;
      tr.seed = (tr.seed * 9301 + 49297) % 233280;
      const r2 = tr.seed / 233280 - 0.5;
      tr.seed = (tr.seed * 9301 + 49297) % 233280;
      const r3 = tr.seed / 233280 - 0.5;

      const spread = 0.24 * comp.scale;
      const i3 = idx * 3;
      positions[i3] = worldX + r1 * spread;
      positions[i3 + 1] = worldY + r2 * spread * 1.4;
      positions[i3 + 2] = worldZ - 0.08 + r3 * spread * 0.5;

      velocities[i3] = -dx * 2.4 + r1 * 0.35;
      velocities[i3 + 1] = -dy * 2.4 + 0.14 + r2 * 0.28;
      velocities[i3 + 2] = -dz * 2.0 + r3 * 0.2;

      const ttl = 0.48 + Math.abs(r1) * 0.28;
      life[idx] = ttl;
      maxLife[idx] = ttl;

      // Signal Orange / warm ember hues in linear space
      if (r3 > 0.15) {
        baseColors[i3] = 1.0;
        baseColors[i3 + 1] = 0.44;
        baseColors[i3 + 2] = 0.1;
      } else {
        baseColors[i3] = 1.0;
        baseColors[i3 + 1] = 0.24;
        baseColors[i3 + 2] = 0.02;
      }
    }

    let anyAlive = emitCount > 0;

    for (let i = 0; i < MAX_TRAIL_PARTICLES; i++) {
      if (life[i] <= 0) continue;

      life[i] -= dt;
      const i3 = i * 3;

      if (life[i] <= 0) {
        life[i] = 0;
        positions[i3 + 1] = -999;
        colors[i3] = 0;
        colors[i3 + 1] = 0;
        colors[i3 + 2] = 0;
        anyAlive = true;
        continue;
      }

      positions[i3] += velocities[i3] * dt;
      positions[i3 + 1] += velocities[i3 + 1] * dt;
      positions[i3 + 2] += velocities[i3 + 2] * dt;

      velocities[i3] *= 0.96;
      velocities[i3 + 1] *= 0.96;
      velocities[i3 + 2] *= 0.96;

      const fade = life[i] / maxLife[i];
      const intensity = fade * fade;
      colors[i3] = baseColors[i3] * intensity;
      colors[i3 + 1] = baseColors[i3 + 1] * intensity;
      colors[i3 + 2] = baseColors[i3 + 2] * intensity;
      anyAlive = true;
    }

    if (anyAlive) {
      pool.geometry.attributes.position.needsUpdate = true;
      pool.geometry.attributes.color.needsUpdate = true;
    }
  });

  if (reducedMotion) return null;

  return (
    <points ref={pointsRef} geometry={pool.geometry} frustumCulled={false}>
      <pointsMaterial
        size={isMobile ? 0.055 : 0.068}
        map={texture}
        vertexColors
        transparent
        opacity={0.95}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        sizeAttenuation
      />
    </points>
  );
});

export default LegoTrail;
