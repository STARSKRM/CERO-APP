'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/*
 * CERO 3D assistant: procedural Three.js, no .glb, no WebAssembly, no images.
 * Transparent by design: the canvas clears to alpha 0, so nothing behind it may
 * paint a background (no card, no bg-*, no backdrop-filter on any wrapper).
 */

export type CeroAssistantState = 'idle' | 'listening' | 'working' | 'speaking' | 'complete';

export interface Cero3DAssistantProps {
  /** Drive from your AI / voice hooks. Omit to let CERO manage its own state. */
  state?: CeroAssistantState;
  /** Gold seams and optics (#FFC845). */
  godMode?: boolean;
  /** Current route/studio, attached to every question. */
  /** Pass page-context-store's entry as is: `visibleSummary` is read when `summary` is absent. */
  activePageContext?: { pageId: string; pageTitle: string; summary?: string; visibleSummary?: string };
  /** Your existing AI / C6 router call. Returns the reply text. */
  onAskCero?: (
    prompt: string,
    pageContext?: Cero3DAssistantProps['activePageContext']
  ) => Promise<string>;
  /** Called when the user clicks CERO to talk (start your speech-to-text here). */
  onListenStart?: () => void;
  /** Called when the user stops talking. */
  onListenStop?: () => void;
  /** Reuse a mic stream your app already opened. Omit and CERO opens its own while listening. */
  micStream?: MediaStream | null;
  /** CERO's spoken reply as a MediaStream (e.g. audioEl.captureStream()): glow, gap and eyes follow it live. */
  voiceAudio?: MediaStream | null;
  /** Or report CERO's voice loudness yourself, 0..1, read every frame. Wins over voiceAudio. */
  getVoiceLevel?: () => number;
  /** 'hero' = large, in-flow; 'companion' = floating, draggable, every page. */
  mode?: 'hero' | 'companion';
  /** Size of the visible mascot in CSS px. Defaults: hero 420, companion 240. */
  size?: number;
}

const ROUTER_URL = 'http://127.0.0.1:8080/v1/chat/completions'; // C6 router

/** Writes a smoothed 0..1 loudness of a live audio stream into level.current. Returns a stop function. */
function meterStream(stream: MediaStream, level: { current: number }): () => void {
  const ctx = new AudioContext();
  ctx.resume().catch(() => {});
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  const source = ctx.createMediaStreamSource(stream);
  source.connect(analyser);
  const buf = new Uint8Array(analyser.frequencyBinCount);
  let raf = 0;
  const sample = () => {
    raf = requestAnimationFrame(sample);
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.min(1, Math.sqrt(sum / buf.length) * 4.2);
    level.current = level.current * 0.65 + rms * 0.35;
  };
  sample();
  return () => {
    cancelAnimationFrame(raf);
    source.disconnect();
    ctx.close().catch(() => {});
    level.current = 0;
  };
}

// ---------------------------------------------------------------------------
// Shell: 12 + 12 physically separate ceramic plates. Each plate is its own
// closed, thick-walled mesh; neighbours never touch (real air gap through the
// full wall), corners are filleted, outer faces carry three subtle creases meeting at the centre.
// ---------------------------------------------------------------------------
const R_OUTER = 1.295;
const R_INNER = 1.135;
const GAP_HALF = 0.019;  // half the open gap between plates, radians
const FILLET = 0.036;    // corner rounding, radians
const DEG = Math.PI / 180;

/** Polynomial smooth-min: rounds every corner where two plate edges meet. */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Visor rim latitude: flat 13 deg across the brow/chin plate, sloping to 4.5 deg at the sides and back. */
function visorLat(az: number): number {
  const front = Math.cos(az); // 1 = face, -1 = back
  return (4.5 + 8.5 * THREE.MathUtils.smoothstep(front, 0.45, 0.86)) * DEG;
}

/** Rim tuck: the plates curl in up to 3% toward the visor, so the two shells read as one ball, not two caps. */
function tuck(y: number): number {
  return 1 - 0.03 * (1 - THREE.MathUtils.smoothstep(Math.abs(y), 0, 0.55));
}

