import { memo, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createCircleTexture } from '../utils/createCircleTexture';

/**
 * Slow-drifting dark-mode atmospheric dust & Industrial Orange ash spores (~84 particles).
 * Respects reduced-motion preferences and pauses when modals are open.
 */
const UpsideDownSpores = memo(function UpsideDownSpores({
  count = 84,
  isPausedRef = null,
  reducedMotion = false,
  isLightMode = false,
}) {
  const pointsRef = useRef(null);
  const texture = useMemo(() => createCircleTexture(32), []);

  useEffect(() => () => texture.dispose(), [texture]);

  const { geometry, speeds } = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const driftSpeeds = new Float32Array(count * 3);
    const color = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      positions[i3] = (Math.random() - 0.5) * 9.5;
      positions[i3 + 1] = (Math.random() - 0.5) * 6.5;
      positions[i3 + 2] = -0.7 - Math.random() * 2.5;

      driftSpeeds[i3] = (Math.random() - 0.5) * 0.075;
      driftSpeeds[i3 + 1] = 0.04 + Math.random() * 0.09;
      driftSpeeds[i3 + 2] = Math.random() * Math.PI * 2;

      const isAccent = Math.random() < 0.36;
      if (isAccent) {
        color.setRGB(1.0, 0.32, 0.04, THREE.SRGBColorSpace);
      } else {
        const ash = 0.45 + Math.random() * 0.35;
        color.setRGB(ash, ash * 0.94, ash * 0.92, THREE.SRGBColorSpace);
      }

      colors[i3] = color.r;
      colors[i3 + 1] = color.g;
      colors[i3 + 2] = color.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return { geometry: geo, speeds: driftSpeeds };
  }, [count]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((state, delta) => {
    if (isLightMode || reducedMotion || isPausedRef?.current) return;

    const dt = Math.min(delta, 0.05);
    const posAttr = geometry.attributes.position;
    const arr = posAttr.array;
    const t = state.clock.elapsedTime;

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      arr[i3] += Math.sin(t * 0.65 + speeds[i3 + 2]) * 0.0018 + speeds[i3] * dt;
      arr[i3 + 1] += speeds[i3 + 1] * dt;

      if (arr[i3 + 1] > 3.4) {
        arr[i3 + 1] = -3.4;
        arr[i3] = (Math.random() - 0.5) * 9.5;
      }
    }

    posAttr.needsUpdate = true;
  });

  return (
    <points ref={pointsRef} geometry={geometry} visible={!isLightMode} frustumCulled={false}>
      <pointsMaterial
        size={0.044}
        map={texture}
        vertexColors
        transparent
        opacity={0.78}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        sizeAttenuation
      />
    </points>
  );
});

export default UpsideDownSpores;
