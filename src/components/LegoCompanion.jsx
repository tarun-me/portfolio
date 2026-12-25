import { Component, memo, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { sampleGltfToTargetParticles } from '../utils/sampleGltfDots';

const SYMBIOTE_BLACK_COLOR = new THREE.Color().setRGB(0.004, 0.004, 0.006);

const LOOK_AT_LIMITS = {
  maxYaw: 0.45, // ~26 deg horizontal
  maxPitch: 0.25, // ~14 deg vertical
  yawGain: 0.55,
  pitchGain: 0.35,
  dampSpeed: 8,
  companionFollowSpeed: 9,
};

/**
 * ErrorBoundary around useGLTF so missing /my-lego.glb fails gracefully
 * without crashing the hero portrait or scroll choreography.
 */
class ModelErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error) {
    this.props.onError?.(error);
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback ?? null;
    }
    return this.props.children;
  }
}

function SolidLegoModel({
  src,
  particleCount,
  morphProgressRef,
  companionStateRef,
  isPausedRef,
  tooltipRef,
  legoHostRef,
  onSampled,
  onModelReady,
  onOpenContact,
  isMobile,
  reducedMotion,
}) {
  const gltf = useGLTF(src);
  const rootGroupRef = useRef(null);
  const idleGroupRef = useRef(null);
  const lookAtRef = useRef(null);
  const hoveredRef = useRef(false);
  const companionInitializedRef = useRef(false);
  const infectBlendLocalRef = useRef(0);

  // Keep latest callbacks in refs so sampling & click handlers never re-trigger effects on parent re-renders
  const onSampledRef = useRef(onSampled);
  onSampledRef.current = onSampled;
  const onModelReadyRef = useRef(onModelReady);
  onModelReadyRef.current = onModelReady;
  const onOpenContactRef = useRef(onOpenContact);
  onOpenContactRef.current = onOpenContact;

  const targetHeight = isMobile ? 2.35 : 2.65;
  const yOffset = isMobile ? 0.42 : 0.44;

  // Clone scene once, preserve original authentic materials/colors untouched, and offload raycasting
  const { clonedScene, normalization, materialsList, hitBoxSize } = useMemo(() => {
    const clone = gltf.scene.clone(true);
    clone.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const safeHeight = size.y > 0.0001 ? size.y : 1;
    const scale = targetHeight / safeHeight;

    const mats = [];
    clone.traverse((child) => {
      if (child.isMesh) {
        child.raycast = () => null;
        if (child.material) {
          const clonedMat = child.material.clone();
          clonedMat.transparent = true;
          clonedMat.opacity = 0;
          if (clonedMat.emissive) {
            clonedMat.emissive.setRGB(0, 0, 0);
            clonedMat.emissiveIntensity = 0;
          }
          clonedMat.userData.origColor = clonedMat.color
            ? clonedMat.color.clone()
            : null;
          clonedMat.userData.origRoughness =
            typeof clonedMat.roughness === 'number' ? clonedMat.roughness : null;
          clonedMat.userData.origMetalness =
            typeof clonedMat.metalness === 'number' ? clonedMat.metalness : null;
          clonedMat.userData.origEnvMapIntensity =
            typeof clonedMat.envMapIntensity === 'number'
              ? clonedMat.envMapIntensity
              : 1.05;
          clonedMat.needsUpdate = true;
          child.material = clonedMat;
          mats.push(clonedMat);
        }
      }
    });

    const hitW = Math.max(size.x * scale * 1.18, 0.85);
    const hitH = Math.max(size.y * scale * 1.04, 1.4);
    const hitD = Math.max(size.z * scale * 1.35, 0.75);

    return {
      clonedScene: clone,
      normalization: { center, scale },
      materialsList: mats,
      hitBoxSize: [hitW, hitH, hitD],
    };
  }, [gltf.scene, targetHeight]);

  // Run MeshSurfaceSampler strictly ONCE per unique (scene, particleCount, targetHeight, yOffset)
  const sampledKeyRef = useRef('');
  useEffect(() => {
    if (!particleCount || !gltf.scene) return;
    const key = `${gltf.scene.uuid}:${particleCount}:${targetHeight}:${yOffset}`;
    if (sampledKeyRef.current === key) return;
    sampledKeyRef.current = key;

    const sampled = sampleGltfToTargetParticles(gltf.scene, particleCount, {
      targetHeight,
      yOffset,
    });
    if (sampled) {
      onModelReadyRef.current?.();
      onSampledRef.current?.(sampled);
    }
  }, [gltf.scene, particleCount, targetHeight, yOffset]);

  const pointerInsideRef = useRef(false);

  useEffect(() => {
    const handleEnterOrMove = () => {
      pointerInsideRef.current = true;
    };
    const handleLeave = () => {
      pointerInsideRef.current = false;
    };

    window.addEventListener('pointermove', handleEnterOrMove, { passive: true });
    document.addEventListener('pointerenter', handleEnterOrMove, { passive: true });
    document.addEventListener('mouseleave', handleLeave, { passive: true });
    window.addEventListener('pointerleave', handleLeave, { passive: true });
    window.addEventListener('blur', handleLeave, { passive: true });

    return () => {
      window.removeEventListener('pointermove', handleEnterOrMove);
      document.removeEventListener('pointerenter', handleEnterOrMove);
      document.removeEventListener('mouseleave', handleLeave);
      window.removeEventListener('pointerleave', handleLeave);
      window.removeEventListener('blur', handleLeave);
    };
  }, []);

  useEffect(() => {
    return () => {
      document.body.style.cursor = 'auto';
      if (tooltipRef?.current) {
        tooltipRef.current.style.opacity = '0';
      }
      materialsList.forEach((m) => m.dispose?.());
    };
  }, [materialsList, tooltipRef]);

  const hoverScaleRef = useRef(1);
  const smoothCompRef = useRef({ x: 0, y: 0, z: 0, scale: 1, rotX: 0, rotY: 0 });
  const ndcProjVec = useMemo(() => new THREE.Vector3(), []);
  const edgeProjVec = useMemo(() => new THREE.Vector3(), []);
  const tooltipProjVec = useMemo(() => new THREE.Vector3(), []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const morphProgress = THREE.MathUtils.clamp(morphProgressRef?.current ?? 0, 0, 1);

    const solidOpacity =
      morphProgress <= 0.85 ? 0 : Math.min(1, (morphProgress - 0.85) / 0.15);

    const isSolidVisible = solidOpacity > 0.01;
    if (rootGroupRef.current) {
      rootGroupRef.current.visible = isSolidVisible;
    }

    if (legoHostRef?.current && (!isSolidVisible || !rootGroupRef.current)) {
      legoHostRef.current.visible = false;
    }

    const isModalOpen = Boolean(isPausedRef?.current);
    const activeHover = hoveredRef.current && isSolidVisible && !isModalOpen;

    if (!activeHover && hoveredRef.current && isModalOpen) {
      hoveredRef.current = false;
      document.body.style.cursor = 'auto';
    }

    // Update top-level floating tooltip outside <Canvas> with zero React re-renders
    if (tooltipRef?.current) {
      if (activeHover && rootGroupRef.current) {
        tooltipProjVec.set(0, yOffset + targetHeight * 0.56, 0);
        rootGroupRef.current.localToWorld(tooltipProjVec);
        tooltipProjVec.project(state.camera);
        const sx = (tooltipProjVec.x * 0.5 + 0.5) * state.size.width;
        const sy = (-tooltipProjVec.y * 0.5 + 0.5) * state.size.height;
        tooltipRef.current.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -100%)`;
        tooltipRef.current.style.opacity = '1';
      } else if (tooltipRef.current.style.opacity !== '0') {
        tooltipRef.current.style.opacity = '0';
      }
    }

    // Subtle scale cue on hover while preserving authentic LEGO colors/materials untouched
    const targetHoverScale = activeHover ? 1.04 : 1;
    const hoverSmooth = 1 - Math.exp(-10 * dt);
    hoverScaleRef.current = THREE.MathUtils.lerp(
      hoverScaleRef.current,
      targetHoverScale,
      hoverSmooth
    );

    const isInfected = Boolean(legoHostRef?.current?.isInfected) && isSolidVisible;
    const targetInfect = isInfected ? 1 : 0;
    const infectBlendRef = infectBlendLocalRef;
    const blendSpeed = isInfected ? 15 : 13;
    const blendAlpha = 1 - Math.exp(-blendSpeed * dt);
    infectBlendRef.current += (targetInfect - infectBlendRef.current) * blendAlpha;
    if (!isInfected && infectBlendRef.current < 0.002) {
      infectBlendRef.current = 0;
    }

    const t = infectBlendRef.current;
    const pulse = isInfected ? 0.45 * Math.sin(state.clock.elapsedTime * 5.2) : 0;

    for (let i = 0; i < materialsList.length; i++) {
      const mat = materialsList[i];
      const ud = mat.userData;
      mat.opacity = solidOpacity;
      mat.depthWrite = solidOpacity > 0.6;

      if (mat.color && ud.origColor) {
        mat.color.copy(ud.origColor).lerp(SYMBIOTE_BLACK_COLOR, t);
      }
      if (ud.origRoughness !== null) {
        mat.roughness = ud.origRoughness + (0.08 - ud.origRoughness) * t;
      }
      if (ud.origMetalness !== null) {
        mat.metalness = ud.origMetalness + (0.4 - ud.origMetalness) * t;
      }
      if ('clearcoat' in mat && typeof mat.clearcoat === 'number') {
        mat.clearcoat = t;
        mat.clearcoatRoughness = 0.08;
      }
      if ('envMapIntensity' in mat) {
        const baseEnv = ud.origEnvMapIntensity ?? 1.05;
        const targetEnv = 2.6 + pulse;
        mat.envMapIntensity = baseEnv + (targetEnv - baseEnv) * t;
      }
    }

    if (!isSolidVisible || !rootGroupRef.current) {
      companionInitializedRef.current = false;
      return;
    }

    // Frame-rate-independent damping on companion position, scale, and rotation
    const targetComp = companionStateRef.current;
    const smoothComp = smoothCompRef.current;
    if (!companionInitializedRef.current) {
      smoothComp.x = targetComp.x;
      smoothComp.y = targetComp.y;
      smoothComp.z = targetComp.z;
      smoothComp.scale = targetComp.scale;
      smoothComp.rotX = targetComp.rotX;
      smoothComp.rotY = targetComp.rotY;
      companionInitializedRef.current = true;
    } else {
      const followSmooth = 1 - Math.exp(-LOOK_AT_LIMITS.companionFollowSpeed * dt);
      smoothComp.x = THREE.MathUtils.lerp(smoothComp.x, targetComp.x, followSmooth);
      smoothComp.y = THREE.MathUtils.lerp(smoothComp.y, targetComp.y, followSmooth);
      smoothComp.z = THREE.MathUtils.lerp(smoothComp.z, targetComp.z, followSmooth);
      smoothComp.scale = THREE.MathUtils.lerp(smoothComp.scale, targetComp.scale, followSmooth);
      smoothComp.rotX = THREE.MathUtils.lerp(smoothComp.rotX, targetComp.rotX, followSmooth);
      smoothComp.rotY = THREE.MathUtils.lerp(smoothComp.rotY, targetComp.rotY, followSmooth);
    }

    rootGroupRef.current.position.set(smoothComp.x, smoothComp.y, smoothComp.z);
    const finalScale = smoothComp.scale * hoverScaleRef.current;
    rootGroupRef.current.scale.setScalar(finalScale);
    rootGroupRef.current.rotation.set(smoothComp.rotX, smoothComp.rotY, 0);

    // Update screen-space LEGO host bounds for idle VenomSymbiote detection
    if (legoHostRef?.current && isSolidVisible && !isModalOpen) {
      ndcProjVec.set(0, yOffset, 0);
      rootGroupRef.current.localToWorld(ndcProjVec);
      ndcProjVec.project(state.camera);
      const cx = (ndcProjVec.x * 0.5 + 0.5) * state.size.width;
      const cy = (-ndcProjVec.y * 0.5 + 0.5) * state.size.height;

      edgeProjVec.set(hitBoxSize[0] * 0.5, yOffset + hitBoxSize[1] * 0.5, 0);
      rootGroupRef.current.localToWorld(edgeProjVec);
      edgeProjVec.project(state.camera);
      const rx = Math.max(24, Math.abs((edgeProjVec.x * 0.5 + 0.5) * state.size.width - cx));
      const ry = Math.max(36, Math.abs((-edgeProjVec.y * 0.5 + 0.5) * state.size.height - cy));

      const lh = legoHostRef.current;
      lh.visible = true;
      lh.cx = cx;
      lh.cy = cy;
      lh.left = cx - rx;
      lh.right = cx + rx;
      lh.top = cy - ry;
      lh.bottom = cy + ry;
    } else if (legoHostRef?.current) {
      legoHostRef.current.visible = false;
    }

    // Subtle continuous idle floating bob and gentle alive rotation (skipped if reduced motion)
    if (idleGroupRef.current) {
      if (reducedMotion) {
        idleGroupRef.current.position.y = 0;
        idleGroupRef.current.rotation.y = 0;
        idleGroupRef.current.rotation.z = 0;
      } else {
        const t = state.clock.elapsedTime;
        idleGroupRef.current.position.y = Math.sin(t * 1.8) * 0.045;
        idleGroupRef.current.rotation.y = Math.sin(t * 0.9) * 0.11;
        idleGroupRef.current.rotation.z = Math.cos(t * 1.1) * 0.018;
      }
    }

    // Smooth cursor look-at on nested lookAtRef group (keeps outer alignment locked)
    if (lookAtRef.current) {
      let targetYaw = 0;
      let targetPitch = 0;

      if (pointerInsideRef.current && !isModalOpen) {
        lookAtRef.current.getWorldPosition(ndcProjVec);
        ndcProjVec.project(state.camera);

        const dx = state.pointer.x - ndcProjVec.x;
        const dy = state.pointer.y - ndcProjVec.y;

        targetYaw = THREE.MathUtils.clamp(
          dx * LOOK_AT_LIMITS.yawGain,
          -LOOK_AT_LIMITS.maxYaw,
          LOOK_AT_LIMITS.maxYaw
        );
        targetPitch = THREE.MathUtils.clamp(
          -dy * LOOK_AT_LIMITS.pitchGain,
          -LOOK_AT_LIMITS.maxPitch,
          LOOK_AT_LIMITS.maxPitch
        );
      }

      const lookSmooth = 1 - Math.exp(-LOOK_AT_LIMITS.dampSpeed * dt);
      lookAtRef.current.rotation.y = THREE.MathUtils.lerp(
        lookAtRef.current.rotation.y,
        targetYaw,
        lookSmooth
      );
      lookAtRef.current.rotation.x = THREE.MathUtils.lerp(
        lookAtRef.current.rotation.x,
        targetPitch,
        lookSmooth
      );
      lookAtRef.current.rotation.z = 0;
    }
  });

  const { center, scale } = normalization;

  return (
    <group ref={rootGroupRef} visible={false}>
      <group ref={idleGroupRef}>
        <group ref={lookAtRef} position={[0, yOffset, 0]}>
          <group
            position={[-center.x * scale, -center.y * scale, -center.z * scale]}
            scale={scale}
          >
            <primitive object={clonedScene} />
          </group>
        </group>
      </group>

      {/* Single 12-triangle hit proxy box so hover/click never raycasts high-poly GLB triangles */}
      <mesh
        position={[0, yOffset, 0]}
        onPointerOver={(e) => {
          if (isPausedRef?.current || (morphProgressRef?.current ?? 0) < 0.88) return;
          e.stopPropagation();
          hoveredRef.current = true;
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          hoveredRef.current = false;
          document.body.style.cursor = 'auto';
        }}
        onClick={(e) => {
          if (isPausedRef?.current || (morphProgressRef?.current ?? 0) < 0.88) return;
          if (e.delta > 6) return;
          e.stopPropagation();
          hoveredRef.current = false;
          document.body.style.cursor = 'auto';
          if (tooltipRef?.current) {
            tooltipRef.current.style.opacity = '0';
          }
          onOpenContactRef.current?.();
        }}
      >
        <boxGeometry args={hitBoxSize} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}

/**
 * Neutral studio lighting rig keeping the 3D LEGO's authentic original colors untouched
 * + normalized GLB companion loader with pre-flight asset check, Suspense, and error isolation.
 */
const LegoCompanion = memo(function LegoCompanion({
  src = '/my-lego.glb',
  particleCount = 0,
  morphProgressRef,
  companionStateRef,
  isPausedRef,
  tooltipRef,
  legoHostRef,
  onSampled,
  onModelStatus,
  onOpenContact,
  isMobile = false,
  reducedMotion = false,
  isLightMode = false,
}) {
  const [canLoadModel, setCanLoadModel] = useState(false);

  const onModelStatusRef = useRef(onModelStatus);
  onModelStatusRef.current = onModelStatus;

  useEffect(() => {
    let cancelled = false;
    fetch(src, { method: 'HEAD' })
      .then((res) => {
        if (cancelled) return;
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && !contentType.includes('text/html')) {
          setCanLoadModel(true);
        } else {
          setCanLoadModel(false);
          onModelStatusRef.current?.('missing');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCanLoadModel(false);
          onModelStatusRef.current?.('missing');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [src]);

  return (
    <>
      <Environment resolution={256} frames={1}>
        <Lightformer
          form="rect"
          intensity={isLightMode ? 3.2 : 2.5}
          position={[0, 4, 3]}
          scale={[6, 3, 1]}
          rotation={[Math.PI / 4, 0, 0]}
          color="#ffffff"
        />
        <Lightformer
          form="rect"
          intensity={1.5}
          position={[-4, 1, -2]}
          scale={[4, 6, 1]}
          rotation={[0, Math.PI / 2, 0]}
          color="#f4f4f5"
        />
        <Lightformer
          form="rect"
          intensity={1.5}
          position={[4, 0, -2]}
          scale={[4, 6, 1]}
          rotation={[0, -Math.PI / 2, 0]}
          color="#e4e4e7"
        />
        <Lightformer
          form="ring"
          intensity={1.4}
          position={[0, -3, 2]}
          scale={4}
          rotation={[-Math.PI / 2, 0, 0]}
          color="#ffffff"
        />
      </Environment>
      <ambientLight intensity={isLightMode ? 0.9 : 0.62} />
      <directionalLight position={[3.5, 4, 3]} intensity={isLightMode ? 2.1 : 1.85} color="#ffffff" />
      <directionalLight position={[-3.5, 2, 2.5]} intensity={0.8} color="#f4f4f5" />

      {canLoadModel && (
        <ModelErrorBoundary
          onError={(err) => {
            console.warn('[LegoCompanion] Failed to load GLB model:', err?.message);
            onModelStatusRef.current?.('missing', err?.message);
          }}
        >
          <Suspense fallback={null}>
            <SolidLegoModel
              src={src}
              particleCount={particleCount}
              morphProgressRef={morphProgressRef}
              companionStateRef={companionStateRef}
              isPausedRef={isPausedRef}
              tooltipRef={tooltipRef}
              legoHostRef={legoHostRef}
              onSampled={onSampled}
              onModelReady={() => onModelStatusRef.current?.('ready')}
              onOpenContact={onOpenContact}
              isMobile={isMobile}
              reducedMotion={reducedMotion}
            />
          </Suspense>
        </ModelErrorBoundary>
      )}
    </>
  );
});

// Preload GLB asset at module evaluation so it is warm when Stage 2 morph begins
useGLTF.preload('/my-lego.glb');

export default LegoCompanion;
