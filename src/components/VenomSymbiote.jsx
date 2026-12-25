import { memo, useEffect, useRef } from 'react';

const IDLE_THRESHOLD_SEC = 1.0;

const VERTEX_SHADER = `
attribute vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `
precision highp float;

uniform vec2 iResolution;
uniform vec2 iOriginPx;
uniform float iPxPerUnit;
uniform float iTime;
uniform float iIsLight;
uniform float iGlobalAlpha;
uniform float iSinkFactor;
uniform float iWakeFlare;
uniform float iHasTethers;
uniform float iContainActive;  // 0..1 glass-tube SDF squeeze factor
uniform vec4 iGlassBox;        // xy = inner glass center (world units), zw = half width/height
uniform vec4 iPinchSpec;       // xy = focal bulge center (world units), z = pre-snap 0..1, w = pinch active 0..1
uniform vec4 iLobes[4];        // xyz = flattened cohesive amoeba lobes, w = radius
uniform vec4 iStreamCP1[6];    // xyz = radial tendril Bezier CP1, w = active flag
uniform vec4 iStreamCP2[6];    // xyz = radial tendril Bezier CP2, w = thickness scale
uniform vec4 iStreamTips[6];   // xyz = radial tendril tip pos, w = foot grip/tip scale
uniform vec4 iTethers[8];      // xy = sticky strand anchor/recoil pos, z = tension 0..1, w = encoded weight (>1 primary)

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float smax(float a, float b, float k) {
  return -smin(-a, -b, k);
}

float sdCapsule(vec3 p, vec3 a, vec3 b, float r1, float r2) {
  vec3 pa = p - a;
  vec3 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
  return length(pa - ba * h) - mix(r1, r2, h);
}

// Flattened tar lobe hugging the screen plane cleanly (wider in XY, lower in Z)
float sdTarLobe(vec3 p, vec3 center, float r) {
  vec3 q = p - center;
  q.z *= 1.52;
  return (length(q) - r) * 0.65;
}

float sdRoundBox2D(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float gyroid(vec3 p) {
  return dot(sin(p), cos(p.yzx));
}

vec3 cubicBezier(vec3 p0, vec3 p1, vec3 p2, vec3 p3, float t) {
  float u = 1.0 - t;
  float tt = t * t;
  float uu = u * u;
  return (uu * u) * p0 + (3.0 * uu * t) * p1 + (3.0 * u * tt) * p2 + (tt * t) * p3;
}

float mapBase(vec3 p) {
  float d = sdTarLobe(p, iLobes[0].xyz, iLobes[0].w);
  d = smin(d, sdTarLobe(p, iLobes[1].xyz, iLobes[1].w), 0.185);
  d = smin(d, sdTarLobe(p, iLobes[2].xyz, iLobes[2].w), 0.185);
  d = smin(d, sdTarLobe(p, iLobes[3].xyz, iLobes[3].w), 0.195);

  // 6 curved grappling tendrils anchored strictly inside core center
  vec3 b0 = iLobes[0].xyz;
  for (int j = 0; j < 6; j++) {
    float activeS = iStreamCP1[j].w;
    if (activeS > 0.01) {
      vec3 b1 = iStreamCP1[j].xyz;
      vec3 b2 = iStreamCP2[j].xyz;
      vec3 b3 = iStreamTips[j].xyz;

      vec2 midXY = (b0.xy + b3.xy) * 0.5;
      float halfSpan = length(b3.xy - b0.xy) * 0.5 + 0.58;
      if (length(p.xy - midXY) < halfSpan) {
        float thickMul = max(0.45, iStreamCP2[j].w);
        float tipParam = iStreamTips[j].w;
        float rBase = 0.158 * thickMul * activeS;
        float rTip = max(0.018, 0.03 * tipParam) * activeS;

        vec3 prevPt = b0;
        float prevR = rBase;
        float streamD = 10.0;

        for (int stepIdx = 1; stepIdx <= 4; stepIdx++) {
          float t = float(stepIdx) * 0.25;
          vec3 nextPt = cubicBezier(b0, b1, b2, b3, t);
          float nextR = mix(rBase, rTip, pow(t, 1.12));
          float segD = sdCapsule(p, prevPt, nextPt, prevR, nextR);
          streamD = min(streamD, segD);
          prevPt = nextPt;
          prevR = nextR;
        }

        // Subtle gripping pad meniscus where a tendril foot is strictly pinned to the surface
        if (tipParam > 1.02) {
          float gripPad = sdTarLobe(p, b3, (0.068 + 0.024 * (tipParam - 1.0)) * activeS);
          streamD = smin(streamD, gripPad, 0.075);
        }

        d = smin(d, streamD, 0.135);
      }
    }
  }

  // Melted-root webbed glossy tar strands (ONLY spawned from real hosted objects)
  if (iHasTethers > 0.5) {
    float strandsD = 10.0;
    vec3 prevAnchor = vec3(0.0);
    vec3 prevCorePt = vec3(0.0);
    float prevWeight = 0.0;
    float prevTension = 0.0;

    for (int tIdx = 0; tIdx < 8; tIdx++) {
      float rawW = iTethers[tIdx].w;
      if (rawW > 0.005) {
        float isPrimary = rawW > 1.0 ? 1.0 : 0.0;
        float weight = isPrimary > 0.5 ? (rawW - 1.0) : rawW;
        float tension = clamp(iTethers[tIdx].z, 0.0, 1.0);

        vec3 hostPos = vec3(iTethers[tIdx].xy, 0.014);
        vec2 spanXY = hostPos.xy - iLobes[0].xy;
        float spanLen = length(spanXY);
        vec2 dir = spanLen > 0.001 ? spanXY / spanLen : vec2(1.0, 0.0);
        vec2 perp = vec2(-dir.y, dir.x);
        vec3 a = vec3(iLobes[0].xy + dir * min(spanLen * 0.22, iLobes[0].w * 0.42), iLobes[0].z * 0.5);

        vec2 segMid = (a.xy + hostPos.xy) * 0.5;
        if (length(p.xy - segMid) < spanLen * 0.5 + 0.65) {
          float archDir = mod(float(tIdx), 2.0) > 0.5 ? 1.0 : -1.0;
          // Bow flattens tautly as tension climbs toward snap limit
          float bowAmp = (isPrimary > 0.5 ? 0.026 : 0.062) * (1.0 - 0.72 * tension) * min(1.0, spanLen * 0.7);

          vec3 ba = hostPos - a;
          float baDot = max(dot(ba, ba), 1e-5);
          float s = clamp(dot(p - a, ba) / baDot, 0.0, 1.0);
          float pinch = sin(3.14159265 * s);

          // Concave flared melted-tar roots glued to the host border + pronounced center-thinning
          float rootFlare = pow(smoothstep(0.62, 1.0, s), 1.85);
          float amoebaFlare = pow(1.0 - smoothstep(0.0, 0.30, s), 1.75);

          float rMid = isPrimary > 0.5
            ? mix(0.072, 0.016, pow(tension, 0.85))
            : mix(0.026, 0.0085, pow(tension, 0.85));
          float rHostRoot = isPrimary > 0.5
            ? mix(0.22, 0.135, tension * 0.58)
            : mix(0.145, 0.088, tension * 0.58);
          float rAmoebaEnd = isPrimary > 0.5 ? 0.125 : 0.074;

          // Extra center waist thinning + subtle high-tension vibration near snap limit (80%-100%)
          float preSnap = smoothstep(0.78, 1.0, tension);
          float neckThin = (1.0 - pinch * tension * (isPrimary > 0.5 ? 0.34 : 0.46)) * (1.0 - preSnap * pinch * 0.24);
          float rAtS = (rMid + amoebaFlare * (rAmoebaEnd - rMid) + rootFlare * (rHostRoot - rMid)) * neckThin;
          rAtS = max(0.0032, rAtS) * weight;

          float snapVib = preSnap * sin(iTime * 68.0 + float(tIdx) * 2.17) * 0.022 * pinch;
          vec3 offsetP = vec3(perp * (archDir * bowAmp * pinch + snapVib), pinch * 0.032 * (1.0 - tension));
          float strandD = length((p - a) - ba * s - offsetP) - rAtS;

          // Flared meniscus puddle fused tightly onto the host border
          float dropRootR = (isPrimary > 0.5 ? 0.155 : 0.10) * weight * smoothstep(0.12, 0.9, weight);
          float rootDrip = sdTarLobe(p, hostPos, dropRootR);
          strandD = smin(strandD, rootDrip, 0.125 * weight);

          // Secondary curved cross-web bridges between neighbor strands near root & mid-bundle
          if (prevWeight > 0.005 && (tIdx == 1 || tIdx == 2 || tIdx == 3 || tIdx == 5 || tIdx == 6)) {
            float bridgeW = min(weight, prevWeight);
            float avgTen = 0.5 * (tension + prevTension);
            float sA = (tIdx == 1 || tIdx == 2 || tIdx == 5) ? 0.58 : 0.75;
            float sB = (tIdx == 1 || tIdx == 2 || tIdx == 5) ? 0.74 : 0.87;
            vec3 wp1 = mix(prevCorePt, prevAnchor, sA);
            vec3 wp2 = mix(a, hostPos, sB);
            float bridgeR = mix(0.019, 0.0085, avgTen) * bridgeW;
            float bridgeD = sdCapsule(p, wp1, wp2, bridgeR, bridgeR * 1.15);
            strandD = smin(strandD, bridgeD, 0.062 * bridgeW);
          }

          strandsD = smin(strandsD, strandD, 0.12 * weight);
        }

        prevAnchor = hostPos;
        prevCorePt = a;
        prevWeight = weight;
        prevTension = tension;
      } else {
        prevWeight = 0.0;
      }
    }

    d = smin(d, strandsD, 0.105);
  }

  // Smoothly press & flatten glossy symbiote against inner glass walls when contained
  if (iContainActive > 0.01) {
    float glassD = sdRoundBox2D(p.xy - iGlassBox.xy, iGlassBox.zw, 0.08);
    float containedD = smax(d, glassD, 0.055);
    d = mix(d, containedD, iContainActive);
  }

  return d;
}

float mapSymbiote(vec3 p) {
  float d = mapBase(p);

  if (d < 0.24) {
    vec3 gp = p * 9.2 + vec3(iTime * 0.9, -iTime * 0.7, iTime * 1.3);
    float g1 = gyroid(gp);
    float g2 = gyroid(p * 19.5 - vec3(iTime * 1.4, iTime * 1.1, 0.0));
    float relief = g1 * 0.02 + g2 * 0.0085 + iWakeFlare * sin(length(p.xy) * 14.0 - iTime * 12.0) * 0.012;
    d += relief;
  }

  return d;
}

vec3 calcNormal(vec3 p) {
  const float e = 0.0065;
  vec2 k = vec2(1.0, -1.0);
  return normalize(
    k.xyy * mapSymbiote(p + k.xyy * e) +
    k.yyx * mapSymbiote(p + k.yyx * e) +
    k.yxy * mapSymbiote(p + k.yxy * e) +
    k.xxx * mapSymbiote(p + k.xxx * e)
  );
}

void main() {
  if (iGlobalAlpha <= 0.004) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec2 pXY = (gl_FragCoord.xy - iOriginPx) / iPxPerUnit;
  vec3 ro = vec3(pXY, 2.65);
  vec3 rd = normalize(vec3(pXY * 0.055, -1.0));

  float t = 1.62;
  float maxT = 2.65 / max(-rd.z, 0.001);
  bool hit = false;
  vec3 hitPos = vec3(0.0);

  for (int i = 0; i < 30; i++) {
    vec3 pos = ro + rd * t;
    if (pos.z < -0.015) break;

    float d = mapSymbiote(pos);
    if (d < 0.0028) {
      hit = true;
      hitPos = pos;
      break;
    }
    t += clamp(d * 0.82, 0.0065, 0.12);
    if (t > maxT) break;
  }

  if (hit) {
    vec3 N = calcNormal(hitPos);
    vec3 V = -rd;

    vec3 L1 = normalize(vec3(-0.52, 0.68, 0.82));
    vec3 L2 = normalize(vec3(0.66, -0.45, 0.55));
    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);

    float focalDistSq = dot(hitPos.xy - iPinchSpec.xy, hitPos.xy - iPinchSpec.xy);
    float focalGlow = exp(-focalDistSq * 7.5) * iPinchSpec.w;
    float specExp = mix(68.0, 128.0, iPinchSpec.z * focalGlow);
    float spec1 = pow(max(dot(N, H1), 0.0), specExp);
    float spec2 = pow(max(dot(N, H2), 0.0), 34.0);
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.1);

    float sinew = clamp(0.5 + 0.5 * gyroid(hitPos * 10.5 + vec3(iTime * 0.9, -iTime * 0.7, 0.0)), 0.0, 1.0);

    vec3 albedo = mix(vec3(0.007, 0.008, 0.01), vec3(0.024, 0.026, 0.032), sinew);
    vec3 rimTint = iIsLight > 0.5 ? vec3(0.42, 0.46, 0.54) : vec3(0.76, 0.82, 0.92);
    float focalSpecBoost = 0.95 + focalGlow * (0.45 + 0.65 * iPinchSpec.z);
    vec3 keyHighlight = vec3(0.96, 0.98, 1.0) * spec1 * focalSpecBoost;
    vec3 fillHighlight = rimTint * spec2 * 0.28 + rimTint * fresnel * (0.44 + focalGlow * 0.35 * iPinchSpec.z);

    // Subtle warm orange ember bounce from capsule LED when contained
    float emberBoost = iContainActive > 0.1 ? 0.24 : 0.1;
    vec3 emberBounce = vec3(1.0, 0.3, 0.04) * pow(max(0.0, -N.y), 2.5) * fresnel * emberBoost;

    vec3 col = albedo + keyHighlight + fillHighlight + emberBounce;

    float planeFade = smoothstep(-0.01, 0.045, hitPos.z);
    float alpha = clamp(planeFade * iGlobalAlpha, 0.0, 1.0);
    gl_FragColor = vec4(col * alpha, alpha);
    return;
  }

  // Soft 3D directional contact shadow cast onto page plane (z = 0)
  vec3 planePos = ro + rd * maxT;
  vec2 shadowSampleXY = planePos.xy + vec2(-0.09, 0.12);
  float sdShadow = mapBase(vec3(shadowSampleXY, 0.11));
  float shadowMask = 1.0 - smoothstep(-0.1, 0.28, sdShadow);

  if (shadowMask <= 0.005) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float shadowAlpha = shadowMask * (iIsLight > 0.5 ? 0.34 : 0.48) * iGlobalAlpha * (1.0 - iSinkFactor * 0.65);
  gl_FragColor = vec4(0.0, 0.0, 0.0, clamp(shadowAlpha, 0.0, 0.65));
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

