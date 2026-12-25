import * as THREE from 'three';

/**
 * Samples an image onto a hidden 2D canvas and converts non-transparent pixels
 * into typed arrays ready for a Three.js BufferGeometry <points> cloud.
 */
export function sampleImageToParticles(
  src,
  {
    gridSize = 250,
    alphaThreshold = 128,
    worldHeight = 3.05,
    zDepthScale = 0.28,
    yOffset = 0.44,
    brightnessBoost = 1.28,
    darkLift = 0.025,
  } = {}
) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = gridSize;
        canvas.height = gridSize;

        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          reject(new Error('2D canvas context unavailable'));
          return;
        }

        ctx.clearRect(0, 0, gridSize, gridSize);

        // Fit portrait proportionally inside the square sampling grid
        const fitScale = Math.min(gridSize / img.width, gridSize / img.height);
        const drawWidth = img.width * fitScale;
        const drawHeight = img.height * fitScale;
        const offsetX = (gridSize - drawWidth) / 2;
        const offsetY = (gridSize - drawHeight) / 2;

        ctx.drawImage(img, offsetX, offsetY, drawWidth, drawHeight);

        const { data } = ctx.getImageData(0, 0, gridSize, gridSize);
        const validPixels = [];
        const tmpColor = new THREE.Color();
        const tmpRawColor = new THREE.Color();

        for (let y = 0; y < gridSize; y++) {
          for (let x = 0; x < gridSize; x++) {
            const idx = (y * gridSize + x) * 4;
            const alpha = data[idx + 3];
            if (alpha <= alphaThreshold) continue;

            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];

            // Normalized coordinates centered around (0, 0)
            const nx = (x + 0.5) / gridSize - 0.5;
            const ny = 0.5 - (y + 0.5) / gridSize;

            const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

            // Gently lift brightness/contrast so dark hair and eyes stay crisp against #09090b
            const boostedR = Math.min(1, (r / 255) * brightnessBoost + darkLift);
            const boostedG = Math.min(1, (g / 255) * brightnessBoost + darkLift);
            const boostedB = Math.min(1, (b / 255) * brightnessBoost + darkLift);

            tmpColor.setRGB(boostedR, boostedG, boostedB, THREE.SRGBColorSpace);
            tmpRawColor.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);

            validPixels.push({
              x: nx * worldHeight,
              y: ny * worldHeight + yOffset,
              z: (luminance - 0.45) * zDepthScale,
              r: tmpColor.r,
              g: tmpColor.g,
              b: tmpColor.b,
              rawR: tmpRawColor.r,
              rawG: tmpRawColor.g,
              rawB: tmpRawColor.b,
              lum: luminance,
            });
          }
        }

        if (validPixels.length === 0) {
          reject(new Error('No opaque pixels found in portrait image'));
          return;
        }

        const count = validPixels.length;
        const positions = new Float32Array(count * 3);
        const basePositions = new Float32Array(count * 3);
        const colors = new Float32Array(count * 3);
        const baseColors = new Float32Array(count * 3);
        const rawColors = new Float32Array(count * 3);
        const luminances = new Float32Array(count);
        const swirlSeeds = new Float32Array(count * 3);

        for (let i = 0; i < count; i++) {
          const p = validPixels[i];
          const i3 = i * 3;
          positions[i3] = p.x;
          positions[i3 + 1] = p.y;
          positions[i3 + 2] = p.z;

          basePositions[i3] = p.x;
          basePositions[i3 + 1] = p.y;
          basePositions[i3 + 2] = p.z;

          colors[i3] = p.r;
          colors[i3 + 1] = p.g;
          colors[i3 + 2] = p.b;

          baseColors[i3] = p.r;
          baseColors[i3 + 1] = p.g;
          baseColors[i3 + 2] = p.b;

          rawColors[i3] = p.rawR;
          rawColors[i3 + 1] = p.rawG;
          rawColors[i3 + 2] = p.rawB;

          luminances[i] = p.lum;

          // Deterministic swirl scatter offsets for Stage 2 ember morph transition
          const hash1 = Math.sin(i * 12.9898 + p.x * 78.233) * 43758.5453;
          const hash2 = Math.sin(i * 39.346 + p.y * 11.135) * 24634.6345;
          const f1 = hash1 - Math.floor(hash1);
          const f2 = hash2 - Math.floor(hash2);
          swirlSeeds[i3] = f1 * Math.PI * 2; // swirl angle
          swirlSeeds[i3 + 1] = 0.25 + f2 * 0.75; // swirl radial amplitude
          swirlSeeds[i3 + 2] = (f1 - 0.5) * 1.4; // z scatter
        }

        resolve({
          positions,
          basePositions,
          colors,
          baseColors,
          rawColors,
          luminances,
          swirlSeeds,
          count,
        });
      } catch (err) {
        reject(err);
      }
    };

    img.onerror = () => {
      reject(new Error(`Failed to load portrait asset at ${src}`));
    };

    img.src = src;
  });
}

/**
 * Generates a lightweight procedural dot silhouette as a safe fallback
 * when /me.png is missing or fails to load.
 */
export function createFallbackParticles(count = 2400) {
  const positions = new Float32Array(count * 3);
  const basePositions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const baseColors = new Float32Array(count * 3);
  const rawColors = new Float32Array(count * 3);
  const luminances = new Float32Array(count);
  const swirlSeeds = new Float32Array(count * 3);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const t = i / count;
    const angle = i * 2.39996323;
    const radius = 0.35 + Math.sqrt(t) * 1.15;

    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius + 0.1;
    const z = Math.sin(radius * 4) * 0.12;

    positions[i3] = x;
    positions[i3 + 1] = y;
    positions[i3 + 2] = z;

    basePositions[i3] = x;
    basePositions[i3 + 1] = y;
    basePositions[i3 + 2] = z;

    const glow = 0.45 + (1 - t) * 0.55;
    const sr = glow;
    const sg = 0.12 * glow;
    const sb = 0.14 * glow;
    tmpColor.setRGB(sr, sg, sb, THREE.SRGBColorSpace);
    colors[i3] = tmpColor.r;
    colors[i3 + 1] = tmpColor.g;
    colors[i3 + 2] = tmpColor.b;

    baseColors[i3] = tmpColor.r;
    baseColors[i3 + 1] = tmpColor.g;
    baseColors[i3 + 2] = tmpColor.b;

    rawColors[i3] = tmpColor.r;
    rawColors[i3 + 1] = tmpColor.g;
    rawColors[i3 + 2] = tmpColor.b;

    luminances[i] = 0.299 * sr + 0.587 * sg + 0.114 * sb;

    swirlSeeds[i3] = angle;
    swirlSeeds[i3 + 1] = 0.4 + t * 0.5;
    swirlSeeds[i3 + 2] = (t - 0.5) * 1.2;
  }

  return { positions, basePositions, colors, baseColors, rawColors, luminances, swirlSeeds, count };
}
