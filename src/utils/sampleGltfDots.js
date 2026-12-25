import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';

/**
 * Computes total world-space surface area of a mesh so multi-part GLB models
 * (head, torso, legs) are sampled proportionally to their actual size.
 */
function computeMeshWorldSurfaceArea(mesh) {
  const geometry = mesh.geometry;
  if (!geometry || !geometry.attributes?.position) return 0;

  const pos = geometry.attributes.position;
  const index = geometry.index;
  const matrix = mesh.matrixWorld;

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const cross = new THREE.Vector3();

  let area = 0;
  const triCount = index ? index.count / 3 : pos.count / 3;

  for (let i = 0; i < triCount; i++) {
    const i0 = index ? index.getX(i * 3) : i * 3;
    const i1 = index ? index.getX(i * 3 + 1) : i * 3 + 1;
    const i2 = index ? index.getX(i * 3 + 2) : i * 3 + 2;

    a.fromBufferAttribute(pos, i0).applyMatrix4(matrix);
    b.fromBufferAttribute(pos, i1).applyMatrix4(matrix);
    c.fromBufferAttribute(pos, i2).applyMatrix4(matrix);

    ab.subVectors(b, a);
    ac.subVectors(c, a);
    cross.crossVectors(ab, ac);
    area += cross.length() * 0.5;
  }

  return area;
}

/**
 * Normalizes a GLB scene to match the portrait's center and world height,
 * then samples `targetCount` surface points across all child meshes weighted by area.
 */
export function sampleGltfToTargetParticles(
  gltfScene,
  targetCount,
  { targetHeight = 2.65, yOffset = 0.44 } = {}
) {
  if (!gltfScene || !targetCount) return null;

  gltfScene.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(gltfScene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const safeHeight = size.y > 0.0001 ? size.y : 1;
  const normalizeScale = targetHeight / safeHeight;

  const meshes = [];
  let totalArea = 0;

  gltfScene.traverse((child) => {
    if (child.isMesh && child.geometry?.attributes?.position) {
      const area = computeMeshWorldSurfaceArea(child);
      if (area > 0) {
        meshes.push({ mesh: child, area });
        totalArea += area;
      }
    }
  });

  if (meshes.length === 0 || totalArea <= 0) {
    return null;
  }

  const positions = new Float32Array(targetCount * 3);
  const colors = new Float32Array(targetCount * 3);
  const sampledPos = new THREE.Vector3();
  const tmpColor = new THREE.Color();

  // Allocate exact counts per mesh weighted by surface area
  let cursor = 0;
  for (let m = 0; m < meshes.length; m++) {
    const { mesh, area } = meshes[m];
    const isLast = m === meshes.length - 1;
    const meshSampleCount = isLast
      ? targetCount - cursor
      : Math.max(1, Math.round((area / totalArea) * targetCount));

    const sampler = new MeshSurfaceSampler(mesh).build();
    const matColor = mesh.material?.color
      ? mesh.material.color
      : tmpColor.set('#e4e4e7');

    for (let s = 0; s < meshSampleCount && cursor < targetCount; s++) {
      sampler.sample(sampledPos);
      // Transform local mesh point -> GLB world -> normalized portrait space
      sampledPos.applyMatrix4(mesh.matrixWorld);
      sampledPos.sub(center).multiplyScalar(normalizeScale);
      sampledPos.y += yOffset;

      const i3 = cursor * 3;
      positions[i3] = sampledPos.x;
      positions[i3 + 1] = sampledPos.y;
      positions[i3 + 2] = sampledPos.z;

      colors[i3] = Math.min(1, matColor.r * 1.15);
      colors[i3 + 1] = Math.min(1, matColor.g * 1.15);
      colors[i3 + 2] = Math.min(1, matColor.b * 1.15);

      cursor++;
    }
  }

  return {
    positions,
    colors,
    normalization: {
      center: center.toArray(),
      scale: normalizeScale,
      yOffset,
    },
  };
}