function getPortraitShieldBoundsCss(w, h) {
  const isMobile = w < 768;
  const worldHeight = isMobile ? 2.75 : 3.05;
  const yOffset = isMobile ? 0.42 : 0.44;
  const fullWorldHeight = 2 * 5 * Math.tan((50 * Math.PI) / 360);
  const pxPerWorld = h / fullWorldHeight;
  return {
    cx: w * 0.5,
    cy: h * 0.5 - yOffset * pxPerWorld,
    rx: worldHeight * 0.32 * pxPerWorld + 18,
    ry: worldHeight * 0.41 * pxPerWorld + 14,
  };
}

function isRectVisible(rect, viewW, viewH) {
  return (
    rect.width > 1 &&
    rect.height > 1 &&
    rect.right > 0 &&
    rect.left < viewW &&
    rect.bottom > 0 &&
    rect.top < viewH
  );
}

function findWordRangeAtPoint(container, x, y) {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const pad = 5;
  let node;
  while ((node = walker.nextNode())) {
    const text = node.nodeValue;
    if (!text || !text.trim()) continue;
    let i = 0;
    while (i < text.length) {
      while (i < text.length && /\s/.test(text[i])) i++;
      if (i >= text.length) break;
      const start = i;
      while (i < text.length && !/\s/.test(text[i])) i++;
      const end = i;

      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      const rects = range.getClientRects();
      for (let rIdx = 0; rIdx < rects.length; rIdx++) {
        const r = rects[rIdx];
        if (
          x >= r.left - pad &&
          x <= r.right + pad &&
          y >= r.top - pad &&
          y <= r.bottom + pad
        ) {
          return r;
        }
      }
    }
  }
  return null;
}

function isWordAncestorsVisible(el, morphValue) {
  if (el.closest('.name-serif-layer') && morphValue > 0.35) return false;
  if (el.closest('.name-sharp-layer') && morphValue <= 0.35) return false;

  const animatedAncestor = el.closest(
    '.about-bio, .about-header, .split-eyebrow, .split-big-text, .split-small-text, .hero-sub-fade, .skill-row-reveal, .project-row-reveal'
  );
  if (animatedAncestor && parseFloat(getComputedStyle(animatedAncestor).opacity) < 0.25) {
    return false;
  }
  return true;
}

function resolveIdleHost(x, y, legoHostRef, capsuleHostRef, morphValue = 0) {
  const viewW = window.innerWidth;
  const viewH = window.innerHeight;

  // 0. Check Containment Capsule surface
  const capsule = capsuleHostRef?.current;
  if (
    capsule?.visible &&
    capsule.rect &&
    x >= capsule.rect.left - 3 &&
    x <= capsule.rect.right + 3 &&
    y >= capsule.rect.top - 3 &&
    y <= capsule.rect.bottom + 3
  ) {
    return {
      kind: 'capsule',
      el: null,
      cx: capsule.cx,
      cy: capsule.cy,
      rect: capsule.rect,
    };
  }

  // 1. Check 3D LEGO host when visible and solid
  const lego = legoHostRef?.current;
  if (
    lego?.visible &&
    x >= lego.left &&
    x <= lego.right &&
    y >= lego.top &&
    y <= lego.bottom
  ) {
    return {
      kind: 'lego',
      el: null,
      cx: lego.cx,
      cy: lego.cy,
      rect: {
        left: lego.left,
        top: lego.top,
        right: lego.right,
        bottom: lego.bottom,
        width: lego.right - lego.left,
        height: lego.bottom - lego.top,
      },
    };
  }

  // 2. Check glass buttons, pills, chips, and nav triggers first so they coat cleanly
  const surfaceSelectors = [
    'a.glass-btn',
    'button.glass-btn',
    'a.glass-btn-accent',
    'button.glass-btn-accent',
    'a.glass-icon-btn',
    'button.glass-icon-btn',
    '.about-pills > span',
    '.theme-chip',
    'nav button',
    'nav a',
  ].join(',');
  const surfaceEls = document.querySelectorAll(surfaceSelectors);
  for (let i = 0; i < surfaceEls.length; i++) {
    const el = surfaceEls[i];
    const r = el.getBoundingClientRect();
    if (!isRectVisible(r, viewW, viewH)) continue;
    if (x >= r.left - 3 && x <= r.right + 3 && y >= r.top - 3 && y <= r.bottom + 3) {
      if (parseFloat(getComputedStyle(el).opacity) < 0.25) continue;
      const pillParent = el.closest('.about-pills, .split-small-text, .hero-sub-fade');
      if (pillParent && parseFloat(getComputedStyle(pillParent).opacity) < 0.25) continue;
      return {
        kind: 'surface',
        el,
        cx: r.left + r.width * 0.5,
        cy: r.top + r.height * 0.5,
        rect: r,
      };
    }
  }

  // 3. Check wrapped individual words ([data-venom-word="true"]) across the entire page
  const wordSpans = document.querySelectorAll('[data-venom-word="true"]');
  for (let i = 0; i < wordSpans.length; i++) {
    const span = wordSpans[i];
    const r = span.getBoundingClientRect();
    if (!isRectVisible(r, viewW, viewH)) continue;
    if (x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4) {
      if (!isWordAncestorsVisible(span, morphValue)) continue;
      return {
        kind: 'word',
        el: span,
        cx: r.left + r.width * 0.5,
        cy: r.top + r.height * 0.5,
        rect: r,
      };
    }
  }

  // 4. Fallback word range match for remaining unwrapped labels (e.g. eyebrows)
  const textHostSelectors = [
    '.split-eyebrow',
    '.about-header',
    '.skills-header',
    '.projects-header',
  ].join(',');

  const blocks = document.querySelectorAll(textHostSelectors);
  for (let i = 0; i < blocks.length; i++) {
    const el = blocks[i];
    const r = el.getBoundingClientRect();
    if (!isRectVisible(r, viewW, viewH)) continue;
    if (x < r.left - 6 || x > r.right + 6 || y < r.top - 6 || y > r.bottom + 6) {
      continue;
    }
    if (parseFloat(getComputedStyle(el).opacity) < 0.25) continue;
    const rev = el.closest('.about-header, .split-eyebrow');
    if (rev && parseFloat(getComputedStyle(rev).opacity) < 0.25) continue;

    const wordRect = findWordRangeAtPoint(el, x, y);
    if (wordRect) {
      return {
        kind: 'word',
        el: null,
        cx: wordRect.left + wordRect.width * 0.5,
        cy: wordRect.top + wordRect.height * 0.5,
        rect: wordRect,
      };
    }
  }

  // 5. Fallback to revealed skill / project row gutter surface
  const rows = document.querySelectorAll('.skill-row, .project-row');
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const r = row.getBoundingClientRect();
    if (!isRectVisible(r, viewW, viewH)) continue;
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
      const rev = row.querySelector('.skill-row-reveal, .project-row-reveal');
      if (rev && parseFloat(getComputedStyle(rev).opacity) < 0.25) continue;
      return {
        kind: 'row',
        el: row,
        cx: Math.min(r.right - 24, Math.max(r.left + 24, x)),
        cy: r.top + r.height * 0.5,
        rect: r,
      };
    }
  }

  // 6. Open space -> NEVER create a fake host or sink into cursor
  return null;
}

const PINCH_BREAK_DIST = 135;

/**
 * Closest point on a host bounding box perimeter facing (px, py).
 * Returns dist === 0 & inside === true when cursor is on the host (Zone 1).
 */
function getClosestPerimeterPoint(rect, px, py) {
  const left = rect.left;
  const top = rect.top;
  const right = rect.right ?? rect.left + rect.width;
  const bottom = rect.bottom ?? rect.top + rect.height;
  const cx = Math.max(left, Math.min(right, px));
  const cy = Math.max(top, Math.min(bottom, py));
  const inside = px >= left && px <= right && py >= top && py <= bottom;

  if (!inside) {
    const dx = px - cx;
    const dy = py - cy;
    const dist = Math.hypot(dx, dy);
    return {
      x: cx,
      y: cy,
      inside: false,
      dist,
      nx: dist > 0.001 ? dx / dist : 0,
      ny: dist > 0.001 ? dy / dist : -1,
    };
  }

  const dL = px - left;
  const dR = right - px;
  const dT = py - top;
  const dB = bottom - py;
  const minD = Math.min(dL, dR, dT, dB);
  if (minD === dL) return { x: left, y: py, inside: true, dist: 0, nx: -1, ny: 0 };
  if (minD === dR) return { x: right, y: py, inside: true, dist: 0, nx: 1, ny: 0 };
  if (minD === dT) return { x: px, y: top, inside: true, dist: 0, nx: 0, ny: -1 };
  return { x: px, y: bottom, inside: true, dist: 0, nx: 0, ny: 1 };
}

function getLiveHostRect(host, legoRef, capsuleRef) {
  if (!host) return null;
  if (host.kind === 'lego' && legoRef?.current?.visible) {
    const l = legoRef.current;
    return {
      left: l.left,
      top: l.top,
      right: l.right,
      bottom: l.bottom,
      width: l.right - l.left,
      height: l.bottom - l.top,
    };
  }
  if (host.kind === 'capsule' && capsuleRef?.current?.rect) {
    return capsuleRef.current.rect;
  }
  if (host.el && typeof host.el.getBoundingClientRect === 'function') {
    const r = host.el.getBoundingClientRect();
    if (r.width > 1 && r.height > 1) return r;
  }
  return host.rect || null;
}

/**
 * Tightly cluster melted-root anchor points along the host perimeter around the single pinched focal point.
 */
function computeFocalAnchors(focal, rect, count = 7) {
  const left = rect.left;
  const top = rect.top;
  const right = rect.right ?? rect.left + rect.width;
  const bottom = rect.bottom ?? rect.top + rect.height;
  const w = Math.max(4, right - left);
  const h = Math.max(4, bottom - top);

  // Tangent perpendicular to outward normal
  const tx = -focal.ny;
  const ty = focal.nx;
  const maxSpan = Math.abs(tx) > Math.abs(ty) ? Math.min(w * 0.62, 54) : Math.min(h * 0.62, 46);
  const anchors = [];

  for (let i = 0; i < count; i++) {
    const u = count > 1 ? (i / (count - 1)) * 2 - 1 : 0;
    const ax = Math.max(left + 1, Math.min(right - 1, focal.x + tx * u * maxSpan * 0.5));
    const ay = Math.max(top + 1, Math.min(bottom - 1, focal.y + ty * u * maxSpan * 0.5));
    anchors.push({ x: ax, y: ay });
  }
  return anchors;
}

/**
 * Exact ray-to-AABB border intersection to anchor melted-tar roots right on a host's actual edge.
 */
function computeEdgeAnchors(rect, pullDx, pullDy, count = 7) {
  const left = rect.left;
  const top = rect.top;
  const right = rect.right ?? rect.left + rect.width;
  const bottom = rect.bottom ?? rect.top + rect.height;
  const w = Math.max(2, right - left);
  const h = Math.max(2, bottom - top);
  const cx = left + w * 0.5;
  const cy = top + h * 0.5;
  const hw = w * 0.5;
  const hh = h * 0.5;

  const mag = Math.hypot(pullDx, pullDy);
  const dx = mag > 0.001 ? pullDx / mag : 1;
  const dy = mag > 0.001 ? pullDy / mag : 0;

  // Determine which face of the bounding box faces the pull direction
  const tx = Math.abs(dx) > 1e-4 ? hw / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 1e-4 ? hh / Math.abs(dy) : Infinity;
  const anchors = [];

  if (tx < ty) {
    // Left or Right vertical edge
    const edgeX = dx > 0 ? right : left;
    const hitY = Math.max(top + 2, Math.min(bottom - 2, cy + dy * tx));
    const span = Math.min(h * 0.78, 72);
    for (let i = 0; i < count; i++) {
      const u = count > 1 ? (i / (count - 1)) * 2 - 1 : 0;
      const ay = Math.max(top + 1, Math.min(bottom - 1, hitY + u * span * 0.5));
      anchors.push({ x: edgeX, y: ay });
    }
  } else {
    // Top or Bottom horizontal edge
    const edgeY = dy > 0 ? bottom : top;
    const hitX = Math.max(left + 2, Math.min(right - 2, cx + dx * ty));
    const span = Math.min(w * 0.78, 92);
    for (let i = 0; i < count; i++) {
      const u = count > 1 ? (i / (count - 1)) * 2 - 1 : 0;
      const ax = Math.max(left + 1, Math.min(right - 1, hitX + u * span * 0.5));
      anchors.push({ x: ax, y: edgeY });
    }
  }
  return anchors;
}

/**
 * Real-time 3D Volumetric Raymarched Venom Symbiote overlay (z-40, pointer-events: none).
 * Features:
 * - Grounded pull-and-release locomotion with strictly pinned tendril footholds + jelly wobble.
 * - Realistic melted-root tar-pull strands ONLY when detaching from hosted objects (or capsule rim).
 * - Full containment lifecycle inside the SymbioteCapsule glass vial.
 */