/** Light layer low in the gaps of one half-shell, seen through the cracks. It never spans the visor. */
function buildUnderGlow(isUpper: boolean): THREE.BufferGeometry {
  const AZ = 96;
  const LAT = 20;
  const sign = isUpper ? 1 : -1;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= LAT; j++) {
    for (let i = 0; i <= AZ; i++) {
      const az = (i / AZ) * Math.PI * 2;
      const lat0 = visorLat(az) + 3 * DEG; // starts behind the rim wall, so it can't show in the visor
      const lat = lat0 + (Math.PI / 2 - lat0) * (j / LAT);
      const y = Math.sin(lat);
      const r = (R_INNER + 0.045) * tuck(y); // a third of the way up the gap: inside the plates' thickness, so it only shows in the cracks
      pos.push(Math.sin(az) * Math.cos(lat) * r, sign * y * r, Math.cos(az) * Math.cos(lat) * r);
    }
  }
  for (let j = 0; j < LAT; j++) {
    for (let i = 0; i < AZ; i++) {
      const a = j * (AZ + 1) + i, b = a + 1, c = a + AZ + 1, d = c + 1;
      if (isUpper) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d); // faces point outward only
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

/**
 * Upper-shell plate centres (lat, az in degrees; az 0 = face, +z).
 * Brow plate dead centre, seams at ~+-30 deg, peaking into the x = 0 crown seam.
 */
function upperTileSites(): THREE.Vector3[] {
  const specs: [number, number][] = [
    [26, 0], [22, 58], [22, -58], [22, 122], [22, -122], [26, 180], // visor ring
    [65, 32], [65, -32], [56, 90], [56, -90], [69, 148], [69, -148], // crown (back pair higher: no 4-way corner at the pole)
  ];
  return specs.map(([lat, az]) =>
    new THREE.Vector3(Math.cos(lat * DEG) * Math.sin(az * DEG), Math.sin(lat * DEG), Math.cos(lat * DEG) * Math.cos(az * DEG))
  );
}

/** Inward distance (rad) from dir to plate i's nearest edge: neighbour bisectors + the visor cut, corners filleted. */
function tileMargin(dir: THREE.Vector3, i: number, sites: THREE.Vector3[]): number {
  const ci = sites[i];
  let margin = 10;
  for (let j = 0; j < sites.length; j++) {
    if (j === i) continue;
    const cj = sites[j];
    const dx = ci.x - cj.x, dy = ci.y - cj.y, dz = ci.z - cj.z;
    const d = (dx * dir.x + dy * dir.y + dz * dir.z) / Math.hypot(dx, dy, dz) - GAP_HALF;
    margin = margin > 5 ? d : smin(margin, d, FILLET);
  }
  const lat = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
  const visor = lat - visorLat(Math.atan2(dir.x, dir.z)); // free edge: no gap inset
  return smin(margin, visor, FILLET);
}

/** Appends one closed plate mesh (outer face -> bevel -> wall with LED groove -> inner face) to the shared buffers. */
function appendTile(
  i: number,
  sites: THREE.Vector3[],
  out: TileBuffers
): void {
  const ANG = 144;
  const site = sites[i];

  // Plate centre = margin-weighted centroid, so every polar ray crosses the edge exactly once.
  const up0 = Math.abs(site.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const s1 = new THREE.Vector3().crossVectors(up0, site).normalize();
  const s2 = new THREE.Vector3().crossVectors(site, s1).normalize();
  const n = site.clone().multiplyScalar(0.5);
  const ray = new THREE.Vector3();
  for (let r = 0.04; r <= 0.5; r += 0.04) {
    for (let a = 0; a < 32; a++) {
      const th = (a / 32) * Math.PI * 2;
      ray.copy(site).multiplyScalar(Math.cos(r))
        .addScaledVector(s1, Math.cos(th) * Math.sin(r))
        .addScaledVector(s2, Math.sin(th) * Math.sin(r));
      const m = tileMargin(ray, i, sites);
      if (m > 0) n.addScaledVector(ray, m);
    }
  }
  n.normalize();

  // Local frame: t1 horizontal, t2 toward the pole (so each plate's top crease points at the pole).
  const up = Math.abs(n.y) < 0.95 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, -1);
  const t1 = new THREE.Vector3().crossVectors(up, n).normalize();
  const t2 = new THREE.Vector3().crossVectors(n, t1).normalize();
  const setRay = (rho: number, th: number) =>
    ray.copy(n).multiplyScalar(Math.cos(rho))
      .addScaledVector(t1, Math.cos(th) * Math.sin(rho))
      .addScaledVector(t2, Math.sin(th) * Math.sin(rho));

  // Edge distance along every polar ray (march out, then bisect).
  const edge = new Float32Array(ANG);
  let meanEdge = 0;
  for (let ia = 0; ia < ANG; ia++) {
    const th = (ia / ANG) * Math.PI * 2;
    let lo = 0;
    let hi = 0.02;
    for (; hi < 1.4; hi += 0.02) {
      setRay(hi, th);
      if (tileMargin(ray, i, sites) < 0) break;
      lo = hi;
    }
    for (let it = 0; it < 18; it++) {
      const mid = (lo + hi) * 0.5;
      setRay(mid, th);
      if (tileMargin(ray, i, sites) >= 0) lo = mid; else hi = mid;
    }
    edge[ia] = lo;
    meanEdge += lo / ANG;
  }

  // Tri facets: three flat planes meeting in three creases at the plate centre (one crease
  // toward the pole, the others 120 degrees apart), blended over the sphere.
  const slope = Math.tan(meanEdge / 2);
  const rhoMid = (meanEdge * 2) / 3;
  const apex = Math.cos(rhoMid) + slope * 0.827 * Math.sin(rhoMid); // keeps the plate's mean radius on the sphere
  const FACET = 0.32;
  const outerRadius = (rho: number, th: number): number => {
    let h = 0;
    for (let m = 0; m < 3; m++) h = Math.max(h, Math.cos(th - Math.PI / 6 - (m * 2 * Math.PI) / 3));
    const facet = apex / (Math.cos(rho) + slope * h * Math.sin(rho));
    return R_OUTER * THREE.MathUtils.lerp(1, facet, FACET);
  };

  // Cross-section stations, outer centre -> rim -> inner centre.
  // [e = angular distance in from the edge (-1 = fraction f of the face), radius fn, glow, inner]
  const BEV = 0.032;          // bevel radius (linear)
  const bevA = BEV / R_OUTER; // ... as an angle
  const GROOVE = 0.012 / R_OUTER;
  // occ = how deep in the gap/cavity a point sits (0 open face .. 1 bottom of the gap): keeps gap centres dark.
  type Station = { e?: number; f?: number; rad: (rho: number, th: number) => number; glow: number; inner: number; occ?: number };
  const st: Station[] = [];
  const FACE = 16;
  for (let k = 1; k <= FACE; k++) st.push({ f: k / FACE, rad: outerRadius, glow: k === FACE ? 0.1 : k === FACE - 1 ? 0.05 : k === FACE - 2 ? 0.02 : 0, inner: 0 }); // 0..0.1 = neon halo reach on the face
  for (let k = 1; k <= 5; k++) {
    const a = (Math.PI / 2) * (1 - k / 5);
    st.push({ e: bevA * (1 - Math.cos(a)), rad: (r, t) => outerRadius(r, t) - BEV + BEV * Math.sin(a), glow: 0.1 + 0.9 * (k / 5) ** 0.7, inner: 0, occ: 0.6 * (k / 5) }); // lip is lit by its LED, not the studio
  }
  const top = (r: number, t: number) => outerRadius(r, t) - BEV;
  st.push({ e: 0, rad: (r, t) => top(r, t) - 0.02, glow: 0.3, inner: 0, occ: 0.35 });
  st.push({ e: GROOVE, rad: (r, t) => top(r, t) - 0.026, glow: 1, inner: 0, occ: 0.2 });  // thin recessed LED groove
  st.push({ e: GROOVE, rad: (r, t) => top(r, t) - 0.044, glow: 1, inner: 0, occ: 0.3 });
  st.push({ e: 0, rad: (r, t) => top(r, t) - 0.05, glow: 0.2, inner: 0.2, occ: 0.8 });
  for (let k = 0; k <= 5; k++) {
    const a = (Math.PI / 2) * (k / 5);
    st.push({ e: bevA * (1 - Math.cos(a)), rad: () => R_INNER + BEV - BEV * Math.sin(a), glow: 0.04 + 0.14 * Math.sin(a), inner: 1, occ: 1 - 0.65 * (k / 5) });
  }
  const INNER = 6;
  for (let k = INNER - 1; k >= 1; k--) st.push({ f: k / INNER, rad: () => R_INNER, glow: 0, inner: 1, occ: 0.3 });

  const base = out.pos.length / 3;
  for (const s of st) {
    for (let ia = 0; ia < ANG; ia++) {
      const th = (ia / ANG) * Math.PI * 2;
      const rho = s.f !== undefined ? (edge[ia] - bevA) * s.f : edge[ia] - (s.e as number);
      setRay(rho, th);
      const rad = s.rad(rho, th) * tuck(ray.y);
      out.pos.push(ray.x * rad, ray.y * rad, ray.z * rad);
      out.glow.push(s.glow);
      out.inner.push(s.inner);
      out.occ.push(s.occ ?? 0);
    }
  }
  const outerC = out.pos.length / 3;
  const rc = outerRadius(0, 0) * tuck(n.y);
  out.pos.push(n.x * rc, n.y * rc, n.z * rc); out.glow.push(0); out.inner.push(0); out.occ.push(0);
  const innerC = outerC + 1;
  const ri = R_INNER * tuck(n.y);
  out.pos.push(n.x * ri, n.y * ri, n.z * ri); out.glow.push(0); out.inner.push(1); out.occ.push(0.3);

  for (let ia = 0; ia < ANG; ia++) {
    const nx = (ia + 1) % ANG;
    out.idx.push(outerC, base + ia, base + nx);
    for (let r = 0; r < st.length - 1; r++) {
      const a = base + r * ANG + ia, b = base + r * ANG + nx;
      const c = a + ANG, d = b + ANG;
      out.idx.push(a, c, d, a, d, b);
    }
    const lastRow = base + (st.length - 1) * ANG;
    out.idx.push(innerC, lastRow + nx, lastRow + ia);
  }
  while (out.tile.length < out.pos.length / 3) out.tile.push(i);
  out.dir.push(n.x, n.y, n.z);
}

// tile = which plate each vertex belongs to; dir = each plate's outward direction (3 per plate).
type TileBuffers = { pos: number[]; glow: number[]; inner: number[]; occ: number[]; idx: number[]; tile: number[]; dir: number[] };
/** How far each plate floats out from the core while listening: all slightly different, so the shell looks like it is opening. */
const PLATE_LIFT = [0.085, 0.12, 0.1, 0.07, 0.13, 0.09, 0.125, 0.075, 0.095, 0.115, 0.105, 0.065];
/** While open, each plate also draws in 7% around its own centre, so the cracks between plates widen. */
const PLATE_SHRINK = 0.07;
let tileCache: TileBuffers | null = null; // plates are computed once (~0.1 s) and reused by every mount

/** One half-shell (12 plates) as a single geometry. The lower shell is the exact vertical mirror. */
function buildShell(isUpper: boolean): THREE.BufferGeometry {
  if (!tileCache) {
    const sites = upperTileSites();
    const out: TileBuffers = { pos: [], glow: [], inner: [], occ: [], idx: [], tile: [], dir: [] };
    for (let i = 0; i < sites.length; i++) appendTile(i, sites, out);
    tileCache = out;
  }
  const pos = Float32Array.from(tileCache.pos);
  const idx = Uint32Array.from(tileCache.idx);
  // Per-vertex opening offset (plate direction x that plate's distance); the shader applies it while listening.
  const lift = new Float32Array(pos.length);
  for (let v = 0; v < tileCache.tile.length; v++) {
    const ti = tileCache.tile[v];
    const amount = PLATE_LIFT[(ti + (isUpper ? 0 : 5)) % PLATE_LIFT.length]; // lower shell uses a shifted set, so it isn't a mirror of the top
    for (let k = 0; k < 3; k++) {
      const d = tileCache.dir[ti * 3 + k];
      const centre = d * (R_INNER + R_OUTER) * 0.5;
      lift[v * 3 + k] = (d * amount - (pos[v * 3 + k] - centre) * PLATE_SHRINK) * (k === 1 && !isUpper ? -1 : 1);
    }
  }
  // God Mode offsets (upper shell only; the lower shell stays seated): the brow plate sinks away into the core
  // (the forehead plate replaces it), the two front crown plates rise and part, the rest hover a little.
  const god = new Float32Array(pos.length);
  if (isUpper) {
    const mid = (R_INNER + R_OUTER) * 0.5;
    for (let v = 0; v < tileCache.tile.length; v++) {
      const ti = tileCache.tile[v];
      const crown = ti === 6 || ti === 7;
      for (let k = 0; k < 3; k++) {
        const d = tileCache.dir[ti * 3 + k];
        const q = pos[v * 3 + k];
        if (ti === 0) god[v * 3 + k] = d * 0.78 - q;
        else god[v * 3 + k] = d * GOD_FLOAT[ti] - (q - d * mid) * (crown ? 0.03 : 0.045)
          + (crown ? (k === 0 ? Math.sign(tileCache.dir[ti * 3]) * 0.085 : k === 1 ? 0.03 : 0) : 0);
      }
    }
  }
  if (!isUpper) {
    for (let k = 1; k < pos.length; k += 3) pos[k] = -pos[k];
    for (let k = 0; k < idx.length; k += 3) { const a = idx[k]; idx[k] = idx[k + 1]; idx[k + 1] = a; }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aEdgeGlow', new THREE.Float32BufferAttribute(tileCache.glow, 1));
  geo.setAttribute('aInner', new THREE.Float32BufferAttribute(tileCache.inner, 1));
  geo.setAttribute('aOcc', new THREE.Float32BufferAttribute(tileCache.occ, 1));
  geo.setAttribute('aLift', new THREE.BufferAttribute(lift, 3));
  geo.setAttribute('aGod', new THREE.BufferAttribute(god, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  return geo;
}

// ======================= God Mode parts (drawn only while godMode is on) =======================
const GOD_SCALE = 1.45;  // CERO's size in God Mode
const GOD_CANVAS = 1.8;  // God Mode draws on a canvas this much larger: room for the bigger body plus the wing pods
/** How far each upper plate hovers off the core in God Mode (0 = the brow plate, which is replaced). */
const GOD_FLOAT = [0, 0.05, 0.05, 0.04, 0.04, 0.035, 0.15, 0.15, 0.055, 0.055, 0.045, 0.045];

/**
 * Forehead plate: one smooth armor plate with two "ears" and an open notch on top, a flat lower brow edge
 * and temple facets folded back around the head. aFlat = its unfolded x/y, for the backlit logo shader.
 */
function buildForehead(): THREE.BufferGeometry {
  const half: [number, number][] = [[0, 0.2], [0.08, 0.2], [0.4, 0.45], [0.62, 0.38], [0.76, 0.14], [0.74, -0.14], [0.56, -0.45], [0, -0.45]];
  const corners: [number, number][] = [...half, ...half.slice(1, -1).reverse().map(([x, y]): [number, number] => [-x, y])];
  const outline: [number, number][] = [];
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length];
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.035));
    for (let k = 0; k < n; k++) outline.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  const T = 0.07;
  // Rings of the outline scaled toward the centre: [scale, height, is top face, rim light]
  const st: [number, number, number, number][] = [
    [0.14, T, 1, 0], [0.3, T, 1, 0], [0.46, T, 1, 0], [0.62, T, 1, 0], [0.78, T, 1, 0], [0.9, T, 1, 0], [0.965, T, 1, 0],
    [0.99, T - 0.008, 0, 0], [1, T - 0.026, 0, 0], [1, 0.014, 0, 0.5], [0.985, 0, 0, 1], [0.5, 0, 0, 0.2],
  ];
  const FOLD = 38 * DEG;
  const phi = (x: number) => FOLD * THREE.MathUtils.smoothstep(Math.abs(x), 0.24, 0.5) * Math.sign(x);
  const pos: number[] = [];
  const flat: number[] = [];
  const top: number[] = [];
  const rim: number[] = [];
  const put = (x: number, y: number, z: number, isTop: number, r: number) => {
    // Fold the temples back: walk along the plate, turning by phi, then step out along the local normal.
    let X = 0, Z = 0;
    const dx = x / 24;
    for (let i = 0; i < 24; i++) { const a = phi((i + 0.5) * dx); X += Math.cos(a) * dx; Z -= Math.sin(a) * dx; }
    const a = phi(x);
    pos.push(X + Math.sin(a) * z, y, Z + Math.cos(a) * z);
    flat.push(x, y); top.push(isTop); rim.push(r);
  };
  const N = outline.length;
  st.forEach(([sc, z, isTop, r]) => outline.forEach(([x, y]) => put(x * sc, y * sc, z, isTop, r)));
  const topC = pos.length / 3; put(0, 0, T, 1, 0);
  const botC = topC + 1; put(0, 0, 0, 0, 0);
  const idx: number[] = [];
  for (let k = 0; k < N; k++) {
    const k1 = (k + 1) % N;
    idx.push(topC, k1, k);
    for (let j = 0; j < st.length - 1; j++) {
      const a = j * N + k, b = j * N + k1, c = (j + 1) * N + k, d = (j + 1) * N + k1;
      idx.push(a, b, c, b, d, c);
    }
    idx.push((st.length - 1) * N + k, (st.length - 1) * N + k1, botC);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aFlat', new THREE.Float32BufferAttribute(flat, 2));
  geo.setAttribute('aTop', new THREE.Float32BufferAttribute(top, 1));
  geo.setAttribute('aRim', new THREE.Float32BufferAttribute(rim, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Wing pod: a sharp-faceted, tapered hexagonal crystal. Local +x runs from its root (near CERO) to its tip. */
function buildPod(): THREE.BufferGeometry {
  const L = 1.1, W = 0.56, T = 0.32;
  const prof: [number, number, number][] = [[0, 0.42, 0.5], [0.15, 1, 1], [0.6, 0.9, 0.94], [1, 0.32, 0.42]]; // x/L, width, thickness
  const rings = prof.map(([x, sw, st]) =>
    [[0.5, 0], [0.27, 0.5], [-0.27, 0.5], [-0.5, 0], [-0.27, -0.5], [0.27, -0.5]].map(([y, z]) => new THREE.Vector3(x * L, y * W * sw, z * T * st))
  );
  const pos: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  const c0 = new THREE.Vector3(0, 0, 0);
  const c1 = new THREE.Vector3(L, 0, 0);
  for (let m = 0; m < 6; m++) {
    const n = (m + 1) % 6;
    for (let i = 0; i < rings.length - 1; i++) {
      tri(rings[i][m], rings[i + 1][n], rings[i + 1][m]);
      tri(rings[i][m], rings[i][n], rings[i + 1][n]);
    }
    tri(c0, rings[0][n], rings[0][m]);
    tri(c1, rings[rings.length - 1][m], rings[rings.length - 1][n]);
  }
  const count = pos.length / 3;
  const flat = new Float32Array(count * 2);
  for (let v = 0; v < count; v++) { flat[v * 2] = pos[v * 3]; flat[v * 2 + 1] = pos[v * 3 + 1]; }
  const geo = new THREE.BufferGeometry(); // not indexed: every face keeps its own flat normal
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aFlat', new THREE.BufferAttribute(flat, 2));
  geo.setAttribute('aTop', new THREE.BufferAttribute(new Float32Array(count).fill(1), 1));
  geo.setAttribute('aRim', new THREE.BufferAttribute(new Float32Array(count), 1));
  geo.computeVertexNormals();
  return geo;
}

// Vent centre on the lower cheek (lat -30, az 48), its long axis (slats stack along it) and its short axis.
const VENT_POS = new THREE.Vector3(Math.cos(-30 * DEG) * Math.sin(48 * DEG), Math.sin(-30 * DEG), Math.cos(-30 * DEG) * Math.cos(48 * DEG));
const VENT_EAST = new THREE.Vector3(Math.cos(48 * DEG), 0, -Math.sin(48 * DEG));
const VENT_NORTH = new THREE.Vector3().crossVectors(VENT_POS, VENT_EAST);
const VENT_AXIS = VENT_EAST.clone().add(VENT_NORTH).normalize();
const glslVec3 = (v: THREE.Vector3) => `vec3(${v.x.toFixed(5)}, ${v.y.toFixed(5)}, ${v.z.toFixed(5)})`;
const VENT_C = glslVec3(VENT_POS);
const VENT_U = glslVec3(VENT_AXIS);
const VENT_V = glslVec3(VENT_NORTH.clone().sub(VENT_EAST).normalize());

/** Backlit CERO LABS lattice: 6 outer + 6 inner hollow nodes, 18 bonds, 60-degree symmetry. A glow under the glaze, nothing carved. */
const LOGO_GLSL = `
  vec3 armorGlow(vec2 p, vec3 gold) {
    p -= vec2(0.0, -0.1);
    float sec = floor(atan(p.x, p.y) / 1.0471976 + 0.5) * 1.0471976;
    float ca = cos(sec), sa = sin(sec);
    vec2 q = vec2(sa * p.x + ca * p.y, abs(ca * p.x - sa * p.y)); // folded into one 60-degree wedge, q.x toward a node
    float e = dot(q, vec2(0.8660254, 0.5));
    float dBond = min(abs(e - 0.2 * 0.8660254), abs(e - 0.095 * 0.8660254));     // 6 outer + 6 inner perimeter bonds
    dBond = min(dBond, length(vec2(max(abs(q.x - 0.1475) - 0.0525, 0.0), q.y))); // 6 radial bonds
    float nOut = length(q - vec2(0.2, 0.0));
    float nIn = length(q - vec2(0.095, 0.0));
    float trim = smoothstep(0.03, 0.04, nOut) * smoothstep(0.024, 0.034, nIn);   // bonds stop short of the hollow nodes
    float dNode = min(abs(nOut - 0.024), abs(nIn - 0.018));
    float g = max(exp(-pow(dBond / 0.0105, 2.0)) * trim, exp(-pow(dNode / 0.009, 2.0)));
    float bloom = (exp(-pow(dBond / 0.04, 2.0)) * trim + exp(-pow(dNode / 0.04, 2.0))) * 0.45;
    float fade = 1.0 - smoothstep(0.27, 0.34, length(p));
    return mix(gold, vec3(1.0, 0.82, 0.36), g * 0.6) * (g * 2.8 + bloom) * fade;
  }`;

/** Pod lights: a V-chevron seam near the tip and a bar slit near the root, 2.2x brighter than the chevron. */
const POD_GLSL = `
  vec3 armorGlow(vec2 p, vec3 gold) {
    float chev = abs((p.x - 0.82) + 0.75 * abs(p.y)) * 0.8;
    float bar = length(vec2(max(abs(p.x - 0.38) - 0.15, 0.0), p.y + 0.11));
    float c = exp(-pow(chev / 0.016, 2.0)) + 0.25 * exp(-pow(chev / 0.045, 2.0));
    float b = exp(-pow(bar / 0.02, 2.0)) + 0.3 * exp(-pow(bar / 0.06, 2.0));
    return gold * c * 1.3 + mix(gold, vec3(1.0, 0.9, 0.5), 0.5) * b * 1.3 * 2.2;
  }`;

export const Cero3DAssistant: React.FC<Cero3DAssistantProps> = ({
  state: externalState,
  godMode = false,
  activePageContext,
  onAskCero,
  onListenStart,
  onListenStop,
  micStream,
  voiceAudio,
  getVoiceLevel,
  mode = 'companion',
  size,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizePx = size ?? (mode === 'hero' ? 420 : 240);

  const [internalState, setInternalState] = useState<CeroAssistantState>('idle');
  const activeState = externalState ?? internalState;

  const [isMinimized, setIsMinimized] = useState(false);
  const [dockSide, setDockSide] = useState<'left' | 'right'>('right');
  const [isHidden, setIsHidden] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [lastReply, setLastReply] = useState('CERO online. Click me to talk, or ask about this screen.');

  const stateRef = useRef<CeroAssistantState>(activeState);
  const godModeRef = useRef(godMode);
  const pointerRef = useRef({ x: 0, y: 0, hovering: false });
  const voiceLevelRef = useRef(0);
  const dragRef = useRef({ dragging: false, startX: 0, startY: 0, origX: 0, origY: 0, moved: false });
  const voiceOutRef = useRef(0);
  const getVoiceLevelRef = useRef(getVoiceLevel);
  const hasVoiceAudioRef = useRef(false);

  useEffect(() => { stateRef.current = activeState; }, [activeState]);
  useEffect(() => { godModeRef.current = godMode; }, [godMode]);
  useEffect(() => { getVoiceLevelRef.current = getVoiceLevel; }, [getVoiceLevel]);

  // Real mic loudness while listening, whoever started it (a click here, the menu, or your store).
  useEffect(() => {
    if (activeState !== 'listening') return;
    let cancelled = false;
    let own: MediaStream | null = null;
    let stop = () => {};
    (async () => {
      try {
        const stream = micStream ?? (own = await navigator.mediaDevices.getUserMedia({ audio: true }));
        if (cancelled) { own?.getTracks().forEach((t) => t.stop()); return; }
        stop = meterStream(stream, voiceLevelRef);
      } catch {
        // No mic permission: CERO keeps the listening pose with a soft synthetic pulse.
      }
    })();
    return () => {
      cancelled = true;
      stop();
      own?.getTracks().forEach((t) => t.stop()); // only a stream CERO opened itself
    };
  }, [activeState, micStream]);

  // Real loudness of CERO's own voice while it talks.
  useEffect(() => {
    hasVoiceAudioRef.current = !!voiceAudio;
    if (!voiceAudio) return;
    try {
      return meterStream(voiceAudio, voiceOutRef);
    } catch {
      hasVoiceAudioRef.current = false; // stream has no audio track: fall back to the synthetic pulse
      return undefined;
    }
  }, [voiceAudio]);

  // Companion: start bottom-right, stay on screen when the window resizes.
  useEffect(() => {
    if (mode !== 'companion') return;
    const clamp = () =>
      setPosition((p) => {
        const x = p?.x ?? window.innerWidth - sizePx - 16;
        const y = p?.y ?? window.innerHeight - sizePx - 16;
        return {
          x: Math.max(0, Math.min(window.innerWidth - sizePx, x)),
          y: Math.max(0, Math.min(window.innerHeight - sizePx, y)),
        };
      });
    clamp();
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  }, [mode, sizePx]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setIsHidden(false);
        setIsMinimized(false);
        setIsChatOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggleListening = useCallback(() => {
    if (stateRef.current === 'listening') {
      setInternalState('idle');
      onListenStop?.();
    } else {
      setInternalState('listening');
      setIsChatOpen(true);
      onListenStart?.();
    }
  }, [onListenStart, onListenStop]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const promptText = chatInput.trim();
    if (!promptText) return;
    setChatInput('');
    setInternalState('working');
    try {
      if (onAskCero) {
        setLastReply(await onAskCero(promptText, activePageContext));
      } else {
        const res = await fetch(ROUTER_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: 'c6-auto',
            messages: [
              {
                role: 'system',
                content: `You are CERO, the AI companion in this dashboard. Active screen: ${
                  activePageContext?.pageTitle ?? 'Dashboard'
                } (${activePageContext?.summary ?? activePageContext?.visibleSummary ?? 'Live workspace'}). Keep replies short.`,
              },
              { role: 'user', content: promptText },
            ],
          }),
        });
        if (!res.ok) throw new Error('router offline');
        const data = await res.json();
        setLastReply(data.choices?.[0]?.message?.content ?? 'Done.');
      }
    } catch {
      setLastReply('CERO router is offline. Start it with: pnpm --filter @cero/c6-router dev (port 8080).');
    }
    setInternalState('complete');
    setTimeout(() => setInternalState('idle'), 950);
  };

  // ======================= Three.js engine =======================
  useEffect(() => {
    if (isMinimized || isHidden || !canvasRef.current) return;
    const canvas = canvasRef.current;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    });
    // Supersample 2x on top of the screen's DPR: this is what makes it crisp at small sizes.
    renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, 1) * 2, 3)); // cap 3: light on a laptop GPU
    renderer.setSize(sizePx, sizePx, false);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping; // leaves headroom so the lit plate edges read brighter than the faces
    renderer.toneMappingExposure = 0.8;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene(); // no scene.background: must stay transparent
    // Frame everything (rings + bob + gaze sway) with margin so nothing is clipped at the canvas edge.
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    camera.position.set(0, 1.25, 8.7);
    camera.lookAt(0, 0, 0);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    // Not scene.environment: per-material envMap is the only way envMapIntensity takes effect (three r163+).

    // Studio lighting: environment reflections + top-left key (ceramic clearcoat and titanium need something to reflect).
    const key = new THREE.DirectionalLight(0xffffff, 1.0);
    key.position.set(-3.5, 4.2, 3.5);
    const rim = new THREE.DirectionalLight(0xdfe8ff, 0.6);
    rim.position.set(3.5, -1.5, -3);
    scene.add(key, rim);

    const root = new THREE.Group();
    scene.add(root);

    const u = {
      uSeamColor: { value: new THREE.Color(0xffffff) },
      uSeamIntensity: { value: 1.0 },
      uOpen: { value: 0.0 }, // 0 = plates seated, 1 = plates floated out (listening)
      uTime: { value: 0 },
      uBlink: { value: 1.0 },
      uFocusMorph: { value: 0.0 },
      uVoiceBoost: { value: 0.0 },
      uEyeColor: { value: new THREE.Color(0xffffff) },
      uGaze: { value: new THREE.Vector2() },
      uGod: { value: 0 },      // God Mode morph, springy (can overshoot a little)
      uGodGlow: { value: 0 },  // 0..1: logo, pod lights, vents fade in
      uSwirl: { value: 0 },    // extra core swirl time, runs only in God Mode
    };

    // Shared GLSL: hash, and the slow marbled iridescent hue (#6AEEED, #23C1FB, #C392FD).
    const GLSL_COMMON = `
      float hash3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      vec3 ceroHue(vec3 dir, float t) {
        vec3 p = dir * 3.2;
        float w1 = sin(p.x * 2.4 + p.y * 1.9 - t * 0.55 + sin(p.z * 1.7 + t * 0.2) * 1.3) * 0.5 + 0.5;
        float w2 = cos(p.z * 2.7 - p.x * 2.1 + t * 0.42) * 0.5 + 0.5;
        return mix(mix(vec3(0.416, 0.933, 0.929), vec3(0.137, 0.757, 0.984), w1), vec3(0.765, 0.573, 0.992), w2 * 0.65);
      }
      // Sparse anti-aliased dots (never blocky): returns 0..1 coverage, h = per-dot random.
      float sparseDots(vec3 p, float freq, float keep, float radius, out float h) {
        vec3 q = p * freq;
        h = hash3(floor(q));
        if (h < keep) return 0.0;
        float d = length(fract(q) - 0.5);
        float aa = fwidth(d) + 1e-4;
        return (1.0 - smoothstep(radius - aa, radius + aa, d)) * (1.0 - smoothstep(0.35, 0.7, length(fwidth(q))));
      }`;

    // --- 1. Glossy white ceramic plates, lit iridescent edges, satin speckled cavity ---
    const ceramicMat = new THREE.MeshPhysicalMaterial({
      envMap: envTex,
      color: 0xf8f8f9,
      roughness: 0.1,
      metalness: 0,
      clearcoat: 0.95,
      clearcoatRoughness: 0.05,
      ior: 1.54,
      envMapIntensity: 0.55,
    });
    ceramicMat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uTime: u.uTime, uSeamColor: u.uSeamColor, uSeamIntensity: u.uSeamIntensity, uOpen: u.uOpen, uGod: u.uGod, uGodGlow: u.uGodGlow });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
          attribute float aEdgeGlow;
          attribute float aInner;
          attribute float aOcc;
          attribute vec3 aLift;
          attribute vec3 aGod;
          uniform float uOpen;
          uniform float uGod;
          varying float vEdgeGlow;
          varying float vInner;
          varying float vOcc;
          varying vec3 vLocal;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed += aLift * uOpen + aGod * uGod;
          vEdgeGlow = aEdgeGlow;
          vInner = aInner;
          vOcc = aOcc;
          vLocal = position;`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uTime;
          uniform vec3 uSeamColor;
          uniform float uSeamIntensity;
          uniform float uOpen;
          uniform float uGodGlow;
          varying float vEdgeGlow;
          varying float vInner;
          varying float vOcc;
          varying vec3 vLocal;
          ${GLSL_COMMON}`)
        .replace('#include <opaque_fragment>', `
          // Gap walls and the cavity get no studio light: only the edge LEDs reach in. Keeps gap centres dark.
          outgoingLight = totalEmissiveRadiance + (outgoingLight - totalEmissiveRadiance) * (1.0 - 0.93 * clamp(vOcc, 0.0, 1.0));
          #include <opaque_fragment>`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          // Inner cavity: satin, with carbon micro-speckles gathered in the lower bowl near the rim.
          roughnessFactor = mix(roughnessFactor, 0.42, vInner);
          if (vInner > 0.5 && vLocal.y < 0.0) {
            float h;
            float dots = sparseDots(vLocal, 95.0, 0.9, 0.2, h);
            diffuseColor.rgb *= 1.0 - 0.75 * dots * smoothstep(-0.75, -0.2, vLocal.y);
          }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          // 80% backlit LED white + 20% slow flowing iridescent hue, only on plate edges and in the wall groove.
          // (0.4 in linear light reads as roughly a 20% tint once tone-mapped.)
          float goldK = clamp((uSeamColor.r - uSeamColor.b) * 2.0, 0.0, 1.0); // 1 = God Mode gold
          vec3 edgeColor = mix(uSeamColor, ceroHue(normalize(vLocal), uTime), 0.4 * (1.0 - 0.65 * goldK)); // God Mode: less of the cool hue, so the gold stays gold
          totalEmissiveRadiance += edgeColor * pow(clamp(vEdgeGlow, 0.0, 1.0), 1.3) * 1.2 * uSeamIntensity * (1.0 - 0.28 * goldK); // gold runs a little dimmer: over-bright gold bleaches to cream
          // Under-shell neon: cool icy white (plain seam colour once it turns gold in God Mode).
          // Cool icy white; it turns electric blue as the plates open, lit by the neon tube in each crack.
          vec3 coolTint = mix(vec3(0.42, 0.8, 1.0), vec3(0.05, 0.34, 1.0), min(1.0, uOpen));
          vec3 neon = uSeamColor * mix(coolTint, vec3(1.0), clamp((uSeamColor.r - uSeamColor.b) * 2.0, 0.0, 1.0));
          // It floods the gap walls from below, and its halo spills over the plate edges onto the faces.
          neon *= (1.0 + 0.25 * uOpen) * (1.0 - 0.28 * goldK); // open plates let more of the light out
          totalEmissiveRadiance += neon * smoothstep(0.45, 1.0, vOcc) * 1.9;
          float halo = min(vEdgeGlow, 0.1) * 10.0;
          totalEmissiveRadiance += neon * halo * halo * 0.65 * (1.0 - vInner);
          // God Mode: a slatted air-intake vent set into each lower cheek plate, backlit gold from inside.
          if (uGodGlow > 0.001 && vLocal.y < 0.0 && vInner < 0.5) {
            vec3 vd = normalize(vLocal);
            vd.x = abs(vd.x); // same vent on both cheeks
            vec3 rel = vd - ${VENT_C};
            float vu = dot(rel, ${VENT_U});
            float vv = dot(rel, ${VENT_V});
            vec2 bq = abs(vec2(vu, vv)) - vec2(0.2, 0.07);
            float box = length(max(bq, 0.0)) + min(max(bq.x, bq.y), 0.0) - 0.012;
            float baa = fwidth(box) + 1e-5;
            float inside = (1.0 - smoothstep(-baa, baa, box)) * uGodGlow * (1.0 - smoothstep(0.1, 0.4, vOcc));
            float ph = (vu + 0.2) / 0.4 * 11.0; // 11 slats
            float faa = fwidth(ph) + 1e-5;
            float slit = 1.0 - smoothstep(0.2 - faa, 0.2 + faa, abs(fract(ph) - 0.5));
            slit = mix(slit, 0.4, smoothstep(0.35, 0.7, faa)); // too fine to resolve: even glow, no shimmer
            float frame = smoothstep(-0.03, 0.0, box); // recessed: darker toward the vent's rim
            diffuseColor.rgb *= 1.0 - inside * min(1.0, 0.3 + 0.6 * slit + 0.3 * frame);
            totalEmissiveRadiance += uSeamColor * inside * slit * 2.4 * (0.85 + 0.15 * sin(uTime * 3.0 + vu * 20.0));
          }`);
    };

    const upperGeo = buildShell(true);
    const lowerGeo = buildShell(false);
    const upper = new THREE.Mesh(upperGeo, ceramicMat);
    const lower = new THREE.Mesh(lowerGeo, ceramicMat);
    root.add(upper, lower);
    // The visor gap adds height, so the shells are 7% shorter than a true sphere: together they read near-circular.
    upper.scale.y = lower.scale.y = 0.93;

    // Soft white light under the plates (gold in God Mode: it follows the seam colour).
    const glowMat = new THREE.MeshBasicMaterial({ transparent: true }); // fully solid until the plates open
    const siteUniform = { value: upperTileSites() };
    glowMat.onBeforeCompile = (s) => {
      s.uniforms.uSites = siteUniform;
      s.uniforms.uOpen = u.uOpen;
      s.uniforms.uSeamColor = u.uSeamColor;
      s.uniforms.uGodGlow = u.uGodGlow;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGlowDir;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlowDir = position;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSites[12];\nuniform vec3 uSeamColor;\nuniform float uOpen;\nuniform float uGodGlow;\nvarying vec3 vGlowDir;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            // Hair-thin cool blue line down the centre of every crack (the border between the two nearest plates).
            vec3 gd = normalize(vGlowDir);
            gd.y = abs(gd.y); // lower shell = mirror
            float d1 = -2.0; float d2 = -2.0;
            vec3 s1 = vec3(0.0); vec3 s2 = vec3(0.0);
            int i1 = -1; int i2 = -1;
            for (int i = 0; i < 12; i++) {
              float d = dot(gd, uSites[i]);
              if (d > d1) { d2 = d1; s2 = s1; i2 = i1; d1 = d; s1 = uSites[i]; i1 = i; }
              else if (d > d2) { d2 = d; s2 = uSites[i]; i2 = i; }
            }
            float crack = (d1 - d2) / max(1e-4, length(s1 - s2));
            float caa = fwidth(crack) + 1e-5;
            float open = min(1.0, uOpen);
            float warm = clamp((uSeamColor.r - uSeamColor.b) * 2.0, 0.0, 1.0); // gold God Mode: no blue
            // Seated plates: just a thin hint of blue. Open plates (listening): a neon tube, white-hot in
            // the middle, soft-edged, with an electric-blue halo that fills the crack floor.
            float lw = 0.0045 * (1.0 + 1.3 * open);
            float soft = mix(caa, lw * 0.7, open);
            float line = 1.0 - smoothstep(lw - soft, lw + soft, crack);
            float halo = open * 1.35 * exp(-crack / 0.055);
            vec3 c = mix(diffuseColor.rgb, vec3(0.02, 0.3, 1.5), min(1.0, halo) * (1.0 - warm));
            vec3 tube = mix(vec3(0.06, 0.5, 1.5), vec3(0.55, 1.5, 3.4), open);
            diffuseColor.rgb = mix(c, tube, line * mix(0.85, 1.0, open) * (1.0 - warm));
            // God Mode: the brow plate is gone, so there is no light layer under it either. The dark core
            // shows through the open notch above the forehead plate.
            if (uGodGlow > 0.0 && vGlowDir.y > 0.0) {
              float hole = i1 == 0 ? 1.0 : (i2 == 0 ? 1.0 - smoothstep(0.024, 0.03 + caa * 2.0, crack) : 0.0);
              // ...and none in the gap between the two parted crown plates: their lit inner edges shine on the core's top.
              diffuseColor.a *= 1.0 - uGodGlow * hole;
              // Where hovering plates uncover the layer, it is brightest along the seams and falls off to dark.
              float lit = 0.08 + 0.92 * exp(-crack / 0.05);
              // The gap between the two parted crown plates stays dark, like the core's top: only the plates' own lit edges glow there.
              if ((i1 == 6 && i2 == 7) || (i1 == 7 && i2 == 6)) lit *= 0.03 + 0.97 * smoothstep(0.08, 0.13, crack);
              diffuseColor.rgb *= mix(1.0, lit, uGodGlow);
            }
          }`);
    };
    const upperGlowGeo = buildUnderGlow(true);
    const lowerGlowGeo = buildUnderGlow(false);
    upper.add(new THREE.Mesh(upperGlowGeo, glowMat));
    lower.add(new THREE.Mesh(lowerGlowGeo, glowMat));

    // --- 2. Matte carbon core: topographic micro-ridges, micro-crystals, capsule LED eyes ---
    const coreMat = new THREE.MeshPhysicalMaterial({
      envMap: envTex,
      color: 0x08090c,
      roughness: 0.82,
      metalness: 0,
      specularIntensity: 0.1, // matte carbon black: ridges read, no glare
      clearcoat: 0.0,
      envMapIntensity: 0.5,
    });
    coreMat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, {
        uTime: u.uTime, uBlink: u.uBlink, uFocusMorph: u.uFocusMorph,
        uVoiceBoost: u.uVoiceBoost, uEyeColor: u.uEyeColor, uGaze: u.uGaze, uGod: u.uGodGlow, uSwirl: u.uSwirl,
      });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCorePos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCorePos = normalize(position);');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uTime; uniform float uBlink; uniform float uFocusMorph;
          uniform float uVoiceBoost; uniform vec3 uEyeColor; uniform vec2 uGaze;
          uniform float uGod; uniform float uSwirl;
          varying vec3 vCorePos;
          ${GLSL_COMMON}
          float eyeSDF(vec2 p, float side, float halfH, float focus, float god) {
            float r = 0.105 + 0.035 * god;
            vec2 q = vec2(abs(p.x), abs(p.y) - max(0.004, halfH - r));
            float cap = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
            // Thinking: eyes stay fully open on top (a lowered top lid reads as sad or angry). Only one eye
            // squints, from below, with a shallow lower lid: the "trying to remember" look.
            float lowerLid = (-halfH * 0.42 - p.x * p.x * 1.2) - p.y;
            float d = side < 0.0 ? mix(cap, max(cap, lowerLid), focus) : cap;
            // God Mode: fierce shields. A hard straight brow cuts each eye, low at the inner corner.
            float brow = (p.y - (halfH * 0.58 + side * p.x * 0.8)) * 0.78;
            return mix(d, max(d, brow), god);
          }
          // One sand grain per cell, jittered off the lattice and sized at random so no grid shows.
          float sandGrain(vec3 p, float freq, out float h) {
            vec3 q = p * freq;
            vec3 c = floor(q);
            h = hash3(c);
            vec3 j = vec3(hash3(c + 11.1), hash3(c + 23.7), hash3(c + 37.3)) - 0.5;
            float rad = 0.16 + 0.12 * h;
            float d = length(fract(q) - 0.5 - j * 0.4);
            float aa = fwidth(d) + 1e-4;
            return (1.0 - smoothstep(rad - aa, rad + aa, d)) * (1.0 - smoothstep(0.35, 0.7, length(fwidth(q))));
          }
          // Swirling contour field: its level lines are the carved ridges.
          float ridgePhase(vec3 p0) {
            vec3 p = p0 * 2.6 + vec3(1.3, 0.4, 2.1);
            float n = sin(p.x * 2.1 + sin(p.y * 1.7 + p.z * 1.3 + uTime * 0.03 + uSwirl * 0.22) * 1.6)
                    + sin(p.y * 2.6 + sin(p.z * 2.2 + p.x * 1.1) * 1.5)
                    + sin(p.z * 1.9 + sin(p.x * 2.4 + p.y * 0.8) * 1.3);
            n += 0.35 * sin(p.x * 5.3 + p.z * 4.1 + sin(p.y * 6.2) * 1.2);
            return n * mix(9.0, 13.0, uGod); // few, broad contours: the sand grain carries the look, not the swirls (God Mode: more of them)
          }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          float rPhase = ridgePhase(vCorePos);
          // Fade the ridges out before they get finer than a pixel: no moire, no shimmer.
          float rFade = 1.0 - smoothstep(1.2, 2.6, fwidth(rPhase));
          float ridge = (sin(rPhase) * 0.5 + 0.5) * rFade + 0.5 * (1.0 - rFade);
          // Black sand: two sizes of grain, each with its own shade, over faint dune-like contours.
          float g1; float sandA = sandGrain(vCorePos, 60.0, g1);
          float g2; float sandB = sandGrain(vCorePos + 7.3, 105.0, g2);
          float g3; float sandC = sandGrain(vCorePos + 3.1, 170.0, g3);
          float sand = mix(1.0, 0.3 + 2.4 * g1, sandA) * mix(1.0, 0.4 + 2.0 * g2, sandB) * mix(1.0, 0.5 + 1.6 * g3, sandC);
          // God Mode: the swirls come alive (deeper, glossier streaks). Normal CERO keeps the quiet black sand.
          diffuseColor.rgb = vec3(0.011, 0.0115, 0.013) * mix(mix(0.82, 0.45, uGod), mix(1.22, 2.5, uGod), ridge) * sand;
          roughnessFactor = mix(0.93, 0.78, uGod);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          {
            // Carve the ridges into the surface (screen-space bump).
            float hgt = sin(ridgePhase(vCorePos)) * (1.0 - smoothstep(1.2, 2.6, fwidth(ridgePhase(vCorePos))));
            vec3 sx = dFdx(-vViewPosition);
            vec3 sy = dFdy(-vViewPosition);
            vec3 r1 = cross(sy, normal);
            vec3 r2 = cross(normal, sx);
            float det = dot(sx, r1);
            vec3 grad = sign(det) * (dFdx(hgt) * r1 + dFdy(hgt) * r2);
            normal = normalize(abs(det) * normal - grad * (0.004 + 0.012 * uGod));
          }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            // Micro-crystals: sparse specks that twinkle.
            float h;
            float speck = sparseDots(vCorePos, 70.0, 0.982, 0.16, h);
            float tw = pow(0.5 + 0.5 * sin(uTime * (1.5 + h * 3.0) + h * 40.0), 6.0);
            totalEmissiveRadiance += mix(vec3(0.85, 0.9, 1.0), vec3(1.0, 0.74, 0.26), uGod) * speck * (0.25 + 1.4 * tw);
            // Faint edge-light hue kissing the core where it meets the visor rim.
            float rimBand = smoothstep(0.16, 0.3, abs(vCorePos.y)) * (1.0 - smoothstep(0.3, 0.5, abs(vCorePos.y)));
            totalEmissiveRadiance += ceroHue(vCorePos, uTime) * rimBand * 0.012;
            // God Mode: gold light from under the armor bounces onto the core near the gaps, with gold dust glints.
            float gh;
            float glint = sparseDots(vCorePos + 5.7, 46.0, 0.9, 0.17, gh);
            float nearGap = smoothstep(0.12, 0.3, abs(vCorePos.y)) * (1.0 - smoothstep(0.3, 0.62, abs(vCorePos.y)));
            totalEmissiveRadiance += vec3(1.0, 0.74, 0.26) * uGod * nearGap * (0.03 + glint * (0.2 + 0.9 * pow(0.5 + 0.5 * sin(uTime * (1.0 + gh * 2.0) + gh * 30.0), 4.0)));
          }
          if (vCorePos.z > 0.2) {
            vec2 g = vCorePos.xy - uGaze;
            float halfH = (0.235 + uVoiceBoost * 0.045) * uBlink * mix(1.0, 0.9, uGod);
            float dL = eyeSDF(g - vec2(-0.33, 0.01), -1.0, halfH, uFocusMorph, uGod);
            float dR = eyeSDF(g - vec2( 0.33, 0.01),  1.0, halfH, uFocusMorph, uGod);
            float dE = min(dL, dR);
            float eaa = fwidth(dE);
            float core = 1.0 - smoothstep(-eaa, eaa, dE);
            float halo = exp(-max(dE, 0.0) * 34.0) * 0.5; // tight cool-white / faint cyan halo
            vec3 haloColor = mix(uEyeColor, uEyeColor * vec3(0.72, 0.94, 1.0), 0.8);
            haloColor = mix(haloColor, vec3(1.0, 0.72, 0.2) * 1.15, uGod); // God Mode: white eyes, gold halo
            totalEmissiveRadiance += uEyeColor * core * (2.2 + uVoiceBoost) + haloColor * halo * (1.0 - core);
            diffuseColor.rgb *= 1.0 - core; // eyes are pure light: no ridge shading shows through
          }`);
    };
    const coreGroup = new THREE.Group();
    const coreGeo = new THREE.SphereGeometry(1.035, 128, 96);
    coreGroup.add(new THREE.Mesh(coreGeo, coreMat));
    root.add(coreGroup);

    // --- 3. Stray carbon: fine grains hanging in the air around the core, as if magnetized to it ---
    const DUST = 340;
    const dustGeo = new THREE.IcosahedronGeometry(1, 0);
    const dustMat = new THREE.MeshStandardMaterial({ color: 0x2c2d33, roughness: 1, metalness: 0, envMap: envTex, envMapIntensity: 0.05 }); // graphite: a shade lighter than the core so strays read against it
    const dust = new THREE.InstancedMesh(dustGeo, dustMat, DUST);
    const dustData = Array.from({ length: DUST }, () => ({
      r: 1.05 + Math.random() ** 2.2 * 0.15, // most hug the core, a few stray further out
      tilt: (Math.random() - 0.5) * 0.9,
      node: Math.random() * Math.PI * 2,
      phase: Math.random() * Math.PI * 2,
      speed: (0.02 + Math.random() * 0.07) * (Math.random() < 0.7 ? 1 : -1), // hangs, barely drifting
      wobble: Math.random() * Math.PI * 2,
      size: 0.0035 + Math.random() ** 3 * 0.007, // fine mist
      spin: Math.random() * 3,
    }));
    const dummy = new THREE.Object3D();
    const invCore = new THREE.Quaternion();
    const local = new THREE.Vector3();
    root.add(dust);

    // --- 4. Bead-blasted matte-black cold titanium rings + 6 inline beads ---
    const ringMat = new THREE.MeshPhysicalMaterial({
      envMap: envTex,
      color: 0x181a1f,
      metalness: 0.88,
      roughness: 0.4,
      clearcoat: 0.0,
      envMapIntensity: 3.2,
    });
    ringMat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTiPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTiPos = position;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vTiPos;\n${GLSL_COMMON}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          // Isotropic micro-blast grain, faded to its average when finer than a pixel.
          vec3 tq = vTiPos * 260.0;
          float tFade = 1.0 - smoothstep(0.5, 1.0, length(fwidth(tq)));
          float grain = mix(0.5, hash3(floor(tq)), tFade);
          roughnessFactor = clamp(roughnessFactor + (grain - 0.5) * 0.1, 0.3, 0.52);
          diffuseColor.rgb *= mix(0.92, 1.08, grain);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          // Cool steel-blue grazing sheen.
          float fres = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0);
          totalEmissiveRadiance += vec3(0.32, 0.42, 0.56) * fres * 0.3;`);
    };
    const ringPivot = new THREE.Group();
    ringPivot.rotation.set(0.32, 0, -0.18);
    root.add(ringPivot);
    const innerRing = new THREE.Group();
    const outerRing = new THREE.Group();
    outerRing.rotation.order = 'XZY'; // x = tumble shared with the inner ring, z = its own half-turn swing, y = spin
    outerRing.rotation.set(0.09, 0, 0.06);
    // Identity in normal mode. In God Mode they tip the two rings into a crossed X in front of the face.
    const innerTilt = new THREE.Group();
    const outerTilt = new THREE.Group();
    innerTilt.add(innerRing);
    outerTilt.add(outerRing);
    ringPivot.add(innerTilt, outerTilt);

    const innerGeo = new THREE.TorusGeometry(1.72, 0.046, 32, 256);
    const outerGeo = new THREE.TorusGeometry(1.9, 0.046, 32, 256);
    const beadGeo = new THREE.SphereGeometry(0.105, 40, 28);
    const addRing = (g: THREE.Group, geo: THREE.TorusGeometry, r: number, beads: number[]) => {
      const m = new THREE.Mesh(geo, ringMat);
      m.rotation.x = Math.PI / 2;
      g.add(m);
      beads.forEach((a) => {
        const b = new THREE.Mesh(beadGeo, ringMat);
        b.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
        g.add(b);
      });
    };
    addRing(innerRing, innerGeo, 1.72, [2.55, 5.75]);
    addRing(outerRing, outerGeo, 1.9, [0.25, 1.15, 2.85, 5.95]);

    // --- 5. God Mode parts: forehead plate, six wing pods, dust wisps. Hidden (not drawn) in normal mode. ---
    const makeArmorMat = (glowGLSL: string) => {
      const m = new THREE.MeshPhysicalMaterial({
        envMap: envTex, color: 0xf8f8f9, roughness: 0.11, metalness: 0, clearcoat: 0.94, clearcoatRoughness: 0.05, ior: 1.54, envMapIntensity: 0.55,
      });
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, { uSeamColor: u.uSeamColor, uSeamIntensity: u.uSeamIntensity, uGodGlow: u.uGodGlow });
        s.vertexShader = s.vertexShader
          .replace('#include <common>', `#include <common>
            attribute vec2 aFlat; attribute float aTop; attribute float aRim;
            varying vec2 vFlat; varying float vTop; varying float vRim;`)
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlat = aFlat; vTop = aTop; vRim = aRim;');
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', `#include <common>
            uniform vec3 uSeamColor; uniform float uSeamIntensity; uniform float uGodGlow;
            varying vec2 vFlat; varying float vTop; varying float vRim;
            ${glowGLSL}`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            // Light from under the glaze: the surface itself stays smooth and unbroken.
            vec3 lit = armorGlow(vFlat, uSeamColor) * vTop * uGodGlow;
            diffuseColor.rgb *= 1.0 - 0.9 * min(1.0, lit.r * 1.1); // the glaze is dimmer where the light comes through, so it reads gold, not white
            totalEmissiveRadiance += (lit + uSeamColor * vRim * 1.3 * uGodGlow) * min(uSeamIntensity, 2.0);`);
      };
      m.customProgramCacheKey = () => glowGLSL; // two light patterns = two shader programs
      return m;
    };
    const crestGeo = buildForehead();
    const crestMat = makeArmorMat(LOGO_GLSL);
    const crest = new THREE.Mesh(crestGeo, crestMat);
    crest.position.set(0, 0.636, 1.247); // on the brow, tipped back with the curve of the head
    crest.rotation.x = -27 * DEG;
    crest.visible = false;
    upper.add(crest);

    const podGeo = buildPod();
    const podMat = makeArmorMat(POD_GLSL);
    const podGroup = new THREE.Group();
    podGroup.visible = false;
    root.add(podGroup);
    const pods = [-1, 1].flatMap((side) => [1, 0, -1].map((k) => {
      const holder = new THREE.Group();
      const mesh = new THREE.Mesh(podGeo, podMat);
      holder.add(mesh);
      podGroup.add(holder);
      return { holder, mesh, side, k, x: 1.5 + (k === 0 ? 0.12 : 0), y: 0.62 * k };
    }));

    // Dust wisps: black carbon with gold micro-sparkles drifting out of the two vents and the side gaps.
    const WISPS = 420;
    const wSrc = new Float32Array(WISPS * 3);
    const wDir = new Float32Array(WISPS * 3);
    const wSeed = new Float32Array(WISPS * 4);
    for (let i = 0; i < WISPS; i++) {
      const side = i % 2 ? 1 : -1;
      const fromVent = Math.random() < 0.55;
      const r = Math.random();
      const kind = r < 0.62 ? 0 : (r < 0.9 || fromVent ? 1 : 2); // 0 carbon, 1 gold sparkle, 2 cool sparkle (side gaps only)
      let sx: number, sy: number, sz: number, dx: number, dy: number, dz: number;
      if (fromVent) {
        const along = (Math.random() - 0.5) * 0.3;
        sx = side * (VENT_POS.x + VENT_AXIS.x * along) * 1.33;
        sy = (VENT_POS.y + VENT_AXIS.y * along) * 1.33 * 0.93 - 0.14;
        sz = (VENT_POS.z + VENT_AXIS.z * along) * 1.33;
        dx = side * (VENT_POS.x * 0.35 + 0.2 + Math.random() * 0.25);
        dy = VENT_POS.y * 0.25 + (Math.random() - 0.35) * 0.3;
        dz = VENT_POS.z * 0.35 + (Math.random() - 0.5) * 0.2;
      } else {
        const az = side * (55 + Math.random() * 60) * DEG;
        sx = Math.sin(az) * 1.12; sy = (Math.random() - 0.5) * 0.1; sz = Math.cos(az) * 1.12;
        const reach = 0.3 + Math.random() * 0.35;
        dx = Math.sin(az) * reach; dy = 0.05 + Math.random() * 0.25; dz = Math.cos(az) * reach;
      }
      wSrc.set([sx, sy, sz], i * 3);
      wDir.set([dx, dy, dz], i * 3);
      wSeed.set([Math.random(), 0.16 + Math.random() * 0.2, kind === 0 ? 0.012 + Math.random() * 0.022 : 0.009 + Math.random() * 0.012, kind], i * 4);
    }
    const wispGeo = new THREE.BufferGeometry();
    wispGeo.setAttribute('position', new THREE.BufferAttribute(wSrc, 3));
    wispGeo.setAttribute('aDir', new THREE.BufferAttribute(wDir, 3));
    wispGeo.setAttribute('aSeed', new THREE.BufferAttribute(wSeed, 4));
    const wispMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: u.uTime, uGodGlow: u.uGodGlow, uSeamColor: u.uSeamColor, uPx: { value: 1 } },
      vertexShader: `
        attribute vec3 aDir; attribute vec4 aSeed;
        uniform float uTime; uniform float uPx;
        varying float vLife; varying float vKind; varying float vTw;
        void main() {
          float life = fract(uTime * aSeed.y + aSeed.x);
          vec3 p = position + aDir * life;
          p += vec3(sin(uTime * 1.3 + aSeed.x * 40.0), cos(uTime * 1.1 + aSeed.x * 27.0), sin(uTime * 0.9 + aSeed.x * 61.0)) * 0.06 * life;
          p.y += 0.1 * life * life; // the wisp curls upward as it thins out
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSeed.z * uPx / -mv.z * (0.55 + 0.9 * life);
          vLife = life; vKind = aSeed.w;
          vTw = 0.5 + 0.5 * sin(uTime * (5.0 + aSeed.x * 9.0) + aSeed.x * 50.0);
        }`,
      fragmentShader: `
        uniform float uGodGlow; uniform vec3 uSeamColor;
        varying float vLife; varying float vKind; varying float vTw;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float soft = 1.0 - smoothstep(0.12, 0.5, d);
          float fade = smoothstep(0.0, 0.08, vLife) * (1.0 - smoothstep(0.45, 1.0, vLife)); // soft alpha decay
          vec3 col; float a;
          if (vKind < 0.5) {
            // Carbon dust: catches the vent's gold light up close, falls to matte black further out.
            col = mix(uSeamColor * 0.9, vec3(0.012, 0.012, 0.014), smoothstep(0.02, 0.3, vLife));
            a = 0.7;
          } else if (vKind < 1.5) {
            col = uSeamColor * mix(3.0, 0.6, vLife) * (0.4 + 1.2 * vTw);
            a = 1.0;
          } else {
            col = vec3(0.2, 0.7, 2.6) * (0.4 + 1.2 * vTw);
            a = 0.9;
          }
          gl_FragColor = vec4(col, a * soft * fade * uGodGlow);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const wisps = new THREE.Points(wispGeo, wispMat);
    wisps.frustumCulled = false; // the shader moves the points
    wisps.visible = false;
    root.add(wisps);

    const onPointerMove = (e: PointerEvent) => {
      pointerRef.current.x = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      pointerRef.current.y = -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
    };
    window.addEventListener('pointermove', onPointerMove);

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const gold = new THREE.Color(0xffb830); // Prime Gold #FFC845, nudged a little deeper so it survives tone mapping
    const white = new THREE.Color(0xffffff);
    let last = performance.now();
    let t = 0;
    let gap = 0.1;
    let focus = 0;
    let gx = 0;
    let gy = 0;
    let readX = 0; // working: where the eyes are on the "page"
    let readY = 0;
    let ponder = 0; // working: 0 = reading, 1 = looking up and aside to think
    let gyro = 0;   // working: 0 = rings flat, 1 = gyroscope motion
    let tumble = 0; // inner ring's end-over-end angle
    let god = 0;      // God Mode morph: 0 = normal CERO, 1 = God Mode
    let godVel = 0;
    let isBig = false; // the canvas is enlarged for God Mode
    const basePR = renderer.getPixelRatio();
    const ringBase = ringMat.color.clone();
    const ringGod = new THREE.Color(0x16161a);
    let nextBlink = 2.5;
    let raf = 0;
    let visible = true;
    const onVis = () => { visible = document.visibilityState === 'visible'; };
    document.addEventListener('visibilitychange', onVis);

    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (!visible) return; // 0 GPU while the window is hidden
      const now = performance.now();
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      t += dt;
      u.uTime.value = t;

      let st = stateRef.current;
      // CERO's own voice: your level getter, else the metered stream, else a synthetic pulse.
      const liveVoice = getVoiceLevelRef.current
        ? THREE.MathUtils.clamp(getVoiceLevelRef.current() || 0, 0, 1)
        : hasVoiceAudioRef.current ? voiceOutRef.current : -1;
      if (st === 'idle' && liveVoice > 0.05) st = 'speaking'; // audio is playing even if nobody set the state
      const isGod = godModeRef.current;
      const hover = pointerRef.current.hovering;
      const voice = st === 'listening'
        ? Math.max(voiceLevelRef.current, (Math.sin(t * 9) * 0.5 + 0.5) * 0.3)
        : 0;
      u.uVoiceBoost.value = voice;

      // God Mode morph: a ~900 ms spring with a touch of overshoot. It never moves while godMode stays off.
      godVel += (49 * ((isGod ? 1 : 0) - god) - 9.8 * godVel) * dt;
      god += godVel * dt;
      if (!isGod && Math.abs(god) < 0.002 && Math.abs(godVel) < 0.02) { god = 0; godVel = 0; }
      const godC = THREE.MathUtils.clamp(god, 0, 1);
      // God Mode needs room for a 1.45x body plus the wing pods, so it draws on a larger canvas centred on the
      // same spot. The size switch itself is invisible: the body is scaled down by the same factor at that instant.
      const big = isGod || god !== 0;
      if (big !== isBig) {
        isBig = big;
        const px = Math.round(sizePx * (big ? GOD_CANVAS : 1));
        renderer.setPixelRatio(big ? Math.min(basePR, 1800 / px) : basePR); // cap the God Mode buffer: light on a laptop GPU
        renderer.setSize(px, px, false);
        canvas.style.width = canvas.style.height = `${px}px`;
        wispMat.uniforms.uPx.value = canvas.height / (2 * Math.tan(15 * DEG));
      }
      root.scale.setScalar((isBig ? 1 / GOD_CANVAS : 1) * (1 + (GOD_SCALE - 1) * god));
      u.uGod.value = god;
      u.uGodGlow.value = godC;
      u.uSwirl.value += dt * godC;

      const accent = isGod ? gold : white;
      u.uSeamColor.value.lerp(accent, 0.1);
      u.uEyeColor.value.lerp(white, 0.1); // eyes stay white in every mode; God Mode adds a gold halo in the shader

      let tGap = hover ? 0.13 : 0.1;
      let tFocus = 0;
      let tGlow = hover ? 1.3 : 1.0;
      let spinIn = 0.25;
      let spinOut = -0.18;
      let speakP = 0;
      if (st === 'listening') {
        tGap = 0.17 + voice * 0.06; tFocus = 0; tGlow = 1.4 + voice; spinIn = 0.7 + voice * 1.4; spinOut = 0.5 + voice;
      } else if (st === 'working') {
        tGap = 0.1; tFocus = 1; tGlow = 1.15 + Math.sin(t * 2.4) * 0.25; spinIn = 1.6; spinOut = -1.3; // calm and open: room for the eyes to look up
      } else if (st === 'speaking') {
        const p = liveVoice >= 0 ? liveVoice : (Math.sin(t * 13) * 0.5 + 0.5) * 0.55;
        tGap = 0.11 + p * 0.07; tGlow = 1.2 + p * 1.1; u.uVoiceBoost.value = p * 0.6; speakP = p;
      } else if (st === 'complete') {
        tGap = 0.14; tGlow = 2.0;
      }
      if (reduceMotion) { spinIn *= 0.2; spinOut *= 0.2; }
      tGap += 0.045 * godC;      // God Mode: the visor stands wider open
      tGlow *= 1 + 0.38 * godC;  // and the under-armor glow runs brighter (kept under 1.5x: brighter than this bleaches the gold to cream)

      gap = THREE.MathUtils.lerp(gap, tGap, 1 - Math.exp(-10 * dt));
      focus = THREE.MathUtils.lerp(focus, tFocus, 1 - Math.exp(-9 * dt));
      u.uFocusMorph.value = focus;
      u.uSeamIntensity.value = THREE.MathUtils.lerp(u.uSeamIntensity.value, tGlow, 0.15);
      // Plates float out only while listening, and breathe a little with the voice.
      u.uOpen.value = THREE.MathUtils.lerp(u.uOpen.value, st === 'listening' ? 0.85 + voice * 0.5 : 0, 1 - Math.exp(-6 * dt));
      glowMat.opacity = 1 - 0.22 * Math.min(1, u.uOpen.value); // open: the carbon core shows faintly through the glow
      // Neon tube under the plates: white-hot with a cool cast, far brighter than the lit ceramic.
      const sc = u.uSeamColor.value;
      const warm = THREE.MathUtils.clamp((sc.r - sc.b) * 2, 0, 1); // 1 = gold God Mode: no cool cast
      glowMat.color.setRGB(sc.r * THREE.MathUtils.lerp(0.72, 1, warm), sc.g * THREE.MathUtils.lerp(0.92, 1, warm), sc.b).multiplyScalar(THREE.MathUtils.lerp(3.4, 1.05, godC)); // God Mode: dimmer, so it stays gold instead of bleaching to cream
      upper.position.y = gap;
      lower.position.y = -gap;

      if (t > nextBlink) {
        const ph = (t - nextBlink) / 0.16;
        if (ph <= 1) u.uBlink.value = Math.max(0.06, Math.abs(Math.cos(ph * Math.PI)));
        else { u.uBlink.value = 1; nextBlink = t + 3 + Math.random() * 3; }
      }

      gx = THREE.MathUtils.lerp(gx, pointerRef.current.x, 1 - Math.exp(-6 * dt));
      gy = THREE.MathUtils.lerp(gy, pointerRef.current.y, 1 - Math.exp(-6 * dt));
      u.uGaze.value.set(-gx * 0.06, -gy * 0.04); // eyes slide toward the cursor inside the core
      // Working = trying to remember: he gazes up into the upper corner, eyes searching a little,
      // then glances back across (as if re-reading a line) and returns to the corner.
      let tx = 0, ty = 0, tPonder = 0;
      if (st === 'working') {
        const cyc = t % 7.5;
        if (cyc < 5.4) {
          tx = 0.9 + 0.12 * Math.sin(t * 0.9); ty = 1 + 0.08 * Math.sin(t * 1.3); tPonder = 1;
        } else {
          tx = -0.7 + 1.4 * THREE.MathUtils.smoothstep((cyc - 5.4) / 2.1, 0, 0.8); ty = -0.25;
        }
      }
      const snap = 1 - Math.exp(-(reduceMotion ? 2 : 9) * dt);
      readX = THREE.MathUtils.lerp(readX, tx, snap);
      readY = THREE.MathUtils.lerp(readY, ty, snap);
      ponder = THREE.MathUtils.lerp(ponder, tPonder, 1 - Math.exp(-4 * dt));
      coreGroup.rotation.y = gx * 0.22 + readX * 0.13;
      coreGroup.rotation.x = -gy * 0.15 - readY * 0.06; // small, or the brow plate hides the eyes
      root.rotation.z = ponder * 0.1; // head tips as he thinks
      u.uGaze.value.x += 0.05 * ponder; // eyes roll further into the corner than the head turns
      u.uGaze.value.y += 0.02 * ponder;

      const nod = st === 'complete' ? Math.sin(t * 18) * 0.06 : 0;
      root.position.y = (reduceMotion ? 0 : Math.sin(t * 1.6) * 0.06) + nod;
      root.rotation.y = gx * 0.7 + Math.sin(t * 0.5) * 0.05 + ponder * 0.24; // the whole head lifts toward the corner
      root.rotation.x = -gy * 0.25 + nod * 1.5 - ponder * 0.22;

      innerRing.rotation.y += spinIn * dt;
      outerRing.rotation.y += spinOut * dt;
      // Working = gyroscope: the inner ring tumbles end over end through full 360s; the outer ring is
      // hinged on the inner ring (it tumbles with it) and swings a half turn (180) back and forth on that hinge.
      const gyroOn = st === 'working' && !reduceMotion && !isGod; // God Mode keeps its rings crossed (a tumble would hit the wing pods)
      gyro = THREE.MathUtils.lerp(gyro, gyroOn ? 1 : 0, 1 - Math.exp(-3 * dt));
      if (gyroOn) tumble += 1.7 * gyro * dt;
      else tumble = THREE.MathUtils.lerp(tumble, Math.round(tumble / (Math.PI * 2)) * Math.PI * 2, 1 - Math.exp(-4 * dt)); // settle flat
      innerRing.rotation.x = tumble;
      outerRing.rotation.x = 0.09 + tumble;
      outerRing.rotation.z = 0.06 + gyro * (Math.PI / 2) * Math.sin(t * 2.3);
      invCore.copy(coreGroup.quaternion).invert();
      dustData.forEach((p, i) => {
        const ang = p.phase + t * p.speed * (st === 'working' ? 3 : 1);
        // Magnetic pull: each grain is tugged back toward the core and floats out again; strays swing widest.
        const r = p.r + Math.sin(t * 0.9 + p.wobble) * (0.008 + (p.r - 1.05) * 0.22);
        const x = Math.cos(ang) * r;
        const z = Math.sin(ang) * r;
        const y = z * Math.sin(p.tilt);
        dummy.position.set(x * Math.cos(p.node) - z * Math.cos(p.tilt) * Math.sin(p.node), y, x * Math.sin(p.node) + z * Math.cos(p.tilt) * Math.cos(p.node));
        dummy.rotation.set(t * p.spin, t * p.spin * 0.7, 0);
        // Keep-out zone: grains fade away as they approach the eyes, never pass in front.
        local.copy(dummy.position).normalize().applyQuaternion(invCore);
        let keep = 1;
        if (local.z > 0) {
          const ex = (Math.abs(local.x) - 0.33) / 0.2;
          const ey = (local.y - 0.01) / 0.34;
          keep = THREE.MathUtils.smoothstep(Math.hypot(ex, ey), 1, 1.5);
        }
        dummy.scale.setScalar(p.size * keep);
        dummy.updateMatrix();
        dust.setMatrixAt(i, dummy.matrix);
      });
      dust.instanceMatrix.needsUpdate = true;
      ringPivot.rotation.z = (-0.18 + Math.sin(t * 0.8) * 0.04 + gx * 0.06) * (1 - godC) + godC * Math.sin(t * 0.6) * 0.03;
      ringPivot.rotation.x = 0.32 * (1 - godC);
      innerTilt.rotation.set(0.18 * godC, 0, 0.828 * godC);  // the two rings cross in an X low in front of the face
      outerTilt.rotation.set(0.18 * godC, 0, -0.828 * godC);
      ringMat.color.copy(ringBase).lerp(ringGod, godC);
      ringMat.roughness = 0.4 + 0.02 * godC;
      ringMat.metalness = 0.88 - 0.06 * godC;

      const godOn = godC > 0.002;
      crest.visible = podGroup.visible = wisps.visible = godOn;
      if (godOn) {
        const grow = THREE.MathUtils.smoothstep(god, 0.15, 0.9);
        crest.scale.setScalar(Math.max(0.001, grow * (1 + (god - godC) * 0.5)));
        pods.forEach((p, i) => {
          const e = THREE.MathUtils.clamp((god - i * 0.03) / (1 - i * 0.03), 0, 1.06); // deploy one after another
          const out = e <= 1 ? e * e * (3 - 2 * e) : e;
          const bob = reduceMotion ? 0 : Math.sin(t * 1.25 + i * 1.9) * 0.04; // each pod hovers on its own phase
          const spread = st === 'listening' ? 0.12 + voice * 0.3 : speakP * 0.18;
          const flap = st === 'working' && !reduceMotion ? Math.sin(t * 3.2 - Math.abs(p.k) * 0.8 + (p.side > 0 ? 0 : 0.4)) * 0.07 : 0;
          p.holder.position.set(p.side * (0.7 + (p.x - 0.7 + spread * 0.12) * out), (p.y * (1 + spread * 0.25) + bob) * out, -0.05);
          p.holder.rotation.set(0, p.side > 0 ? 0 : Math.PI, p.k * (18 * DEG * (1 + spread) + flap));
          p.holder.scale.setScalar(Math.max(0.001, out));
          p.mesh.rotation.x = 0.3 + (reduceMotion ? 0 : Math.sin(t * 0.9 + i) * 0.08); // a slow roll, so the facets catch the light
        });
      }

      renderer.render(scene, camera);
    };
    tick();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVis);
      [upperGeo, lowerGeo, upperGlowGeo, lowerGlowGeo, coreGeo, innerGeo, outerGeo, beadGeo, dustGeo, crestGeo, podGeo, wispGeo].forEach((g) => g.dispose());
      [ceramicMat, glowMat, coreMat, ringMat, dustMat, crestMat, podMat, wispMat].forEach((m) => m.dispose());
      canvas.style.width = canvas.style.height = `${sizePx}px`; // undo the God Mode canvas size
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [isMinimized, isHidden, sizePx]);

  // ======================= Interaction =======================
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    setContextMenuOpen(false);
    const cur = position ?? { x: 0, y: 0 };
    dragRef.current = { dragging: true, startX: e.clientX, startY: e.clientY, origX: cur.x, origY: cur.y, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMoveDrag = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d.dragging || mode === 'hero') return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.hypot(dx, dy) > 5) d.moved = true;
    if (d.moved) {
      setPosition({
        x: Math.max(-sizePx * 0.3, Math.min(window.innerWidth - sizePx * 0.7, d.origX + dx)),
        y: Math.max(0, Math.min(window.innerHeight - sizePx * 0.7, d.origY + dy)),
      });
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d.dragging) return;
    d.dragging = false;
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    if (!d.moved) { toggleListening(); return; }
    if (e.clientX < 32 || e.clientX > window.innerWidth - 32) {
      setDockSide(e.clientX < 32 ? 'left' : 'right');
      setIsMinimized(true);
      setIsChatOpen(false);
    }
  };

  if (isHidden) {
    return (
      <button
        type="button"
        onClick={() => setIsHidden(false)}
        className="fixed bottom-5 right-5 z-50 h-9 px-3 rounded-full bg-[#0A0A0D]/90 text-white border border-white/20 text-[11px] font-mono tracking-wider shadow-lg hover:border-white/50 transition cursor-pointer"
        title="Summon CERO (Ctrl/Cmd + J)"
      >
        ⬡ CERO
      </button>
    );
  }

  if (isMinimized) {
    const left = dockSide === 'left';
    const accent = godMode ? '#FFC845' : '#FFFFFF';
    return (
      <button
        type="button"
        onClick={() => setIsMinimized(false)}
        className={`fixed ${left ? 'left-0 rounded-r-2xl border-l-0' : 'right-0 rounded-l-2xl border-r-0'} bottom-24 z-50 h-11 px-3.5 bg-[#0A0A0D]/90 border border-white/25 flex items-center gap-2 shadow-2xl cursor-pointer transition-all`}
        title="Restore CERO"
      >
        <span
          className={`w-2 h-2 rounded-full ${activeState === 'working' || activeState === 'listening' ? 'animate-ping' : ''}`}
          style={{ backgroundColor: accent }}
        />
        <span className="font-mono font-extrabold text-sm tracking-wider" style={{ color: accent, textShadow: `0 0 10px ${accent}` }}>
          C6
        </span>
      </button>
    );
  }

  const onLeftHalf = position ? position.x < window.innerWidth * 0.45 : false;
  const wrapperStyle: React.CSSProperties =
    mode === 'companion'
      ? { position: 'fixed', left: position?.x ?? 0, top: position?.y ?? 0, width: sizePx, height: sizePx, zIndex: 50, visibility: position ? 'visible' : 'hidden' }
      : { position: 'relative', width: sizePx, height: sizePx };
  const hit = Math.round(sizePx * (godMode ? 0.82 : 0.62)); // only the mascot's body is clickable (it is bigger in God Mode); the transparent margin passes clicks through

  return (
    <div style={{ ...wrapperStyle, background: 'transparent' }} className="select-none pointer-events-none" data-cero-assistant>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: sizePx, height: sizePx, display: 'block', background: 'transparent' }}
      />

      <div
        role="button"
        aria-label="CERO assistant: click to talk, drag to move, right-click for menu"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleListening(); } }}
        onPointerEnter={() => { pointerRef.current.hovering = true; }}
        onPointerLeave={() => { pointerRef.current.hovering = false; }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMoveDrag}
        onPointerUp={onPointerUp}
        onContextMenu={(e) => { e.preventDefault(); setContextMenuOpen((v) => !v); }}
        style={{ position: 'absolute', width: hit, height: hit, left: (sizePx - hit) / 2, top: (sizePx - hit) / 2 }}
        className={`pointer-events-auto rounded-full outline-none focus-visible:ring-1 focus-visible:ring-white/60 ${mode === 'companion' ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
        title="Click to talk • Drag to move or dock at the edge • Right-click for menu"
      />

      {isChatOpen && (
        <div
          className="pointer-events-auto absolute w-80 rounded-2xl p-3.5 text-[#F8F8F9] border border-white/20 shadow-2xl"
          style={{
            bottom: sizePx * (godMode ? 1.1 : 0.86), // clear of the taller God Mode crown
            ...(onLeftHalf ? { left: sizePx * 0.1 } : { right: sizePx * 0.1 }),
            background: 'rgba(16, 16, 20, 0.78)',
            backdropFilter: 'blur(8px) saturate(135%)',
          }}
        >
          <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-[#9CA3AF] mb-2">
            <span className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: godMode ? '#FFC845' : '#FFFFFF' }} />
              {godMode ? 'CERO // GOD MODE' : `CERO // ${activeState.toUpperCase()}`}
            </span>
            <button type="button" onClick={() => setIsChatOpen(false)} className="text-white/60 hover:text-white px-1 cursor-pointer" aria-label="Close">
              ✕
            </button>
          </div>
          <p className="text-xs leading-relaxed text-[#F8F8F9]/90 mb-2.5">{lastReply}</p>
          <form onSubmit={handleSend} className="flex items-center gap-1.5">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={`Ask CERO about ${activePageContext?.pageTitle ?? 'this page'}...`}
              className="flex-1 bg-[#0A0A0D]/85 border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-white placeholder-[#5A5F66] focus:outline-none focus:border-white/45"
            />
            <button type="submit" className="px-2.5 py-1.5 rounded-xl bg-[#F8F8F9] text-[#0A0A0D] text-[11px] font-mono font-bold hover:bg-white transition cursor-pointer">
              Ask
            </button>
          </form>
        </div>
      )}

      {contextMenuOpen && (
        <div
          className={`pointer-events-auto absolute top-1/4 ${onLeftHalf ? 'left-[80%]' : 'right-[80%]'} w-48 rounded-2xl p-1.5 text-xs text-[#F8F8F9] border border-white/20 shadow-2xl`}
          style={{ background: 'rgba(14, 14, 18, 0.85)', backdropFilter: 'blur(8px) saturate(140%)' }}
          onMouseLeave={() => setContextMenuOpen(false)}
        >
          {[
            { label: activeState === 'listening' ? 'Stop listening' : 'Talk to CERO', icon: '○', run: () => toggleListening() },
            { label: isChatOpen ? 'Close chat' : 'Open chat', icon: '□', run: () => setIsChatOpen((v) => !v) },
            ...(mode === 'companion'
              ? [{ label: 'Minimize to edge', icon: '△', run: () => { setDockSide(onLeftHalf ? 'left' : 'right'); setIsMinimized(true); } }]
              : []),
            { label: 'Hide until summoned', icon: '⌘J', run: () => setIsHidden(true) },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => { item.run(); setContextMenuOpen(false); }}
              className="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 flex items-center justify-between cursor-pointer"
            >
              <span>{item.label}</span>
              <span className="font-mono text-[10px] text-white/50">{item.icon}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default Cero3DAssistant;