const VenomSymbiote = memo(function VenomSymbiote({
  isLightMode = false,
  isPaused = false,
  reducedMotion = false,
  morphProgressRef = null,
  legoHostRef = null,
  capsuleHostRef = null,
  capsulePhase = 'free',
  onCapsulePhaseChange = null,
}) {
  const canvasRef = useRef(null);
  const shimmerRef = useRef(null);

  const themeRef = useRef(isLightMode);
  themeRef.current = isLightMode;
  const pausedRef = useRef(isPaused);
  pausedRef.current = isPaused;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const morphRef = useRef(morphProgressRef);
  morphRef.current = morphProgressRef;
  const legoRef = useRef(legoHostRef);
  legoRef.current = legoHostRef;
  const capsuleRef = useRef(capsuleHostRef);
  capsuleRef.current = capsuleHostRef;
  const capsulePhaseRef = useRef(capsulePhase);
  capsulePhaseRef.current = capsulePhase;
  const onPhaseChangeRef = useRef(onCapsulePhaseChange);
  onPhaseChangeRef.current = onCapsulePhaseChange;

  const cursorRef = useRef({
    x: -9999,
    y: -9999,
    inside: false,
    hasMoved: false,
    lastMoveMs: 0,
    idleSec: 0,
    speed: 0,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const isTouchDevice =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches ||
        window.matchMedia?.('(hover: none)').matches);

    if (isTouchDevice) return undefined;

    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      premultipliedAlpha: true,
    });
    if (!gl) return undefined;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) return undefined;

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return undefined;
    }

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const aPos = gl.getAttribLocation(program, 'aPosition');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uniforms = {
      iResolution: gl.getUniformLocation(program, 'iResolution'),
      iOriginPx: gl.getUniformLocation(program, 'iOriginPx'),
      iPxPerUnit: gl.getUniformLocation(program, 'iPxPerUnit'),
      iTime: gl.getUniformLocation(program, 'iTime'),
      iIsLight: gl.getUniformLocation(program, 'iIsLight'),
      iGlobalAlpha: gl.getUniformLocation(program, 'iGlobalAlpha'),
      iSinkFactor: gl.getUniformLocation(program, 'iSinkFactor'),
      iWakeFlare: gl.getUniformLocation(program, 'iWakeFlare'),
      iHasTethers: gl.getUniformLocation(program, 'iHasTethers'),
      iContainActive: gl.getUniformLocation(program, 'iContainActive'),
      iGlassBox: gl.getUniformLocation(program, 'iGlassBox'),
      iPinchSpec: gl.getUniformLocation(program, 'iPinchSpec'),
      iLobes:
        gl.getUniformLocation(program, 'iLobes') ||
        gl.getUniformLocation(program, 'iLobes[0]'),
      iStreamCP1:
        gl.getUniformLocation(program, 'iStreamCP1') ||
        gl.getUniformLocation(program, 'iStreamCP1[0]'),
      iStreamCP2:
        gl.getUniformLocation(program, 'iStreamCP2') ||
        gl.getUniformLocation(program, 'iStreamCP2[0]'),
      iStreamTips:
        gl.getUniformLocation(program, 'iStreamTips') ||
        gl.getUniformLocation(program, 'iStreamTips[0]'),
      iTethers:
        gl.getUniformLocation(program, 'iTethers') ||
        gl.getUniformLocation(program, 'iTethers[0]'),
    };

    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);

    let cssW = 1;
    let cssH = 1;
    let width = 1;
    let height = 1;
    let dpr = 1;
    let pxPerUnit = 46;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      cssW = Math.max(1, window.innerWidth);
      cssH = Math.max(1, window.innerHeight);
      width = Math.max(1, Math.floor(cssW * dpr));
      height = Math.max(1, Math.floor(cssH * dpr));
      canvas.width = width;
      canvas.height = height;
      pxPerUnit = 46 * dpr;
      gl.viewport(0, 0, width, height);
    };
    resize();

    // 4 heavy flattened asymmetric lobes forming a cohesive jelly amoeba body
    const lobes = [
      { x: 0, y: 0, z: 0.145, r: 0.34, angleOff: 0, dist: 0 },
      { x: 0, y: 0, z: 0.12, r: 0.25, angleOff: 0.35, dist: 6.5 },
      { x: 0, y: 0, z: 0.11, r: 0.235, angleOff: -0.95, dist: 6.2 },
      { x: 0, y: 0, z: 0.105, r: 0.24, angleOff: 2.85, dist: 6.6 },
    ];

    // 6 radial-sector curved grappling tendrils with true pinned-foothold gait states
    const streams = [
      {
        sectorAngle: 0.52,
        gaitGroup: 0,
        role: 'front',
        baseReach: 44,
        thick: 1.04,
        phase: 0.0,
        amp: 8.5,
      },
      {
        sectorAngle: -0.52,
        gaitGroup: 1,
        role: 'front',
        baseReach: 45,
        thick: 1.02,
        phase: 1.35,
        amp: 8.5,
      },
      {
        sectorAngle: 1.57,
        gaitGroup: 1,
        role: 'mid',
        baseReach: 36,
        thick: 0.9,
        phase: 2.4,
        amp: 8.0,
      },
      {
        sectorAngle: -1.57,
        gaitGroup: 0,
        role: 'mid',
        baseReach: 38,
        thick: 0.92,
        phase: 3.6,
        amp: 8.0,
      },
      {
        sectorAngle: 2.62,
        gaitGroup: 0,
        role: 'rear',
        baseReach: 37,
        thick: 0.9,
        phase: 4.55,
        amp: 8.5,
      },
      {
        sectorAngle: -2.62,
        gaitGroup: 1,
        role: 'rear',
        baseReach: 38,
        thick: 0.92,
        phase: 5.4,
        amp: 8.5,
      },
    ].map((cfg) => ({
      ...cfg,
      state: 'planted', // 'planted' | 'swing'
      footX: 0,
      footY: 0,
      swingStartX: 0,
      swingStartY: 0,
      swingGoalX: 0,
      swingGoalY: 0,
      swingT: 0,
      swingDuration: 0.16,
      plantAge: 0,
      gripStrength: 1,
      restProbeTimer: 1.2 + Math.random() * 1.6,
      x: 0,
      y: 0,
      z: 0.015,
      cp1x: 0,
      cp1y: 0,
      cp1z: 0.16,
      cp2x: 0,
      cp2y: 0,
      cp2z: 0.1,
      active: 1,
      tipParam: 1.15,
    }));

    // 7 realistic melted-root sticky tar strands (slots 0..6; slot 7 stays unused)
    // Primary thick glossy bands at indices 2 and 4; 5 thinner secondary fibers around them
    const STRAND_COUNT = 7;
    const TETHER_BREAK_DISTS = [86, 106, 138, 120, 152, 126, 94, 100];
    const TETHER_PRIMARY = [false, false, true, false, true, false, false, false];
    const tethers = Array.from({ length: 8 }, (_, idx) => ({
      active: false,
      snapped: false,
      primary: TETHER_PRIMARY[idx],
      anchorX: 0,
      anchorY: 0,
      curX: 0,
      curY: 0,
      snapStartX: 0,
      snapStartY: 0,
      snapT: 0,
      breakDist: TETHER_BREAK_DISTS[idx],
      tension: 0,
      weight: 0,
      age: 0,
    }));

    const simState = {
      mode: 'hidden', // 'hidden' | 'roam' | 'crawl' | 'sunk' | 'wake'
      host: null,
      detachingHost: null,
      detachElapsed: 0,
      // 3-Zone Vacuum-Pinch Dispatch state
      pinchFactor: 0,
      pinchTension: 0,
      pinchPreSnap: 0,
      pinchFocalX: 0,
      pinchFocalY: 0,
      pinchNx: 0,
      pinchNy: -1,
      pinchInZone2: false,
      peelEl: null,
      peelKind: null,
      peelProgress: 0,
      peelDuration: 0.44,
      coreVx: 0,
      coreVy: 0,
      prevCoreVx: 0,
      prevCoreVy: 0,
      // Spring-damped jelly wobble oscillator driven by pull-and-settle impulses
      wobbleX: 0,
      wobbleY: 0,
      wobbleVx: 0,
      wobbleVy: 0,
      squash: 0,
      squashV: 0,
      // Alternating tripod gait coordination
      activeSwingGroup: 0,
      gaitSwitchTimer: 0,
      sinkFactor: 0,
      wakeFlare: 0,
      globalAlpha: 0,
      headingAngle: 0,
      filtX: 0,
      filtY: 0,
      dirVecX: 1,
      dirVecY: 0,
      fluidPhase: 0,
      surfacePhase: 0,
      motionBlend: 0,
      resolvedIdle: false,
      initializedNodes: false,
      scrollHideUntil: 0,
      wasScrollHidden: false,
      // Containment capsule lifecycle tracking
      lastCapsulePhase: 'free',
      enterT: 0,
      releaseT: 0,
      enterStartX: 0,
      enterStartY: 0,
      releaseTargetX: 0,
      releaseTargetY: 0,
      releaseGraceSec: 0,
      containBlend: 0,
      containDriftX: 0,
      containDriftY: 0,
      prevScissor: null,
      isClean: true,
    };

    const lobeUniformArr = new Float32Array(16);
    const cp1UniformArr = new Float32Array(24);
    const cp2UniformArr = new Float32Array(24);
    const tipUniformArr = new Float32Array(24);
    const tetherUniformArr = new Float32Array(32);

    let infectedDom = null;
    let infectedOrigColor = '';

    const stripHostClasses = (el) => {
      if (!el) return;
      el.classList.remove(
        'venom-word-infected',
        'venom-word-peeling',
        'venom-surface-infected',
        'venom-surface-peeling'
      );
      el.style.removeProperty('--venom-peel-angle');
      el.style.removeProperty('--venom-peel-cut');
      el.style.removeProperty('--venom-peel-rem');
      el.style.removeProperty('--venom-orig-color');
    };

    const clearHostTakeover = () => {
      if (infectedDom) {
        stripHostClasses(infectedDom);
        infectedDom = null;
        infectedOrigColor = '';
      }
      if (simState.peelEl) {
        stripHostClasses(simState.peelEl);
        simState.peelEl = null;
        simState.peelKind = null;
        simState.peelProgress = 0;
      }
      if (shimmerRef.current && shimmerRef.current.style.opacity !== '0') {
        shimmerRef.current.style.opacity = '0';
      }
      if (legoRef.current?.current) {
        legoRef.current.current.isInfected = false;
      }
    };

    const applyHostInfection = (host) => {
      if (!host) return;
      if (host.kind === 'lego') {
        if (infectedDom) {
          stripHostClasses(infectedDom);
          infectedDom = null;
        }
        if (legoRef.current?.current) legoRef.current.current.isInfected = true;
        return;
      }
      if (host.kind === 'capsule') return;
      if (!host.el) return;

      if (legoRef.current?.current) legoRef.current.current.isInfected = false;
      if (infectedDom !== host.el) {
        if (infectedDom) stripHostClasses(infectedDom);
        infectedOrigColor = getComputedStyle(host.el).color || 'var(--text-primary)';
        infectedDom = host.el;
      }
      if (host.kind === 'word') {
        host.el.classList.remove('venom-word-peeling');
        host.el.classList.add('venom-word-infected');
      } else {
        host.el.classList.remove('venom-surface-peeling');
        host.el.classList.add('venom-surface-infected');
      }
    };

    const startDirectionalPeel = (host, liveRect, focal) => {
      if (!host) return;
      if (host.kind === 'lego') {
        // Clear LEGO coating after brief eruption overlap
        simState.detachingHost = host;
        simState.detachElapsed = 0;
        return;
      }
      if (!host.el || host.kind === 'capsule') return;

      const right = liveRect.right ?? liveRect.left + liveRect.width;
      const bottom = liveRect.bottom ?? liveRect.top + liveRect.height;
      const hostCx = (liveRect.left + right) * 0.5;
      const hostCy = (liveRect.top + bottom) * 0.5;
      const vx = focal.x - hostCx;
      const vy = focal.y - hostCy;
      // CSS gradient angle pointing from FAR side -> exit focal point
      const cssDeg = (Math.hypot(vx, vy) > 0.5 ? Math.atan2(vx, -vy) : Math.atan2(focal.nx, -focal.ny)) * (180 / Math.PI);

      const el = host.el;
      if (infectedDom === el) infectedDom = null;
      if (simState.peelEl && simState.peelEl !== el) stripHostClasses(simState.peelEl);

      el.classList.remove('venom-word-infected', 'venom-surface-infected');
      el.style.setProperty('--venom-peel-angle', `${cssDeg.toFixed(1)}deg`);
      el.style.setProperty('--venom-peel-cut', '0%');
      el.style.setProperty('--venom-peel-rem', '1');
      if (host.kind === 'word') {
        el.style.setProperty('--venom-orig-color', infectedOrigColor || 'var(--text-primary)');
        el.classList.add('venom-word-peeling');
      } else {
        el.classList.add('venom-surface-peeling');
      }
      simState.peelEl = el;
      simState.peelKind = host.kind;
      simState.peelProgress = 0;
      simState.peelDuration = 0.44;
    };

    const resetTethers = () => {
      for (let t = 0; t < 8; t++) {
        tethers[t].active = false;
        tethers[t].snapped = false;
        tethers[t].weight = 0;
        tethers[t].tension = 0;
      }
    };

    const pinAllFeetAround = (cx, cy, radius = 34) => {
      for (let j = 0; j < 6; j++) {
        const s = streams[j];
        const ang = simState.headingAngle + s.sectorAngle;
        const r = Math.min(radius, s.baseReach * 0.84);
        const fx = cx + Math.cos(ang) * r;
        const fy = cy + Math.sin(ang) * r;
        s.state = 'planted';
        s.footX = fx;
        s.footY = fy;
        s.x = fx;
        s.y = fy;
        s.swingT = 0;
        s.plantAge = 0.2;
        s.gripStrength = 1;
      }
    };

    /**
     * Spawn 7 glossy melted-root black tar strands strictly along a REAL hosted object's edge.
     * NEVER call this in empty open space!
     */
    const spawnHostDetachmentTethers = (hostRect, pullToX, pullToY, customBreakScale = 1.0) => {
      if (!hostRect || !Number.isFinite(hostRect.left) || !Number.isFinite(hostRect.top)) {
        return;
      }
      const right = hostRect.right ?? hostRect.left + hostRect.width;
      const bottom = hostRect.bottom ?? hostRect.top + hostRect.height;
      const cx = (hostRect.left + right) * 0.5;
      const cy = (hostRect.top + bottom) * 0.5;
      const pullDx = (Number.isFinite(pullToX) ? pullToX : cx) - cx;
      const pullDy = (Number.isFinite(pullToY) ? pullToY : cy) - cy;

      const anchors = computeEdgeAnchors(hostRect, pullDx, pullDy, STRAND_COUNT);
      resetTethers();
      for (let t = 0; t < STRAND_COUNT; t++) {
        const td = tethers[t];
        const pt = anchors[t];
        if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
        td.active = true;
        td.snapped = false;
        td.anchorX = pt.x;
        td.anchorY = pt.y;
        td.curX = pt.x;
        td.curY = pt.y;
        td.snapStartX = pt.x;
        td.snapStartY = pt.y;
        td.snapT = 0;
        td.breakDist = TETHER_BREAK_DISTS[t] * customBreakScale;
        td.tension = 0;
        td.weight = 1;
        td.age = 0;
      }
    };

    /**
     * Spawn 7 glossy melted-root tar strands across the Containment Capsule's top mouth rim
     * when the symbiote oozes/bursts back out.
     */
    const spawnCapsuleRimTethers = (mouthRect) => {
      if (!mouthRect) return;
      const left = mouthRect.left + 2;
      const right = mouthRect.right - 2;
      const rimY = mouthRect.top + 1;
      resetTethers();
      for (let t = 0; t < STRAND_COUNT; t++) {
        const td = tethers[t];
        const u = STRAND_COUNT > 1 ? t / (STRAND_COUNT - 1) : 0.5;
        const ax = left + (right - left) * u;
        td.active = true;
        td.snapped = false;
        td.anchorX = ax;
        td.anchorY = rimY;
        td.curX = ax;
        td.curY = rimY;
        td.snapStartX = ax;
        td.snapStartY = rimY;
        td.snapT = 0;
        td.breakDist = TETHER_BREAK_DISTS[t] * 0.94;
        td.tension = 0;
        td.weight = 1;
        td.age = 0;
      }
    };

    const spawnFocalTethers = (focal, hostRect, customBreakScale = 1.0) => {
      if (!hostRect || !focal) return;
      const anchors = computeFocalAnchors(focal, hostRect, STRAND_COUNT);
      resetTethers();
      for (let t = 0; t < STRAND_COUNT; t++) {
        const td = tethers[t];
        const pt = anchors[t];
        if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
        td.active = true;
        td.snapped = false;
        td.anchorX = pt.x;
        td.anchorY = pt.y;
        td.curX = pt.x;
        td.curY = pt.y;
        td.snapStartX = pt.x;
        td.snapStartY = pt.y;
        td.snapT = 0;
        td.breakDist = TETHER_BREAK_DISTS[t] * customBreakScale;
        td.tension = 0;
        td.weight = 1;
        td.age = 0;
      }
    };

    const dispatchFromHost = (host, exitTargetX, exitTargetY) => {
      if (!host) return;
      const liveRect = getLiveHostRect(host, legoRef.current, capsuleRef.current);
      if (!liveRect) {
        clearHostTakeover();
        simState.host = null;
        simState.mode = 'wake';
        return;
      }
      const focal = getClosestPerimeterPoint(liveRect, exitTargetX, exitTargetY);
      const fromApexX = simState.pinchInZone2 ? lobes[0].x : focal.x + focal.nx * 14;
      const fromApexY = simState.pinchInZone2 ? lobes[0].y : focal.y + focal.ny * 14;

      // Anchor 7 melted-root webbed strands right at the single pinched focal point
      spawnFocalTethers(focal, liveRect, 0.96);
      startDirectionalPeel(host, liveRect, focal);

      // Concentrate symbiote's exit out of the focal point with elastic burst impulse
      lobes[0].x = fromApexX;
      lobes[0].y = fromApexY;
      for (let i = 1; i < 4; i++) {
        lobes[i].x = focal.x + focal.nx * 6;
        lobes[i].y = focal.y + focal.ny * 6;
      }
      const dx = exitTargetX - fromApexX;
      const dy = exitTargetY - fromApexY;
      const dLen = Math.hypot(dx, dy);
      const ex = dLen > 1 ? dx / dLen : focal.nx;
      const ey = dLen > 1 ? dy / dLen : focal.ny;
      simState.headingAngle = Math.atan2(ey, ex);
      simState.coreVx = ex * 380;
      simState.coreVy = ey * 380;
      simState.squashV += 2.0;
      simState.wakeFlare = 1.0;

      // Unfurl all 6 grounded grappling tendrils cleanly at exit point
      pinAllFeetAround(fromApexX, fromApexY, 26);

      simState.pinchInZone2 = false;
      simState.pinchFactor = 0;
      simState.pinchTension = 0;
      simState.pinchPreSnap = 0;
      simState.sinkFactor = 0;
      simState.globalAlpha = 1;
      simState.host = null;
      simState.mode = 'wake';
    };

    const triggerWake = (options = { fromExit: false }) => {
      if (capsulePhaseRef.current !== 'free') return;

      const cur = cursorRef.current;
      cur.lastMoveMs = performance.now();
      cur.idleSec = 0;
      simState.resolvedIdle = false;

      // When fully sunk inside a host, let the 3-Zone Proximity controller in tick() decide
      // Zone 1 (quiet) vs Zone 2 (vacuum-pinch) vs Zone 3 (directional peel & dispatch)!
      if (simState.mode === 'sunk' && simState.host) {
        if (options.fromExit === false) {
          clearHostTakeover();
          resetTethers();
          simState.pinchInZone2 = false;
          simState.pinchFactor = 0;
          simState.pinchTension = 0;
          simState.pinchPreSnap = 0;
          simState.host = null;
          simState.mode = 'wake';
        }
        return;
      }

      if (simState.mode === 'crawl' && simState.sinkFactor > 0.12) {
        if (simState.host && options.fromExit !== false) {
          dispatchFromHost(simState.host, cur.x, cur.y);
        } else {
          clearHostTakeover();
          simState.mode = 'wake';
          simState.host = null;
        }
        simState.wakeFlare = 1.0;
      } else {
        clearHostTakeover();
      }
    };

    const initAt = (x, y) => {
      for (let i = 0; i < 4; i++) {
        lobes[i].x = x;
        lobes[i].y = y;
      }
      pinAllFeetAround(x, y, 36);
      simState.filtX = x;
      simState.filtY = y;
      simState.initializedNodes = true;
    };

    const handlePointerMove = (e) => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      const cur = cursorRef.current;
      if (!cur.hasMoved) {
        cur.x = e.clientX;
        cur.y = e.clientY;
        cur.lastWakeX = e.clientX;
        cur.lastWakeY = e.clientY;
        cur.hasMoved = true;
        cur.inside = true;
        cur.lastMoveMs = performance.now();
        if (!simState.initializedNodes) {
          initAt(e.clientX, e.clientY);
        }
        return;
      }

      cur.x = e.clientX;
      cur.y = e.clientY;
      cur.inside = true;

      if (capsulePhaseRef.current === 'free') {
        if (cur.lastWakeX === undefined) {
          cur.lastWakeX = cur.x;
          cur.lastWakeY = cur.y;
        }
        if (Math.hypot(cur.x - cur.lastWakeX, cur.y - cur.lastWakeY) > 2.5) {
          cur.lastWakeX = cur.x;
          cur.lastWakeY = cur.y;
          triggerWake({ fromExit: true });
        }
      }
    };

    const handlePointerLeave = () => {
      cursorRef.current.inside = false;
      if (capsulePhaseRef.current !== 'free') return;
      clearHostTakeover();
      resetTethers();
      triggerWake({ fromExit: false });
    };

    const handleScroll = () => {
      if (capsulePhaseRef.current !== 'free') return;
      simState.scrollHideUntil = performance.now() + 260;
      simState.wasScrollHidden = true;
      simState.globalAlpha = 0;
      resetTethers();
      clearHostTakeover();
      simState.pinchInZone2 = false;
      simState.pinchFactor = 0;
      simState.pinchTension = 0;
      simState.pinchPreSnap = 0;
      simState.host = null;
      simState.sinkFactor = 0;
      simState.mode = 'hidden';
      cursorRef.current.idleSec = 0;
      cursorRef.current.lastMoveMs = performance.now();
      simState.resolvedIdle = false;
    };

    let rafId = 0;
    let lastTime = 0;

    const clearGlArea = () => {
      if (simState.isClean) return;
      gl.disable(gl.SCISSOR_TEST);
      gl.clear(gl.COLOR_BUFFER_BIT);
      simState.prevScissor = null;
      simState.isClean = true;
    };

    const stepGaitTendrils = (dt, targetX, targetY, goalDist, gDirX, gDirY, isUrgent, isResting) => {
      let swingCount = 0;
      let plantedCount = 0;
      for (let j = 0; j < 6; j++) {
        if (streams[j].state === 'swing') swingCount++;
        else plantedCount++;
      }

      simState.gaitSwitchTimer += dt;
      const switchInterval = isUrgent ? 0.1 : 0.2;
      if (simState.gaitSwitchTimer >= switchInterval) {
        simState.gaitSwitchTimer = 0;
        simState.activeSwingGroup = 1 - simState.activeSwingGroup;
      }

      const maxSwingAllowed = isUrgent ? 3 : 2;
      const minPlanted = isUrgent ? 2 : 3;
      const bodyRadiusReach = isUrgent ? 52 : 46;

      let pullForceX = 0;
      let pullForceY = 0;
      let pullCount = 0;
      let dragCount = 0;

      for (let j = 0; j < 6; j++) {
        const s = streams[j];

        if (s.state === 'planted') {
          s.plantAge += dt;
          s.gripStrength = Math.min(1, s.gripStrength + dt * 11);

          // Vector from core to strictly pinned screen foot
          const fx = s.footX - lobes[0].x;
          const fy = s.footY - lobes[0].y;
          const fDist = Math.hypot(fx, fy);
          const forwardAlign = fx * gDirX + fy * gDirY;

          // Decide whether this pinned foot should lift & step forward
          let shouldLift = false;
          if (!isResting && goalDist > 14) {
            const stretchLimit = s.baseReach * (isUrgent ? 1.45 : 1.32);
            const tooFar = fDist > stretchLimit;
            const leftBehind = forwardAlign < (s.role === 'rear' ? -30 : -14);
            const underBellyFront =
              s.role === 'front' && forwardAlign < 16 && s.plantAge > (isUrgent ? 0.08 : 0.15);
            const groupReady = s.gaitGroup === simState.activeSwingGroup || tooFar || forwardAlign < -26;

            if (
              plantedCount > minPlanted &&
              swingCount < maxSwingAllowed &&
              s.plantAge > (isUrgent ? 0.065 : 0.11) &&
              groupReady &&
              (tooFar || leftBehind || underBellyFront)
            ) {
              shouldLift = true;
            }
          } else {
            // At rest: occasional slow organic feeler lift of 1 single tendril (never drifts body!)
            s.restProbeTimer -= dt;
            if (s.restProbeTimer <= 0 && swingCount === 0 && plantedCount >= 5) {
              shouldLift = true;
              s.restProbeTimer = 1.6 + Math.random() * 2.2;
            }
          }

          if (shouldLift) {
            s.state = 'swing';
            s.swingStartX = s.footX;
            s.swingStartY = s.footY;
            s.swingT = 0;
            s.swingDuration = isResting ? 0.38 : isUrgent ? 0.095 : 0.155;
            const sectorAng = simState.headingAngle + s.sectorAngle;
            const jitter = (Math.random() - 0.5) * 0.24;
            const stepAhead = isResting
              ? 0
              : Math.min(isUrgent ? 42 : 28, goalDist * 0.45);
            const goalReach = isResting
              ? s.baseReach * (0.82 + Math.random() * 0.26)
              : bodyRadiusReach * (s.role === 'front' ? 1.06 : s.role === 'mid' ? 0.88 : 0.78);
            s.swingGoalX = lobes[0].x + gDirX * stepAhead + Math.cos(sectorAng + jitter) * goalReach;
            s.swingGoalY = lobes[0].y + gDirY * stepAhead + Math.sin(sectorAng + jitter) * goalReach;
            swingCount++;
            plantedCount--;
          } else {
            // STRICTLY LOCK tip to fixed screen coordinate (zero drifting!)
            s.x = s.footX;
            s.y = s.footY;
            s.z = 0.012;
            s.tipParam = 1.18 + 0.14 * s.gripStrength; // visible gripping foot meniscus pad

            // Physical pulling force toward the pinned foothold (ONLY when aiming toward target!)
            if (!isResting && goalDist > 10 && fDist > 2) {
              const unitX = fx / fDist;
              const unitY = fy / fDist;
              if (forwardAlign > 4) {
                const alignNorm = Math.min(1, forwardAlign / Math.max(fDist, 1));
                const stretchNorm = Math.min(1.4, fDist / 28);
                const roleBoost = s.role === 'front' ? 1.35 : s.role === 'mid' ? 0.95 : 0.55;
                const mag = (isUrgent ? 2350 : 980) * alignNorm * stretchNorm * roleBoost * s.gripStrength;
                pullForceX += unitX * mag;
                pullForceY += unitY * mag;
                pullCount++;
              } else if (forwardAlign < -14) {
                // Mild rear suction drag until rear foot pops free
                dragCount++;
                const dragMag = Math.min(1, Math.abs(forwardAlign) / 38) * 145;
                pullForceX += unitX * dragMag;
                pullForceY += unitY * dragMag;
              }
            }
          }
        }

        if (s.state === 'swing') {
          s.swingT = Math.min(1, s.swingT + dt / Math.max(0.05, s.swingDuration));
          const u = s.swingT;
          // Smooth whip-forward ease: fast lift, crisp plant
          const easeU = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;

          // Update swinging goal slightly ahead if moving rapidly so it plants in front of current body
          if (!isResting && goalDist > 18) {
            const sectorAng = simState.headingAngle + s.sectorAngle;
            const leadAhead = Math.min(isUrgent ? 42 : 26, goalDist * 0.4);
            const reach = s.baseReach * (s.role === 'front' ? 1.06 : s.role === 'mid' ? 0.9 : 0.8);
            const dynamicGX = lobes[0].x + gDirX * leadAhead + Math.cos(sectorAng) * reach;
            const dynamicGY = lobes[0].y + gDirY * leadAhead + Math.sin(sectorAng) * reach;
            const gf = 1 - Math.exp(-10 * dt);
            s.swingGoalX += (dynamicGX - s.swingGoalX) * gf;
            s.swingGoalY += (dynamicGY - s.swingGoalY) * gf;
          }

          s.x = s.swingStartX + (s.swingGoalX - s.swingStartX) * easeU;
          s.y = s.swingStartY + (s.swingGoalY - s.swingStartY) * easeU;
          // Lift clearly above the page surface mid-stride, slap down flat at u = 1
          s.z = 0.015 + Math.sin(Math.PI * u) * (isResting ? 0.14 : 0.22);
          s.tipParam = 0.82; // sleeker curled tip while swinging

          if (s.swingT >= 1) {
            s.state = 'planted';
            s.footX = s.swingGoalX;
            s.footY = s.swingGoalY;
            s.x = s.footX;
            s.y = s.footY;
            s.z = 0.012;
            s.plantAge = 0;
            s.gripStrength = 0.35;
            s.tipParam = 1.24;
            // Subtle tactile tap impulse into the jelly squash oscillator when a foot slams down
            simState.squashV += isUrgent ? 0.35 : 0.2;
          }
        }
      }

      // Lunge bonus when 2-3 front tendrils grip & pull together simultaneously!
      if (pullCount >= 2) {
        const lungeMul = pullCount >= 3 ? 1.48 : 1.32;
        pullForceX *= lungeMul;
        pullForceY *= lungeMul;
      }

      // If all feet ended up behind body on a huge sudden cursor swipe, keep motion alive subtly while front feet swing
      if (!isResting && goalDist > 52 && pullCount === 0 && swingCount > 0) {
        pullForceX += gDirX * (isUrgent ? 620 : 120);
        pullForceY += gDirY * (isUrgent ? 620 : 120);
      }

      return { pullForceX, pullForceY, pullCount, dragCount };
    };

    const updateTendrilBeziers = (sinkContract, spiralTwist) => {
      for (let j = 0; j < 6; j++) {
        const td = streams[j];
        const chordX = td.x - lobes[0].x;
        const chordY = td.y - lobes[0].y;
        const spanPx = Math.hypot(chordX, chordY);
        const dirX = spanPx > 1 ? chordX / spanPx : Math.cos(simState.headingAngle + td.sectorAngle);
        const dirY = spanPx > 1 ? chordY / spanPx : Math.sin(simState.headingAngle + td.sectorAngle);
        const perpX = -dirY;
        const perpY = dirX;

        const isSwinging = td.state === 'swing';
        const swingLift = isSwinging ? Math.sin(Math.PI * td.swingT) : 0;
        const bendAmp =
          td.amp *
          (isSwinging ? 0.95 + 0.35 * swingLift : 0.42 + 0.2 * Math.sin(simState.fluidPhase + td.phase)) *
          sinkContract;
        const waveSign = j % 2 === 0 ? 1 : -1;
        const sOffset1 = (Math.sin(simState.fluidPhase * 0.9 + td.phase) * 0.65 + waveSign * 0.35) * bendAmp;
        const sOffset2 = (Math.sin(simState.fluidPhase * 0.9 + td.phase + 2.1) * 0.6 - waveSign * 0.28) * bendAmp;

        // Slight rotational twist when sinking into a host
        const twistAngle = spiralTwist;
        const cosT = Math.cos(twistAngle);
        const sinT = Math.sin(twistAngle);

        const c1x = chordX * 0.34 + perpX * sOffset1;
        const c1y = chordY * 0.34 + perpY * sOffset1;
        const c2x = chordX * 0.7 + perpX * sOffset2;
        const c2y = chordY * 0.7 + perpY * sOffset2;

        td.cp1x = lobes[0].x + (c1x * cosT - c1y * sinT);
        td.cp1y = lobes[0].y + (c1x * sinT + c1y * cosT);
        td.cp2x = lobes[0].x + (c2x * cosT - c2y * sinT);
        td.cp2y = lobes[0].y + (c2x * sinT + c2y * cosT);

        const spanUnits = spanPx / 46;
        const archPeak = Math.min(0.26, Math.max(0.06, spanUnits * 0.22 + swingLift * 0.14)) * sinkContract;
        td.cp1z = Math.max(-0.5, lobes[0].z * 0.78 + archPeak * 0.95);
        td.cp2z = Math.max(-0.5, lobes[0].z * 0.42 + archPeak * 0.65);
        td.active = Math.max(0, Math.min(1, spanPx / 6)) * (1 - simState.sinkFactor * 0.85);
      }
    };

    const tick = (now) => {
      rafId = requestAnimationFrame(tick);

      const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0.016;
      lastTime = now;

      if (document.hidden || reducedMotionRef.current || pausedRef.current) {
        clearHostTakeover();
        clearGlArea();
        return;
      }

      const cur = cursorRef.current;
      const capPhase = capsulePhaseRef.current;
      const cap = capsuleRef.current?.current;

      // Handle capsule phase transitions cleanly
      if (capPhase !== simState.lastCapsulePhase) {
        const prevPhase = simState.lastCapsulePhase;
        simState.lastCapsulePhase = capPhase;

        if (capPhase === 'capturing') {
          // Initialize symbiote if user clicks capsule before moving mouse
          if (!simState.initializedNodes && cap?.visible) {
            initAt(Math.max(80, cap.mouthX - 180), Math.max(80, cap.mouthY - 40));
            simState.globalAlpha = 1;
          }
          // If detaching from a real hosted object (Zone 1 or 2), vacuum-pinch dispatch straight toward capsule!
          if ((simState.mode === 'sunk' || simState.mode === 'crawl') && simState.host && cap?.visible) {
            dispatchFromHost(simState.host, cap.mouthX, cap.mouthY);
          } else {
            clearHostTakeover();
            simState.host = null;
          }
          simState.sinkFactor = 0;
          simState.mode = 'roam';
          simState.wakeFlare = 0.8;
          simState.containBlend = 0;
        } else if (capPhase === 'entering') {
          simState.enterT = 0;
          simState.enterStartX = lobes[0].x;
          simState.enterStartY = lobes[0].y;
          simState.coreVx = 0;
          simState.coreVy = 0;
          clearHostTakeover();
          resetTethers();
        } else if (capPhase === 'contained') {
          simState.containBlend = 1;
          simState.globalAlpha = 1;
          simState.coreVx = 0;
          simState.coreVy = 0;
          clearHostTakeover();
          resetTethers();
        } else if (capPhase === 'releasing' && prevPhase === 'contained') {
          simState.releaseT = 0;
          if (cap?.mouthRect) {
            spawnCapsuleRimTethers(cap.mouthRect);
            simState.releaseTargetX = cap.mouthX - 118;
            simState.releaseTargetY = Math.max(96, cap.mouthY - 98);
            lobes[0].x = cap.mouthX;
            lobes[0].y = cap.mouthY + 12;
            simState.coreVx = -280;
            simState.coreVy = -390;
            simState.squashV += 2.3;
            simState.wakeFlare = 1.0;
          }
        }
      }

      simState.fluidPhase += dt * (1.2 + 1.8 * simState.motionBlend);
      simState.surfacePhase += dt * (0.42 + 0.78 * simState.motionBlend);

      // Update jelly wobble spring-damper (subtle heavy liquid settle on surges/snaps)
      const accelX = (simState.coreVx - simState.prevCoreVx) / Math.max(dt, 0.008);
      const accelY = (simState.coreVy - simState.prevCoreVy) / Math.max(dt, 0.008);
      simState.prevCoreVx = simState.coreVx;
      simState.prevCoreVy = simState.coreVy;

      const wobbleFx = -accelX * 0.0045 - simState.wobbleX * 135 - simState.wobbleVx * 11.5;
      const wobbleFy = -accelY * 0.0045 - simState.wobbleY * 135 - simState.wobbleVy * 11.5;
      simState.wobbleVx += wobbleFx * dt;
      simState.wobbleVy += wobbleFy * dt;
      simState.wobbleX = Math.max(-7.5, Math.min(7.5, simState.wobbleX + simState.wobbleVx * dt));
      simState.wobbleY = Math.max(-7.5, Math.min(7.5, simState.wobbleY + simState.wobbleVy * dt));

      const accelMag = Math.hypot(accelX, accelY);
      simState.squashV += (Math.min(0.16, accelMag * 0.000045) - simState.squash * 150 - simState.squashV * 12) * dt;
      simState.squash = Math.max(-0.18, Math.min(0.22, simState.squash + simState.squashV * dt));

      // Filter pointer motion smoothly
      const stepDx = cur.hasMoved ? cur.x - simState.filtX : 0;
      const stepDy = cur.hasMoved ? cur.y - simState.filtY : 0;
      const filtAlpha = 1 - Math.exp(-18 * dt);
      const moveStepX = stepDx * filtAlpha;
      const moveStepY = stepDy * filtAlpha;
      if (cur.hasMoved) {
        simState.filtX += moveStepX;
        simState.filtY += moveStepY;
      }

      const frameDist = Math.hypot(moveStepX, moveStepY);
      const instSpeed = cur.hasMoved
        ? Math.min(1, frameDist / (Math.max(dt, 0.008) * 850))
        : 0;
      const speedSmoothRate = instSpeed > cur.speed ? 12 : 4.5;
      cur.speed += (instSpeed - cur.speed) * (1 - Math.exp(-speedSmoothRate * dt));

      // Active target mode
      let hasAnyTether = false;
      let attachedTetherCount = 0;
      let tetherPullX = 0;
      let tetherPullY = 0;

      // Update any active melted-root tar strands (strictly from hosted objects or capsule rim)
      // During Zone 2 (pinchInZone2), strands are driven elastically by the 3-Zone controller instead of snapping
      for (let t = 0; t < STRAND_COUNT; t++) {
        const td = tethers[t];
        if (!td.active) continue;

        if (simState.pinchInZone2 && !td.snapped) {
          hasAnyTether = true;
          attachedTetherCount++;
          continue;
        }

        if (!td.snapped) {
          td.age += dt;
          const dxA = td.anchorX - lobes[0].x;
          const dyA = td.anchorY - lobes[0].y;
          const stretchDist = Math.hypot(dxA, dyA);
          td.tension = Math.min(1, stretchDist / td.breakDist);
          td.curX = td.anchorX;
          td.curY = td.anchorY;
          td.weight = 1;

          tetherPullX += dxA * (0.45 + 0.65 * td.tension);
          tetherPullY += dyA * (0.45 + 0.65 * td.tension);

          if (stretchDist >= td.breakDist || td.age > 0.68 + t * 0.07) {
            td.snapped = true;
            td.snapStartX = td.anchorX;
            td.snapStartY = td.anchorY;
            td.snapT = 0;

            if (stretchDist > 1) {
              // Crisp snap-back recoil impulse + jelly wobble jolt!
              simState.coreVx += ((lobes[0].x - td.anchorX) / stretchDist) * 145;
              simState.coreVy += ((lobes[0].y - td.anchorY) / stretchDist) * 145;
              simState.squashV += 0.9;
            }
            simState.wakeFlare = Math.min(1, simState.wakeFlare + 0.35);
          } else {
            attachedTetherCount++;
            hasAnyTether = true;
          }
        }

        if (td.snapped) {
          td.snapT = Math.min(1, td.snapT + dt / 0.11);
          const whipEase = td.snapT * td.snapT;
          td.curX = td.snapStartX + (lobes[0].x - td.snapStartX) * whipEase;
          td.curY = td.snapStartY + (lobes[0].y - td.snapStartY) * whipEase;
          td.weight = Math.max(0, 1 - td.snapT);
          td.tension = Math.max(0.2, 1 - td.snapT * 0.7);
          if (td.weight > 0.005) {
            hasAnyTether = true;
          } else {
            td.active = false;
            td.weight = 0;
          }
        }
      }

      let useGlassClip = false;
      let glassCenterX = 0;
      let glassCenterY = 0;
      let glassHalfW = 19;
      let glassHalfH = 41;

      if (cap?.innerRect) {
        glassCenterX = (cap.innerRect.left + cap.innerRect.right) * 0.5;
        glassCenterY = (cap.innerRect.top + cap.innerRect.bottom) * 0.5;
        glassHalfW = Math.max(8, cap.innerRect.width * 0.5);
        glassHalfH = Math.max(16, cap.innerRect.height * 0.5);
      }

      // === CONTAINED PHASE: writhing inside the glass vial, rest of page 100% clear ===
      if (capPhase === 'contained' && cap?.innerRect) {
        useGlassClip = true;
        simState.containBlend = 1;
        simState.globalAlpha = 1;
        simState.sinkFactor = 0;
        simState.wakeFlare = Math.max(0, simState.wakeFlare - dt * 3);

        // Slow heavy sloshing & pressing against left/right/top/bottom glass walls
        const tW = simState.fluidPhase * 0.62;
        simState.containDriftX = Math.sin(tW * 1.35) * (glassHalfW * 0.42);
        simState.containDriftY = Math.cos(tW * 0.92) * (glassHalfH * 0.52);

        lobes[0].x = glassCenterX + simState.containDriftX;
        lobes[0].y = glassCenterY + simState.containDriftY;
        lobes[0].z = 0.165 + Math.sin(tW * 2.1) * 0.025;
        lobes[0].r = 0.34 + Math.sin(tW * 1.7) * 0.03;

        for (let i = 1; i < 4; i++) {
          const ang = tW * (i % 2 === 0 ? 1.1 : -0.9) + i * 2.1;
          lobes[i].x = lobes[0].x + Math.cos(ang) * (7.5 + 3.5 * Math.sin(tW + i));
          lobes[i].y = lobes[0].y + Math.sin(ang) * (11.5 + 5.0 * Math.cos(tW * 1.2 + i));
          lobes[i].z = 0.13 + Math.sin(tW + i * 1.5) * 0.02;
          lobes[i].r = 0.24 + 0.025 * Math.cos(tW * 1.4 + i);
        }

        // Tendrils crawl, reach, and press actively against the inner glass walls
        for (let j = 0; j < 6; j++) {
          const s = streams[j];
          const wallAng = tW * (j % 2 === 0 ? 0.9 : -0.75) + s.sectorAngle;
          const reachX = Math.cos(wallAng) * (glassHalfW * 1.18);
          const reachY = Math.sin(wallAng) * (glassHalfH * 0.98);
          s.x = Math.max(
            cap.innerRect.left - 2,
            Math.min(cap.innerRect.right + 2, glassCenterX + reachX)
          );
          s.y = Math.max(
            cap.innerRect.top - 2,
            Math.min(cap.innerRect.bottom + 2, glassCenterY + reachY)
          );
          s.z = 0.08 + 0.05 * Math.sin(tW * 2 + j);
          s.tipParam = 1.15;
          s.state = 'planted';
        }
        updateTendrilBeziers(0.88, 0);
      }
      // === ENTERING PHASE: funnels vertically into the open capsule mouth ===
      else if (capPhase === 'entering' && cap?.innerRect) {
        simState.enterT = Math.min(1, simState.enterT + dt / 0.52);
        const u = simState.enterT;
        const ease = u * u * (3 - 2 * u);
        simState.globalAlpha = 1;
        simState.sinkFactor = 0;

        // First half dives down into mouth lip, second half slides into vial center
        if (u < 0.48) {
          const k = u / 0.48;
          lobes[0].x = simState.enterStartX + (cap.mouthX - simState.enterStartX) * k;
          lobes[0].y = simState.enterStartY + (cap.mouthY + 10 - simState.enterStartY) * k;
          simState.containBlend = k * 0.35;
        } else {
          const k = (u - 0.48) / 0.52;
          lobes[0].x = cap.mouthX + (glassCenterX - cap.mouthX) * k;
          lobes[0].y = cap.mouthY + 10 + (glassCenterY - (cap.mouthY + 10)) * k;
          simState.containBlend = 0.35 + k * 0.65;
          useGlassClip = true;
        }

        // Elongate vertically slightly as it squeezes through the vial neck
        const stretch = Math.sin(Math.PI * u) * 0.09;
        lobes[0].r = 0.34 - stretch * 0.65;
        lobes[0].z = 0.145;
        for (let i = 1; i < 4; i++) {
          lobes[i].x = lobes[0].x + Math.sin(simState.fluidPhase * 2 + i * 2) * (5 * (1 - ease * 0.4));
          lobes[i].y = lobes[0].y + (i - 2) * (10 + stretch * 65);
          lobes[i].z = 0.12;
          lobes[i].r = 0.22;
        }
        // Pull all 6 tendrils neatly down behind it into the neck
        for (let j = 0; j < 6; j++) {
          const s = streams[j];
          const trailY = -28 * (1 - ease);
          const fanX = Math.cos(s.sectorAngle) * (20 * (1 - ease * 0.72));
          s.x = lobes[0].x + fanX;
          s.y = lobes[0].y + trailY + Math.sin(s.sectorAngle) * 14 * ease;
          s.z = 0.04;
          s.tipParam = 0.9;
        }
        updateTendrilBeziers(0.95, 0);

        if (simState.enterT >= 1) {
          onPhaseChangeRef.current?.('contained');
        }
      }
      // === RELEASING PHASE: oozes/bursts out of mouth pulling sticky melted-root rim strands ===
      else if (capPhase === 'releasing' && cap?.innerRect) {
        simState.releaseT = Math.min(1, simState.releaseT + dt / 0.88);
        simState.globalAlpha = 1;
        simState.sinkFactor = 0;
        simState.wakeFlare = Math.max(0, 1 - simState.releaseT * 1.4);

        const targetX = simState.releaseTargetX;
        const targetY = simState.releaseTargetY;
        const dx = targetX - lobes[0].x;
        const dy = targetY - lobes[0].y;
        const dist = Math.hypot(dx, dy);
        const dirX = dist > 1 ? dx / dist : -0.7;
        const dirY = dist > 1 ? dy / dist : -0.7;
        simState.headingAngle = Math.atan2(dirY, dirX);

        // Soft drop/burst spring pulling away from the rim while rim tar strands tug back!
        const ax = dx * 210 + tetherPullX * 2.1 - simState.coreVx * 18;
        const ay = dy * 210 + tetherPullY * 2.1 - simState.coreVy * 18;
        simState.coreVx += ax * dt;
        simState.coreVy += ay * dt;
        lobes[0].x += simState.coreVx * dt;
        lobes[0].y += simState.coreVy * dt;

        // Smoothly drop glass wall squeeze as soon as the core clears the mouth lip
        const clearedRim = lobes[0].y < cap.mouthY - 12;
        simState.containBlend = clearedRim
          ? Math.max(0, simState.containBlend - dt * 6.5)
          : Math.max(0, simState.containBlend - dt * 2.0);
        useGlassClip = simState.containBlend > 0.25 && !clearedRim;

        lobes[0].z = 0.145 + (1 - simState.releaseT) * 0.04;
        lobes[0].r = 0.34 * (1 + simState.squash * 0.45);
        const coreRadiusPx = lobes[0].r * 46;
        const maxLobeDistPx = 0.55 * coreRadiusPx;
        for (let i = 1; i < 4; i++) {
          const ang = simState.headingAngle + lobes[i].angleOff + Math.sin(simState.fluidPhase + i) * 0.2;
          lobes[i].x = lobes[0].x + Math.cos(ang) * Math.min(maxLobeDistPx, 6.2);
          lobes[i].y = lobes[0].y + Math.sin(ang) * Math.min(maxLobeDistPx, 6.2);
          lobes[i].z = 0.115;
          lobes[i].r = 0.24;
        }

        // Start tendrils reaching out to grab the page surface as it drops free
        for (let j = 0; j < 6; j++) {
          const s = streams[j];
          const ang = simState.headingAngle + s.sectorAngle;
          const reach = s.baseReach * (0.38 + 0.62 * simState.releaseT);
          s.x = lobes[0].x + Math.cos(ang) * reach;
          s.y = lobes[0].y + Math.sin(ang) * reach;
          s.footX = s.x;
          s.footY = s.y;
          s.state = 'planted';
          s.tipParam = 1.05;
        }
        updateTendrilBeziers(1.0, 0);

        if (simState.releaseT >= 1 || (simState.releaseT > 0.56 && !hasAnyTether)) {
          pinAllFeetAround(lobes[0].x, lobes[0].y, 38);
          simState.containBlend = 0;
          // Prevent immediate re-capture onto capsule while cursor is still parked on RELEASE button
          cur.lastMoveMs = performance.now();
          cur.idleSec = 0;
          simState.resolvedIdle = true;
          simState.releaseGraceSec = 1.25;
          simState.mode = 'roam';
          simState.sinkFactor = 0;
          onPhaseChangeRef.current?.('free');
        }
      }
      // === CAPTURING PHASE: crawls rapidly with pull-and-release strides to the open capsule mouth ===
      else if (capPhase === 'capturing' && cap?.visible) {
        simState.globalAlpha = 1;
        simState.sinkFactor = 0;
        const targetX = cap.mouthX;
        const targetY = cap.mouthY - 20;
        const dx = targetX - lobes[0].x;
        const dy = targetY - lobes[0].y;
        const goalDist = Math.hypot(dx, dy);
        const gDirX = goalDist > 1 ? dx / goalDist : 1;
        const gDirY = goalDist > 1 ? dy / goalDist : 0;

        // Steer heading crisply toward capsule mouth
        const desiredHeading = Math.atan2(gDirY, gDirX);
        let diff = desiredHeading - simState.headingAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        simState.headingAngle += diff * (1 - Math.exp(-16 * dt));

        // Urgent grounded pull-and-release strides toward capsule
        const { pullForceX, pullForceY, pullCount } = stepGaitTendrils(
          dt,
          targetX,
          targetY,
          goalDist,
          gDirX,
          gDirY,
          true,
          false
        );

        const damping = pullCount >= 2 ? 10.5 : 13.5;
        const ax = pullForceX + tetherPullX * 2.2 - simState.coreVx * damping;
        const ay = pullForceY + tetherPullY * 2.2 - simState.coreVy * damping;
        simState.coreVx += ax * dt;
        simState.coreVy += ay * dt;
        const vMag = Math.hypot(simState.coreVx, simState.coreVy);
        if (vMag > 1650) {
          simState.coreVx = (simState.coreVx / vMag) * 1650;
          simState.coreVy = (simState.coreVy / vMag) * 1650;
        }
        lobes[0].x += simState.coreVx * dt;
        lobes[0].y += simState.coreVy * dt;

        // Squash & stretch lobes with jelly wobble
        const bodyRScale = 1 + simState.squash * 0.55;
        lobes[0].z = 0.145 - simState.squash * 0.04;
        lobes[0].r = 0.34 * Math.max(0.84, Math.min(1.18, bodyRScale));
        const maxLobeDistPx = 0.55 * (lobes[0].r * 46);
        for (let i = 1; i < 4; i++) {
          const lb = lobes[i];
          const ang = simState.headingAngle + lb.angleOff + Math.sin(simState.fluidPhase + i * 1.9) * 0.14;
          const gx = lobes[0].x + Math.cos(ang) * 6.0 + simState.wobbleX * 0.48;
          const gy = lobes[0].y + Math.sin(ang) * 6.0 + simState.wobbleY * 0.48;
          lb.x += (gx - lb.x) * (1 - Math.exp(-18 * dt));
          lb.y += (gy - lb.y) * (1 - Math.exp(-18 * dt));
          const ldx = lb.x - lobes[0].x;
          const ldy = lb.y - lobes[0].y;
          const lDist = Math.hypot(ldx, ldy);
          if (lDist > maxLobeDistPx && lDist > 0.001) {
            lb.x = lobes[0].x + (ldx / lDist) * maxLobeDistPx;
            lb.y = lobes[0].y + (ldy / lDist) * maxLobeDistPx;
          }
          lb.z = 0.115 - i * 0.007;
          lb.r = [0.34, 0.25, 0.235, 0.24][i] * Math.max(0.85, Math.min(1.14, 1 - simState.squash * 0.35));
        }

        updateTendrilBeziers(1.0, 0);

        if (goalDist < 34) {
          onPhaseChangeRef.current?.('entering');
        }
      }
      // === FREE PHASE: normal grounded pull-and-release following & host coating ===
      else {
        // Stay completely invisible while scrolling (zero visual clutter & zero GPU cost during scroll)
        if (performance.now() < simState.scrollHideUntil) {
          clearHostTakeover();
          simState.globalAlpha = 0;
          cur.lastMoveMs = performance.now();
          cur.idleSec = 0;
          clearGlArea();
          return;
        }
        if (simState.wasScrollHidden) {
          simState.wasScrollHidden = false;
          if (cur.hasMoved && cur.inside) {
            initAt(cur.x, cur.y);
            simState.mode = 'roam';
          }
          cur.lastMoveMs = performance.now();
          cur.idleSec = 0;
          simState.resolvedIdle = false;
        }

        // Respect hero PhotoDots boundary shield
        let shieldBlock = 0;
        const mp = morphRef.current?.current ?? 0;
        if (mp < 0.45 && cur.hasMoved) {
          const factor = mp <= 0.1 ? 1 : Math.max(0, 1 - (mp - 0.1) / 0.35);
          const sb = getPortraitShieldBoundsCss(cssW, cssH);
          const sd = Math.hypot((cur.x - sb.cx) / Math.max(sb.rx, 1), (cur.y - sb.cy) / Math.max(sb.ry, 1));
          if (sd < 1.02) {
            shieldBlock = factor * (1 - Math.max(0, Math.min(1, (sd - 0.72) / 0.3)));
          }
        }

        const shouldShow = cur.inside && cur.hasMoved && shieldBlock < 0.6;
        if (!shouldShow) {
          if (simState.mode === 'sunk' || simState.mode === 'crawl') {
            triggerWake({ fromExit: false });
          }
          simState.globalAlpha = Math.max(0, simState.globalAlpha - dt * 6.5);
          if (simState.globalAlpha <= 0.004) {
            clearGlArea();
            return;
          }
        } else {
          if (shieldBlock < 0.2) {
            cur.idleSec = (performance.now() - (cur.lastMoveMs || performance.now())) / 1000;
          } else {
            cur.lastMoveMs = performance.now();
            cur.idleSec = 0;
          }

          if (simState.mode === 'hidden') {
            simState.mode = 'roam';
          }

          if (cur.idleSec >= IDLE_THRESHOLD_SEC && !simState.resolvedIdle && simState.mode !== 'sunk') {
            simState.resolvedIdle = true;
            const nextHost = resolveIdleHost(cur.x, cur.y, legoRef.current, capsuleRef.current, mp);
            if (nextHost) {
              simState.host = nextHost;
              simState.mode = 'crawl';
            }
          }
        }

        // Heading follows filtered cursor trajectory smoothly
        const dirDecay = Math.exp(-5.5 * dt);
        simState.dirVecX = simState.dirVecX * dirDecay + moveStepX;
        simState.dirVecY = simState.dirVecY * dirDecay + moveStepY;
        const dirMag = Math.hypot(simState.dirVecX, simState.dirVecY);
        if (dirMag > 2.0) {
          const desiredHeading = Math.atan2(simState.dirVecY, simState.dirVecX);
          let diff = desiredHeading - simState.headingAngle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          simState.headingAngle += diff * (1 - Math.exp(-(5.5 + 7 * Math.min(1, dirMag / 18)) * dt));
        }

        const rawAct = Math.max(0, Math.min(1, (cur.speed - 0.04) / 0.28));
        const targetMotionAmp = rawAct * rawAct * (3 - 2 * rawAct);
        simState.motionBlend += (targetMotionAmp - simState.motionBlend) * (1 - Math.exp(-5 * dt));

        // Target point (trails slightly behind OS cursor in open space, or rests beside mouth right after release)
        simState.releaseGraceSec = Math.max(0, simState.releaseGraceSec - dt);
        if (simState.releaseGraceSec > 0 && cur.speed > 0.14) {
          // User moved cursor deliberately after release — resume following immediately!
          simState.releaseGraceSec = 0;
        }

        // === STRICT 3-ZONE PROXIMITY & VACUUM-PINCH DISPATCH CONTROLLER ===
        let handledZone = false;
        if (simState.mode === 'sunk' && simState.host && shouldShow) {
          const liveRect = getLiveHostRect(simState.host, legoRef.current, capsuleRef.current);
          if (!liveRect) {
            clearHostTakeover();
            simState.host = null;
            simState.mode = 'wake';
          } else {
            // Keep symbiote steadily bonded and coated in glossy Venom-black in Zones 1 & 2
            simState.sinkFactor = Math.min(1, simState.sinkFactor + dt / 0.24);
            if (simState.sinkFactor > 0.22) {
              applyHostInfection(simState.host);
            }

            const focal = getClosestPerimeterPoint(liveRect, cur.x, cur.y);

            // ZONE 3: Cursor FAR AWAY (> ~135px outside host border) -> Vacuum-Pinch Dispatch & Directional Peel!
            if (!focal.inside && focal.dist > PINCH_BREAK_DIST) {
              dispatchFromHost(simState.host, cur.x, cur.y);
              handledZone = false;
            }
            // ZONE 1: Cursor ON Hosted Object -> Quiet & Bonded (smoothly slurp-back any active pinch strands!)
            else if (focal.inside || focal.dist <= 1.5) {
              handledZone = true;
              simState.pinchFactor = Math.max(0, simState.pinchFactor - dt * 5.8);
              simState.pinchTension = simState.pinchFactor;
              simState.pinchPreSnap = 0;

              if (simState.pinchFactor <= 0.025) {
                // Fully quiet inside host: zero strands, zero jitter, zero draw calls
                simState.pinchInZone2 = false;
                simState.pinchFactor = 0;
                resetTethers();
                hasAnyTether = false;
                simState.globalAlpha = 0;
                lobes[0].x = (liveRect.left + (liveRect.right ?? liveRect.left + liveRect.width)) * 0.5;
                lobes[0].y = (liveRect.top + (liveRect.bottom ?? liveRect.top + liveRect.height)) * 0.5;
              } else {
                // Slurp-back retracting toward focal point
                simState.pinchInZone2 = true;
                const p = simState.pinchFactor;
                const pullDist = p * 26;
                lobes[0].x = simState.pinchFocalX + simState.pinchNx * pullDist;
                lobes[0].y = simState.pinchFocalY + simState.pinchNy * pullDist;
                lobes[0].z = 0.08 + p * 0.06;
                lobes[0].r = 0.14 + p * 0.11;
                for (let i = 1; i < 4; i++) {
                  lobes[i].x = simState.pinchFocalX + simState.pinchNx * (pullDist * 0.25);
                  lobes[i].y = simState.pinchFocalY + simState.pinchNy * (pullDist * 0.25);
                  lobes[i].z = 0.06 + p * 0.05;
                  lobes[i].r = 0.12 + p * 0.09;
                }
                for (let t = 0; t < STRAND_COUNT; t++) {
                  const td = tethers[t];
                  td.tension = p * 0.45;
                  td.weight = Math.min(1, p * 1.35);
                  td.curX = td.anchorX;
                  td.curY = td.anchorY;
                }
                for (let j = 0; j < 6; j++) streams[j].active = 0;
                hasAnyTether = true;
                simState.globalAlpha = Math.min(1, p * 2.2);
              }
            }
            // ZONE 2: Cursor NEAR Hosted Object (0px..135px outside edge) -> Vacuum-Pinch Bulge + Webbed Tar-Pull!
            else {
              handledZone = true;
              simState.pinchInZone2 = true;
              const targetTension = Math.max(0.02, Math.min(1, focal.dist / PINCH_BREAK_DIST));
              const rate = targetTension > simState.pinchFactor ? 16 : 9;
              const k = 1 - Math.exp(-rate * dt);
              simState.pinchFactor += (targetTension - simState.pinchFactor) * k;
              simState.pinchTension = simState.pinchFactor;

              // Pre-snap zone (80% -> 100%)
              const preSnap = Math.max(0, Math.min(1, (simState.pinchTension - 0.78) / 0.22));
              simState.pinchPreSnap = preSnap;

              // Track closest focal point smoothly on the host perimeter
              simState.pinchFocalX = focal.x;
              simState.pinchFocalY = focal.y;
              simState.pinchNx = focal.nx;
              simState.pinchNy = focal.ny;

              // Stretch apex toward cursor with elastic rubbery drag + subtle pre-snap high-tension tremor
              const pullRatio = 0.26 + 0.44 * simState.pinchFactor;
              const vibAmp = preSnap * 2.1;
              const tx = -focal.ny;
              const ty = focal.nx;
              const vib = Math.sin(simState.surfacePhase * 70) * vibAmp;
              const apexX = focal.x + (cur.x - focal.x) * pullRatio + tx * vib;
              const apexY = focal.y + (cur.y - focal.y) * pullRatio + ty * vib;

              const pf = simState.pinchFactor;
              lobes[0].x += (apexX - lobes[0].x) * (1 - Math.exp(-22 * dt));
              lobes[0].y += (apexY - lobes[0].y) * (1 - Math.exp(-22 * dt));
              lobes[0].z = 0.1 + 0.045 * pf;
              lobes[0].r = 0.17 + 0.125 * (1 - pf * 0.22);

              // Flared glossy vacuum-pinch bulge pressed directly onto the host perimeter focal spot
              const bulgeSpread = 5 + pf * 4;
              lobes[1].x = focal.x + focal.nx * 3 + tx * bulgeSpread;
              lobes[1].y = focal.y + focal.ny * 3 + ty * bulgeSpread;
              lobes[1].z = 0.095 + 0.03 * pf;
              lobes[1].r = 0.16 + 0.065 * pf;

              lobes[2].x = focal.x + focal.nx * 3 - tx * bulgeSpread;
              lobes[2].y = focal.y + focal.ny * 3 - ty * bulgeSpread;
              lobes[2].z = 0.095 + 0.03 * pf;
              lobes[2].r = 0.16 + 0.065 * pf;

              lobes[3].x = focal.x + focal.nx * (6 + pf * 5);
              lobes[3].y = focal.y + focal.ny * (6 + pf * 5);
              lobes[3].z = 0.115;
              lobes[3].r = 0.17 + 0.04 * (1 - pf * 0.35);

              // Anchor 7 melted-root webbed tar strands tightly around the focal perimeter point
              const focalAnchors = computeFocalAnchors(focal, liveRect, STRAND_COUNT);
              for (let t = 0; t < STRAND_COUNT; t++) {
                const td = tethers[t];
                const pt = focalAnchors[t];
                td.active = true;
                td.snapped = false;
                td.anchorX = pt.x;
                td.anchorY = pt.y;
                td.curX = pt.x;
                td.curY = pt.y;
                td.tension = Math.min(1, simState.pinchTension * (0.88 + 0.18 * (t % 2)));
                td.weight = Math.min(1, 0.35 + pf * 0.9);
              }
              hasAnyTether = true;
              // Keep walking tendrils tucked inside focal bulge during Zone 2
              for (let j = 0; j < 6; j++) streams[j].active = 0;
              simState.globalAlpha = Math.min(1, 0.55 + pf * 0.65);
            }
          }
        }

        if (!handledZone) {
          let targetX = cur.x;
          let targetY = cur.y;
          if (simState.releaseGraceSec > 0 && cap?.visible) {
            targetX = simState.releaseTargetX;
            targetY = simState.releaseTargetY;
            simState.sinkFactor = 0;
            simState.globalAlpha = 1;
            simState.mode = 'roam';
          } else if (simState.mode === 'roam' || simState.mode === 'wake') {
            const dirX = Math.cos(simState.headingAngle);
            const dirY = Math.sin(simState.headingAngle);
            const trailGap = 16 + simState.motionBlend * 12;
            targetX = simState.filtX - dirX * trailGap;
            targetY = simState.filtY - dirY * trailGap;

            simState.sinkFactor = Math.max(0, simState.sinkFactor - dt / 0.16);
            simState.wakeFlare = Math.max(0, simState.wakeFlare - dt * 4.5);
            if (simState.mode === 'wake' && simState.sinkFactor <= 0.01) {
              simState.mode = 'roam';
            }
          } else if (simState.mode === 'crawl' && simState.host) {
            targetX = simState.host.cx;
            targetY = simState.host.cy;
            if (Math.hypot(targetX - lobes[0].x, targetY - lobes[0].y) < 14) {
              simState.mode = 'sunk';
              simState.pinchFactor = 0;
              simState.pinchTension = 0;
              simState.pinchPreSnap = 0;
              simState.pinchInZone2 = false;
            }
          }

          if (shouldShow && simState.mode !== 'sunk') {
            const sinkFade =
              simState.sinkFactor <= 0.62
                ? 1
                : Math.max(0, 1 - (simState.sinkFactor - 0.62) / 0.3);
            const targetAlpha = (1 - shieldBlock) * sinkFade;
            const alphaSmooth = 1 - Math.exp(-(simState.mode === 'wake' ? 20 : 12) * dt);
            simState.globalAlpha += (targetAlpha - simState.globalAlpha) * alphaSmooth;
          }

          // Guard against non-finite spring states
          if (!Number.isFinite(lobes[0].x) || !Number.isFinite(lobes[0].y)) {
            initAt(targetX, targetY);
            simState.coreVx = 0;
            simState.coreVy = 0;
            resetTethers();
          }

          const toGoalX = targetX - lobes[0].x;
          const toGoalY = targetY - lobes[0].y;
          const goalDist = Math.hypot(toGoalX, toGoalY);
          const gDirX = goalDist > 0.5 ? toGoalX / goalDist : Math.cos(simState.headingAngle);
          const gDirY = goalDist > 0.5 ? toGoalY / goalDist : Math.sin(simState.headingAngle);

          // If heading toward target far away, steer heading directly toward target so front tendrils reach ahead!
          if (goalDist > 26 && simState.mode !== 'sunk') {
            const directAng = Math.atan2(gDirY, gDirX);
            let hDiff = directAng - simState.headingAngle;
            while (hDiff > Math.PI) hDiff -= Math.PI * 2;
            while (hDiff < -Math.PI) hDiff += Math.PI * 2;
            simState.headingAngle += hDiff * (1 - Math.exp(-9.5 * dt));
          }

          const isResting = simState.mode === 'sunk' || goalDist <= 13;
          const isUrgent = simState.mode === 'crawl' || goalDist > 180;

          // Grounded Pull-and-Release locomotion!
          const { pullForceX, pullForceY, pullCount } = stepGaitTendrils(
            dt,
            targetX,
            targetY,
            goalDist,
            gDirX,
            gDirY,
            isUrgent,
            isResting
          );

          // Heavy surface friction when few tendrils pull → unmistakable surge-and-settle weight!
          const surfaceDamping = isResting
            ? 24.0
            : pullCount >= 2
              ? 10.5
              : pullCount === 1
                ? 13.0
                : 17.5;

          const maxCoreSpeed = isUrgent ? 1280 : 880;
          const ax = pullForceX + tetherPullX * 2.2 - simState.coreVx * surfaceDamping;
          const ay = pullForceY + tetherPullY * 2.2 - simState.coreVy * surfaceDamping;
          simState.coreVx += ax * dt;
          simState.coreVy += ay * dt;

          const vMag = Math.hypot(simState.coreVx, simState.coreVy);
          if (vMag > maxCoreSpeed) {
            const clampV = maxCoreSpeed / vMag;
            simState.coreVx *= clampV;
            simState.coreVy *= clampV;
          }
          lobes[0].x += simState.coreVx * dt;
          lobes[0].y += simState.coreVy * dt;

          // Heavy wet jelly core volume + spring-damped squash/stretch wobble
          const sinkZ = simState.sinkFactor * 0.96;
          const flareScale = 1 + simState.wakeFlare * 0.26;
          const bodyRadiusScale = Math.max(0.08, (1 - simState.sinkFactor * 0.84) * flareScale);
          const baseLobeRadii = [0.34, 0.25, 0.235, 0.24];
          const pullSquash = Math.max(-0.1, Math.min(0.14, simState.squash));

          lobes[0].z =
            0.145 +
            (Math.sin(simState.fluidPhase * 0.85) * 0.008 - pullSquash * 0.04) *
              (1 - simState.sinkFactor) -
            sinkZ;
          lobes[0].r = baseLobeRadii[0] * bodyRadiusScale * (1 + pullSquash * 0.42);

          const coreRadiusPx = lobes[0].r * 46;
          const maxLobeDistPx = 0.55 * coreRadiusPx;

          for (let i = 1; i < 4; i++) {
            const lb = lobes[i];
            const swayAng =
              simState.headingAngle +
              lb.angleOff +
              Math.sin(simState.fluidPhase * 0.78 + i * 1.9) * 0.12;
            const goalDistL = Math.min(
              maxLobeDistPx,
              (5.2 + 2.2 * Math.sin(simState.fluidPhase + i * 1.7) * 0.5) *
                (1 - simState.sinkFactor * 0.75)
            );
            // Lobes trail slightly with jelly wobble inertia on every surge & settle!
            const goalX = lobes[0].x + Math.cos(swayAng) * goalDistL + simState.wobbleX * 0.55;
            const goalY = lobes[0].y + Math.sin(swayAng) * goalDistL + simState.wobbleY * 0.55;
            const f = 1 - Math.exp(-15 * dt);
            lb.x += (goalX - lb.x) * f;
            lb.y += (goalY - lb.y) * f;

            const ldx = lb.x - lobes[0].x;
            const ldy = lb.y - lobes[0].y;
            const lDist = Math.hypot(ldx, ldy);
            if (lDist > maxLobeDistPx && lDist > 0.0001) {
              const clampScale = maxLobeDistPx / lDist;
              lb.x = lobes[0].x + ldx * clampScale;
              lb.y = lobes[0].y + ldy * clampScale;
            }

            lb.z =
              0.115 -
              i * 0.008 +
              Math.sin(simState.fluidPhase * 0.95 + i * 1.7) * 0.009 * (1 - simState.sinkFactor) -
              sinkZ;
            lb.r = baseLobeRadii[i] * bodyRadiusScale * (0.97 + 0.04 * Math.sin(simState.fluidPhase + i) - pullSquash * 0.25);
          }

          // Update curved grappling Bezier segments & sink contract
          const sinkContract = 1 - simState.sinkFactor;
          const spiralTwist = simState.sinkFactor * 2.1;
          updateTendrilBeziers(sinkContract, spiralTwist);
        }
      }

      // Animate Zone 3 directional peel-off retracting glossy Venom coating toward exit focal point
      if (simState.peelEl) {
        simState.peelProgress += dt / Math.max(0.18, simState.peelDuration);
        const u = Math.min(1, simState.peelProgress);
        const ease = u * u * (3 - 2 * u);
        const cutPct = Math.min(100, ease * 108);
        const rem = Math.max(0, 1 - ease);
        simState.peelEl.style.setProperty('--venom-peel-cut', `${cutPct.toFixed(1)}%`);
        simState.peelEl.style.setProperty('--venom-peel-rem', rem.toFixed(3));
        if (u >= 1) {
          stripHostClasses(simState.peelEl);
          simState.peelEl = null;
          simState.peelKind = null;
          simState.peelProgress = 0;
        }
      }

      // Clear 3D LEGO host infection after brief eruption overlap
      if (simState.detachingHost) {
        simState.detachElapsed += dt;
        const pullAwayDist = Math.hypot(
          lobes[0].x - simState.detachingHost.cx,
          lobes[0].y - simState.detachingHost.cy
        );
        if (attachedTetherCount <= 2 || pullAwayDist > 158 || simState.detachElapsed > 0.44) {
          if (simState.detachingHost.kind === 'lego' && legoRef.current?.current) {
            legoRef.current.current.isInfected = false;
          }
          simState.detachingHost = null;
        }
      }

      // Apply fallback shimmer overlay only for unwrapped range word matches
      if (capPhase === 'free' && simState.mode === 'sunk' && simState.host?.kind === 'word' && !simState.host.el && simState.host.rect && shimmerRef.current) {
        const hr = simState.host.rect;
        const sh = shimmerRef.current;
        const shOp = Math.max(0, Math.min(0.88, ((simState.sinkFactor - 0.38) / 0.42) * 0.88));
        sh.style.left = `${Math.round(hr.left - 4)}px`;
        sh.style.top = `${Math.round(hr.top - 2)}px`;
        sh.style.width = `${Math.round(hr.width + 8)}px`;
        sh.style.height = `${Math.round(hr.height + 4)}px`;
        sh.style.opacity = shOp.toFixed(2);
      } else if (shimmerRef.current && shimmerRef.current.style.opacity !== '0') {
        shimmerRef.current.style.opacity = '0';
      }

      if (simState.globalAlpha <= 0.005) {
        clearGlArea();
        return;
      }

      // Compute tight WebGL scissor box (ultra-tiny inside glass tube when contained -> 0% overhead!)
      let minX = lobes[0].x;
      let maxX = lobes[0].x;
      let minY = lobes[0].y;
      let maxY = lobes[0].y;

      if (capPhase === 'contained' && cap?.innerRect) {
        minX = cap.innerRect.left;
        maxX = cap.innerRect.right;
        minY = cap.innerRect.top;
        maxY = cap.innerRect.bottom;
      } else {
        for (let i = 1; i < 4; i++) {
          if (lobes[i].x < minX) minX = lobes[i].x;
          if (lobes[i].x > maxX) maxX = lobes[i].x;
          if (lobes[i].y < minY) minY = lobes[i].y;
          if (lobes[i].y > maxY) maxY = lobes[i].y;
        }
        for (let j = 0; j < 6; j++) {
          const s = streams[j];
          if (s.x < minX) minX = s.x;
          if (s.x > maxX) maxX = s.x;
          if (s.y < minY) minY = s.y;
          if (s.y > maxY) maxY = s.y;
          if (s.cp1x < minX) minX = s.cp1x;
          if (s.cp1x > maxX) maxX = s.cp1x;
          if (s.cp1y < minY) minY = s.cp1y;
          if (s.cp1y > maxY) maxY = s.cp1y;
          if (s.cp2x < minX) minX = s.cp2x;
          if (s.cp2x > maxX) maxX = s.cp2x;
          if (s.cp2y < minY) minY = s.cp2y;
          if (s.cp2y > maxY) maxY = s.cp2y;
        }
        if (hasAnyTether) {
          for (let t = 0; t < STRAND_COUNT; t++) {
            const td = tethers[t];
            if (td.active && td.weight > 0.005) {
              if (td.curX < minX) minX = td.curX;
              if (td.curX > maxX) maxX = td.curX;
              if (td.curY < minY) minY = td.curY;
              if (td.curY > maxY) maxY = td.curY;
            }
          }
        }
      }

      const padCss = capPhase === 'contained' ? 2 : hasAnyTether ? 54 : 44;
      let boxMinX = Math.max(0, Math.floor((minX - padCss) * dpr));
      let boxMaxX = Math.min(width, Math.ceil((maxX + padCss) * dpr));
      let boxMinY = Math.max(0, Math.floor((cssH - (maxY + padCss)) * dpr));
      let boxMaxY = Math.min(height, Math.ceil((cssH - (minY - padCss)) * dpr));

      // Hard scissor clamp to exact inner glass tube rectangle when sealed/entering inside glass
      if (useGlassClip && cap?.innerRect) {
        const gMinX = Math.max(0, Math.floor(cap.innerRect.left * dpr));
        const gMaxX = Math.min(width, Math.ceil(cap.innerRect.right * dpr));
        const gMinY = Math.max(0, Math.floor((cssH - cap.innerRect.bottom) * dpr));
        const gMaxY = Math.min(height, Math.ceil((cssH - cap.innerRect.top) * dpr));
        boxMinX = Math.max(boxMinX, gMinX);
        boxMaxX = Math.min(boxMaxX, gMaxX);
        boxMinY = Math.max(boxMinY, gMinY);
        boxMaxY = Math.min(boxMaxY, gMaxY);
      }

      const prev = simState.prevScissor;
      const dirtyX = prev ? Math.min(prev.x, boxMinX) : boxMinX;
      const dirtyY = prev ? Math.min(prev.y, boxMinY) : boxMinY;
      const dirtyMaxX = prev ? Math.max(prev.x + prev.w, boxMaxX) : boxMaxX;
      const dirtyMaxY = prev ? Math.max(prev.y + prev.h, boxMaxY) : boxMaxY;
      const dirtyW = Math.max(0, dirtyMaxX - dirtyX);
      const dirtyH = Math.max(0, dirtyMaxY - dirtyY);

      if (dirtyW <= 0 || dirtyH <= 0) {
        clearGlArea();
        return;
      }

      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(dirtyX, dirtyY, dirtyW, dirtyH);
      gl.clear(gl.COLOR_BUFFER_BIT);

      const boxW = boxMaxX - boxMinX;
      const boxH = boxMaxY - boxMinY;
      if (boxW <= 0 || boxH <= 0) {
        simState.prevScissor = null;
        simState.isClean = true;
        return;
      }

      gl.scissor(boxMinX, boxMinY, boxW, boxH);

      const originCssX = lobes[0].x;
      const originCssY = lobes[0].y;
      const originPxX = originCssX * dpr;
      const originPxY = (cssH - originCssY) * dpr;

      for (let i = 0; i < 4; i++) {
        lobeUniformArr[i * 4] = (lobes[i].x - originCssX) / 46;
        lobeUniformArr[i * 4 + 1] = -(lobes[i].y - originCssY) / 46;
        lobeUniformArr[i * 4 + 2] = lobes[i].z;
        lobeUniformArr[i * 4 + 3] = lobes[i].r;
      }
      for (let j = 0; j < 6; j++) {
        const td = streams[j];
        cp1UniformArr[j * 4] = (td.cp1x - originCssX) / 46;
        cp1UniformArr[j * 4 + 1] = -(td.cp1y - originCssY) / 46;
        cp1UniformArr[j * 4 + 2] = td.cp1z;
        cp1UniformArr[j * 4 + 3] = td.active;

        cp2UniformArr[j * 4] = (td.cp2x - originCssX) / 46;
        cp2UniformArr[j * 4 + 1] = -(td.cp2y - originCssY) / 46;
        cp2UniformArr[j * 4 + 2] = td.cp2z;
        cp2UniformArr[j * 4 + 3] = td.thick;

        tipUniformArr[j * 4] = (td.x - originCssX) / 46;
        tipUniformArr[j * 4 + 1] = -(td.y - originCssY) / 46;
        tipUniformArr[j * 4 + 2] = td.z;
        tipUniformArr[j * 4 + 3] = td.tipParam * Math.max(0.25, 1 - simState.sinkFactor * 0.65);
      }
      for (let t = 0; t < 8; t++) {
        const td = tethers[t];
        tetherUniformArr[t * 4] = (td.curX - originCssX) / 46;
        tetherUniformArr[t * 4 + 1] = -(td.curY - originCssY) / 46;
        tetherUniformArr[t * 4 + 2] = td.tension;
        tetherUniformArr[t * 4 + 3] =
          t < STRAND_COUNT && td.active && td.weight > 0.005
            ? td.weight + (td.primary ? 1.0 : 0.0)
            : 0;
      }

      gl.uniform2f(uniforms.iResolution, width, height);
      gl.uniform2f(uniforms.iOriginPx, originPxX, originPxY);
      gl.uniform1f(uniforms.iPxPerUnit, pxPerUnit);
      gl.uniform1f(uniforms.iTime, simState.surfacePhase);
      gl.uniform1f(uniforms.iIsLight, themeRef.current ? 1 : 0);
      gl.uniform1f(uniforms.iGlobalAlpha, simState.globalAlpha);
      gl.uniform1f(uniforms.iSinkFactor, simState.sinkFactor);
      gl.uniform1f(uniforms.iWakeFlare, simState.wakeFlare);
      gl.uniform1f(uniforms.iHasTethers, hasAnyTether ? 1 : 0);
      gl.uniform1f(uniforms.iContainActive, simState.containBlend);
      gl.uniform4f(
        uniforms.iGlassBox,
        (glassCenterX - originCssX) / 46,
        -(glassCenterY - originCssY) / 46,
        glassHalfW / 46,
        glassHalfH / 46
      );
      gl.uniform4f(
        uniforms.iPinchSpec,
        (simState.pinchFocalX - originCssX) / 46,
        -(simState.pinchFocalY - originCssY) / 46,
        simState.pinchPreSnap,
        simState.pinchInZone2 ? simState.pinchFactor : 0
      );
      gl.uniform4fv(uniforms.iLobes, lobeUniformArr);
      gl.uniform4fv(uniforms.iStreamCP1, cp1UniformArr);
      gl.uniform4fv(uniforms.iStreamCP2, cp2UniformArr);
      gl.uniform4fv(uniforms.iStreamTips, tipUniformArr);
      gl.uniform4fv(uniforms.iTethers, tetherUniformArr);

      gl.drawArrays(gl.TRIANGLES, 0, 6);

      simState.prevScissor = { x: boxMinX, y: boxMinY, w: boxW, h: boxH };
      simState.isClean = false;
    };

    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('mouseleave', handlePointerLeave, { passive: true });
    window.addEventListener('blur', handlePointerLeave, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('wheel', handleScroll, { passive: true });

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('mouseleave', handlePointerLeave);
      window.removeEventListener('blur', handlePointerLeave);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('wheel', handleScroll);
      clearHostTakeover();
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  }, []);

  return (
    <>
      <div
        ref={shimmerRef}
        aria-hidden="true"
        className="venom-host-shimmer pointer-events-none fixed z-30 rounded-md"
        style={{ opacity: 0, transition: 'opacity 180ms ease-out' }}
      />
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-40 h-screen w-screen"
      />
    </>
  );
});

export default VenomSymbiote;
