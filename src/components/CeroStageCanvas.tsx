import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { ArmorStyle, CeroActivityState, CeroEmotion } from '../types/cero';

export interface CeroStageCanvasProps {
  armorStyle: ArmorStyle;
  eyeCount: number; // 1 | 2 | 3
  auraHex: string;
  emotion: CeroEmotion;
  activity: CeroActivityState;
  isReading?: boolean;
  readingProgress?: number; // 0..1
  micStream?: MediaStream | null;
  voiceAudioEl?: HTMLAudioElement | null;
  size?: number;
  onTapCero?: () => void;
}

const R_OUTER = 1.295;
const R_INNER = 1.135;
const GAP_HALF = 0.019;
const FILLET = 0.036;
const DEG = Math.PI / 180;
const PLATE_LIFT = [0.085, 0.12, 0.1, 0.07, 0.13, 0.09, 0.125, 0.075, 0.095, 0.115, 0.105, 0.065];
const PLATE_SHRINK = 0.07;
const GOD_FLOAT = [0, 0.05, 0.05, 0.04, 0.04, 0.035, 0.15, 0.15, 0.055, 0.055, 0.045, 0.045];

type TileBuffers = {
  pos: number[];
  glow: number[];
  inner: number[];
  occ: number[];
  idx: number[];
  tile: number[];
  dir: number[];
};

let tileCache: TileBuffers | null = null;

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function visorLat(az: number): number {
  const front = Math.cos(az);
  return (4.5 + 8.5 * THREE.MathUtils.smoothstep(front, 0.45, 0.86)) * DEG;
}

function tuck(y: number): number {
  return 1 - 0.03 * (1 - THREE.MathUtils.smoothstep(Math.abs(y), 0, 0.55));
}

function upperTileSites(): THREE.Vector3[] {
  const specs: [number, number][] = [
    [26, 0],
    [22, 58],
    [22, -58],
    [22, 122],
    [22, -122],
    [26, 180],
    [65, 32],
    [65, -32],
    [56, 90],
    [56, -90],
    [69, 148],
    [69, -148],
  ];
  return specs.map(
    ([lat, az]) =>
      new THREE.Vector3(
        Math.cos(lat * DEG) * Math.sin(az * DEG),
        Math.sin(lat * DEG),
        Math.cos(lat * DEG) * Math.cos(az * DEG)
      )
  );
}

function tileMargin(dir: THREE.Vector3, i: number, sites: THREE.Vector3[]): number {
  const ci = sites[i];
  let margin = 10;
  for (let j = 0; j < sites.length; j++) {
    if (j === i) continue;
    const cj = sites[j];
    const dx = ci.x - cj.x;
    const dy = ci.y - cj.y;
    const dz = ci.z - cj.z;
    const d = (dx * dir.x + dy * dir.y + dz * dir.z) / Math.hypot(dx, dy, dz) - GAP_HALF;
    margin = margin > 5 ? d : smin(margin, d, FILLET);
  }
  const lat = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
  const visor = lat - visorLat(Math.atan2(dir.x, dir.z));
  return smin(margin, visor, FILLET);
}

function appendTile(i: number, sites: THREE.Vector3[], out: TileBuffers): void {
  const ANG = 112;
  const site = sites[i];
  const up0 = Math.abs(site.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const s1 = new THREE.Vector3().crossVectors(up0, site).normalize();
  const s2 = new THREE.Vector3().crossVectors(site, s1).normalize();
  const n = site.clone().multiplyScalar(0.5);
  const ray = new THREE.Vector3();
  for (let r = 0.04; r <= 0.5; r += 0.04) {
    for (let a = 0; a < 28; a++) {
      const th = (a / 28) * Math.PI * 2;
      ray
        .copy(site)
        .multiplyScalar(Math.cos(r))
        .addScaledVector(s1, Math.cos(th) * Math.sin(r))
        .addScaledVector(s2, Math.sin(th) * Math.sin(r));
      const m = tileMargin(ray, i, sites);
      if (m > 0) n.addScaledVector(ray, m);
    }
  }
  n.normalize();

  const up = Math.abs(n.y) < 0.95 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, -1);
  const t1 = new THREE.Vector3().crossVectors(up, n).normalize();
  const t2 = new THREE.Vector3().crossVectors(n, t1).normalize();
  const setRay = (rho: number, th: number) =>
    ray
      .copy(n)
      .multiplyScalar(Math.cos(rho))
      .addScaledVector(t1, Math.cos(th) * Math.sin(rho))
      .addScaledVector(t2, Math.sin(th) * Math.sin(rho));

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
    for (let it = 0; it < 14; it++) {
      const mid = (lo + hi) * 0.5;
      setRay(mid, th);
      if (tileMargin(ray, i, sites) >= 0) lo = mid;
      else hi = mid;
    }
    edge[ia] = lo;
    meanEdge += lo / ANG;
  }

  const slope = Math.tan(meanEdge / 2);
  const rhoMid = (meanEdge * 2) / 3;
  const apex = Math.cos(rhoMid) + slope * 0.827 * Math.sin(rhoMid);
  const FACET = 0.32;
  const outerRadius = (rho: number, th: number): number => {
    let h = 0;
    for (let m = 0; m < 3; m++) h = Math.max(h, Math.cos(th - Math.PI / 6 - (m * 2 * Math.PI) / 3));
    const facet = apex / (Math.cos(rho) + slope * h * Math.sin(rho));
    return R_OUTER * THREE.MathUtils.lerp(1, facet, FACET);
  };

  const BEV = 0.032;
  const bevA = BEV / R_OUTER;
  const GROOVE = 0.012 / R_OUTER;
  type Station = {
    e?: number;
    f?: number;
    rad: (rho: number, th: number) => number;
    glow: number;
    inner: number;
    occ?: number;
  };
  const st: Station[] = [];
  const FACE = 12;
  for (let k = 1; k <= FACE; k++) {
    st.push({
      f: k / FACE,
      rad: outerRadius,
      glow: k === FACE ? 0.1 : k === FACE - 1 ? 0.05 : k === FACE - 2 ? 0.02 : 0,
      inner: 0,
    });
  }
  for (let k = 1; k <= 5; k++) {
    const a = (Math.PI / 2) * (1 - k / 5);
    st.push({
      e: bevA * (1 - Math.cos(a)),
      rad: (r, t) => outerRadius(r, t) - BEV + BEV * Math.sin(a),
      glow: 0.1 + 0.9 * (k / 5) ** 0.7,
      inner: 0,
      occ: 0.6 * (k / 5),
    });
  }
  const top = (r: number, t: number) => outerRadius(r, t) - BEV;
  st.push({ e: 0, rad: (r, t) => top(r, t) - 0.02, glow: 0.3, inner: 0, occ: 0.35 });
  st.push({ e: GROOVE, rad: (r, t) => top(r, t) - 0.026, glow: 1, inner: 0, occ: 0.2 });
  st.push({ e: GROOVE, rad: (r, t) => top(r, t) - 0.044, glow: 1, inner: 0, occ: 0.3 });
  st.push({ e: 0, rad: (r, t) => top(r, t) - 0.05, glow: 0.2, inner: 0.2, occ: 0.8 });
  for (let k = 0; k <= 5; k++) {
    const a = (Math.PI / 2) * (k / 5);
    st.push({
      e: bevA * (1 - Math.cos(a)),
      rad: () => R_INNER + BEV - BEV * Math.sin(a),
      glow: 0.04 + 0.14 * Math.sin(a),
      inner: 1,
      occ: 1 - 0.65 * (k / 5),
    });
  }
  const INNER = 5;
  for (let k = INNER - 1; k >= 1; k--) {
    st.push({ f: k / INNER, rad: () => R_INNER, glow: 0, inner: 1, occ: 0.3 });
  }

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
  out.pos.push(n.x * rc, n.y * rc, n.z * rc);
  out.glow.push(0);
  out.inner.push(0);
  out.occ.push(0);
  const innerC = outerC + 1;
  const ri = R_INNER * tuck(n.y);
  out.pos.push(n.x * ri, n.y * ri, n.z * ri);
  out.glow.push(0);
  out.inner.push(1);
  out.occ.push(0.3);

  for (let ia = 0; ia < ANG; ia++) {
    const nx = (ia + 1) % ANG;
    out.idx.push(outerC, base + ia, base + nx);
    for (let r = 0; r < st.length - 1; r++) {
      const a = base + r * ANG + ia;
      const b = base + r * ANG + nx;
      const c = a + ANG;
      const d = b + ANG;
      out.idx.push(a, c, d, a, d, b);
    }
    const lastRow = base + (st.length - 1) * ANG;
    out.idx.push(innerC, lastRow + nx, lastRow + ia);
  }
  while (out.tile.length < out.pos.length / 3) out.tile.push(i);
  out.dir.push(n.x, n.y, n.z);
}

function buildShell(isUpper: boolean): THREE.BufferGeometry {
  if (!tileCache) {
    const sites = upperTileSites();
    const out: TileBuffers = { pos: [], glow: [], inner: [], occ: [], idx: [], tile: [], dir: [] };
    for (let i = 0; i < sites.length; i++) appendTile(i, sites, out);
    tileCache = out;
  }
  const pos = Float32Array.from(tileCache.pos);
  const idx = Uint32Array.from(tileCache.idx);
  const lift = new Float32Array(pos.length);
  for (let v = 0; v < tileCache.tile.length; v++) {
    const ti = tileCache.tile[v];
    const amount = PLATE_LIFT[(ti + (isUpper ? 0 : 5)) % PLATE_LIFT.length];
    for (let k = 0; k < 3; k++) {
      const d = tileCache.dir[ti * 3 + k];
      const centre = d * (R_INNER + R_OUTER) * 0.5;
      lift[v * 3 + k] =
        (d * amount - (pos[v * 3 + k] - centre) * PLATE_SHRINK) * (k === 1 && !isUpper ? -1 : 1);
    }
  }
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
        else {
          god[v * 3 + k] =
            d * GOD_FLOAT[ti] -
            (q - d * mid) * (crown ? 0.03 : 0.045) +
            (crown
              ? k === 0
                ? Math.sign(tileCache.dir[ti * 3]) * 0.085
                : k === 1
                  ? 0.03
                  : 0
              : 0);
        }
      }
    }
  }
  if (!isUpper) {
    for (let k = 1; k < pos.length; k += 3) pos[k] = -pos[k];
    for (let k = 0; k < idx.length; k += 3) {
      const a = idx[k];
      idx[k] = idx[k + 1];
      idx[k + 1] = a;
    }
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

function buildPod(): THREE.BufferGeometry {
  const L = 1.0;
  const W = 0.5;
  const T = 0.28;
  const prof: [number, number, number][] = [
    [0, 0.42, 0.5],
    [0.15, 1, 1],
    [0.6, 0.9, 0.94],
    [1, 0.32, 0.42],
  ];
  const rings = prof.map(([x, sw, st]) =>
    [
      [0.5, 0],
      [0.27, 0.5],
      [-0.27, 0.5],
      [-0.5, 0],
      [-0.27, -0.5],
      [0.27, -0.5],
    ].map(([y, z]) => new THREE.Vector3(x * L, y * W * sw, z * T * st))
  );
  const pos: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) =>
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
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
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function meterAudioElement(audioEl: HTMLAudioElement, level: { current: number }): () => void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    ctx.resume().catch(() => {});
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    const source = ctx.createMediaElementSource(audioEl);
    source.connect(analyser);
    analyser.connect(ctx.destination);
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
      const rms = Math.min(1, Math.sqrt(sum / buf.length) * 4.5);
      level.current = level.current * 0.6 + rms * 0.4;
    };
    sample();
    return () => {
      cancelAnimationFrame(raf);
      source.disconnect();
      ctx.close().catch(() => {});
      level.current = 0;
    };
  } catch {
    return () => {
      level.current = 0;
    };
  }
}

function meterMicStream(stream: MediaStream, level: { current: number }): () => void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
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
  } catch {
    return () => {
      level.current = 0;
    };
  }
}

function eyeCapsuleDist(px: number, py: number, halfH: number): number {
  const r = 0.125;
  const qx = Math.abs(px);
  const qy = Math.abs(py) - Math.max(0.004, halfH - r);
  const mx = Math.max(qx, 0);
  const my = Math.max(qy, 0);
  return Math.hypot(mx, my) + Math.min(Math.max(qx, qy), 0) - r;
}

function isInEyeGap(nx: number, ny: number, nz: number, eyeCount: number, gx: number, gy: number): boolean {
  if (nz < 0.08) return false;
  const px = nx - gx;
  const py = ny - gy;
  const halfH = 0.285;
  let dE = 10;
  if (eyeCount === 1) {
    dE = eyeCapsuleDist(px, py - 0.01, halfH * 1.05);
  } else if (eyeCount === 3) {
    dE = Math.min(
      eyeCapsuleDist(px + 0.34, py + 0.02, halfH),
      eyeCapsuleDist(px - 0.34, py + 0.02, halfH),
      eyeCapsuleDist(px, py - 0.26, halfH * 0.7)
    );
  } else {
    dE = Math.min(
      eyeCapsuleDist(px + 0.33, py - 0.01, halfH),
      eyeCapsuleDist(px - 0.33, py - 0.01, halfH)
    );
  }
  return dE < 0.145;
}

export const CeroStageCanvas: React.FC<CeroStageCanvasProps> = ({
  armorStyle,
  eyeCount,
  auraHex,
  emotion,
  activity,
  isReading = false,
  readingProgress = 0,
  micStream,
  voiceAudioEl,
  size = 460,
  onTapCero,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const styleRef = useRef(armorStyle);
  const eyeCountRef = useRef(eyeCount);
  const auraRef = useRef(auraHex);
  const emotionRef = useRef(emotion);
  const activityRef = useRef(activity);
  const isReadingRef = useRef(isReading);
  const readingProgressRef = useRef(readingProgress);
  const pointerRef = useRef({ x: 0, y: 0, hovering: false });
  const dragRef = useRef({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    targetX: 0,
    targetY: 0,
  });
  const micLevelRef = useRef(0);
  const voiceLevelRef = useRef(0);
  const tapVelocityRef = useRef(0);

  useEffect(() => {
    styleRef.current = armorStyle;
  }, [armorStyle]);
  useEffect(() => {
    eyeCountRef.current = eyeCount;
  }, [eyeCount]);
  useEffect(() => {
    auraRef.current = auraHex;
  }, [auraHex]);
  useEffect(() => {
    emotionRef.current = emotion;
  }, [emotion]);
  useEffect(() => {
    activityRef.current = activity;
  }, [activity]);
  useEffect(() => {
    isReadingRef.current = isReading;
  }, [isReading]);
  useEffect(() => {
    readingProgressRef.current = readingProgress;
  }, [readingProgress]);

  useEffect(() => {
    if (!micStream) return;
    return meterMicStream(micStream, micLevelRef);
  }, [micStream]);

  useEffect(() => {
    if (!voiceAudioEl) return;
    return meterAudioElement(voiceAudioEl, voiceLevelRef);
  }, [voiceAudioEl]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: !isSoftwareGl,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    });

    const basePR = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(basePR);
    renderer.setSize(size, size, false);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const canvas = renderer.domElement;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    canvas.style.display = 'block';
    canvas.style.background = 'transparent';
    container.innerHTML = '';
    container.appendChild(canvas);

    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => setContextLost(false);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    camera.position.set(0, 0.72, 8.6);
    camera.lookAt(0, 0, 0);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    const key = new THREE.DirectionalLight(0xffffff, 1.15);
    key.position.set(-3.5, 4.2, 3.5);
    const rim = new THREE.DirectionalLight(0xe6eeff, 0.75);
    rim.position.set(3.5, -1.5, -3);
    scene.add(key, rim);

    const root = new THREE.Group();
    scene.add(root);

    const u = {
      uTime: { value: 0 },
      uBlink: { value: 1.0 },
      uFocusMorph: { value: 0.0 },
      uFearMorph: { value: 0.0 },
      uVoiceBoost: { value: 0.0 },
      uGaze: { value: new THREE.Vector2() },
      uEyeCount: { value: 2.0 },
      uDiamond: { value: 0.0 },
      uSeamColor: { value: new THREE.Color(0xffffff) },
      uOpen: { value: 0.0 },
      uGod: { value: 0.0 },
      uSwarmSpeed: { value: 1.0 },
      uExpansion: { value: 0.0 },
      uPxScale: { value: size * basePR },
    };

    // 1. Inner White Magnetic Core (shines cleanly out through the parted eye gaps)
    const innerPowerGeo = new THREE.SphereGeometry(0.84, 48, 36);
    const innerPowerMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const innerPowerCore = new THREE.Mesh(innerPowerGeo, innerPowerMat);
    root.add(innerPowerCore);

    // Subtle inner aura (kept minimal so center remains deep matte black)
    const magneticHaloGeo = new THREE.SphereGeometry(0.855, 32, 24);
    const magneticHaloMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.02,
      depthWrite: false,
    });
    const magneticHalo = new THREE.Mesh(magneticHaloGeo, magneticHaloMat);
    root.add(magneticHalo);

    // 2. Solid Matte Dark Black Core with Rough Particle-Matched Carbon Micro-Texture
    const eyeMaskGeo = new THREE.SphereGeometry(0.89, 64, 48);
    const eyeMaskMat = new THREE.MeshBasicMaterial({ color: 0x030305, transparent: false });
    eyeMaskMat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, {
        uTime: u.uTime,
        uBlink: u.uBlink,
        uFocusMorph: u.uFocusMorph,
        uFearMorph: u.uFearMorph,
        uVoiceBoost: u.uVoiceBoost,
        uGaze: u.uGaze,
        uEyeCount: u.uEyeCount,
        uSeamColor: u.uSeamColor,
      });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vEyePos;\nvarying vec3 vRoughPos;`)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>\nvEyePos = normalize(position);\nvRoughPos = position;`
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime; uniform float uBlink; uniform float uFocusMorph;
          uniform float uFearMorph; uniform float uVoiceBoost; uniform vec2 uGaze;
          uniform float uEyeCount; uniform vec3 uSeamColor;
          varying vec3 vEyePos;
          varying vec3 vRoughPos;
          float hash3(vec3 p) {
            p = fract(p * vec3(443.8975, 397.2973, 491.1871));
            p += dot(p, p.yxz + 19.19);
            return fract((p.x + p.y) * p.z);
          }
          float carbonGrain(vec3 p) {
            vec3 i = floor(p);
            vec3 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            float n000 = hash3(i);
            float n100 = hash3(i + vec3(1.0, 0.0, 0.0));
            float n010 = hash3(i + vec3(0.0, 1.0, 0.0));
            float n110 = hash3(i + vec3(1.0, 1.0, 0.0));
            float n001 = hash3(i + vec3(0.0, 0.0, 1.0));
            float n101 = hash3(i + vec3(1.0, 0.0, 1.0));
            float n011 = hash3(i + vec3(0.0, 1.0, 1.0));
            float n111 = hash3(i + vec3(1.0, 1.0, 1.0));
            float nx00 = mix(n000, n100, f.x);
            float nx10 = mix(n010, n110, f.x);
            float nx01 = mix(n001, n101, f.x);
            float nx11 = mix(n011, n111, f.x);
            return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
          }
          float eyeSDF(vec2 p, float side, float halfH, float focus, float fear) {
            float r = mix(0.105, 0.125, fear);
            vec2 q = vec2(abs(p.x), abs(p.y) - max(0.004, halfH - r));
            float cap = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
            float lowerLid = (-halfH * 0.42 - p.x * p.x * 1.2) - p.y;
            float d = side < 0.0 ? mix(cap, max(cap, lowerLid), focus) : cap;
            float scaredCut = (p.y - (halfH * 0.45 - side * p.x * 0.55)) * 0.75;
            return mix(d, max(d, scaredCut), fear * 0.85);
          }`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          // Rough matte carbon-particle texture blended across the inner black sphere
          vec3 gp = vRoughPos * 46.0 + vec3(uTime * 0.04, -uTime * 0.03, uTime * 0.025);
          float gCoarse = carbonGrain(gp);
          float gFine = carbonGrain(vRoughPos * 108.0 - vec3(uTime * 0.03, uTime * 0.02, 0.0));
          float gxN = carbonGrain(gp + vec3(0.14, 0.0, 0.0)) - gCoarse;
          float gyN = carbonGrain(gp + vec3(0.0, 0.14, 0.0)) - gCoarse;
          vec3 roughNorm = normalize(vEyePos + vec3(gxN, gyN, 0.0) * 3.8);
          float grainLight = clamp(dot(roughNorm, normalize(vec3(-0.45, 0.65, 0.6))), 0.0, 1.0);
          float microPit = 0.55 + 0.45 * smoothstep(0.25, 0.8, gCoarse * 0.65 + gFine * 0.35);
          diffuseColor.rgb = vec3(0.003, 0.003, 0.005) + vec3(0.017, 0.018, 0.022) * grainLight * microPit;

          if (vEyePos.z > 0.2) {
            vec2 g = vEyePos.xy - uGaze;
            float halfH = (0.235 + uVoiceBoost * 0.05) * uBlink * mix(1.0, 0.88, uFearMorph);
            float dE = 10.0;
            if (uEyeCount < 1.5) {
              dE = eyeSDF(g - vec2(0.0, 0.01), 0.0, halfH * 1.05, uFocusMorph, uFearMorph);
            } else if (uEyeCount > 2.5) {
              float dL = eyeSDF(g - vec2(-0.34, -0.02), -1.0, halfH, uFocusMorph, uFearMorph);
              float dR = eyeSDF(g - vec2( 0.34, -0.02),  1.0, halfH, uFocusMorph, uFearMorph);
              float dC = eyeSDF(g - vec2( 0.0,  0.26),   0.0, halfH * 0.7, uFocusMorph, uFearMorph);
              dE = min(min(dL, dR), dC);
            } else {
              float dL = eyeSDF(g - vec2(-0.33, 0.01), -1.0, halfH, uFocusMorph, uFearMorph);
              float dR = eyeSDF(g - vec2( 0.33, 0.01),  1.0, halfH, uFocusMorph, uFearMorph);
              dE = min(dL, dR);
            }
            float eaa = fwidth(dE) + 1e-4;
            float eyeOpen = 1.0 - smoothstep(-eaa, eaa, dE);
            float halo = exp(-max(dE, 0.0) * 32.0) * 0.26;
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(1.0), uSeamColor, 0.1) * (1.28 + uVoiceBoost * 0.5), clamp(eyeOpen + halo, 0.0, 1.0));
          }`
        );
    };
    const coreGroup = new THREE.Group();
    coreGroup.add(new THREE.Mesh(eyeMaskGeo, eyeMaskMat));
    root.add(coreGroup);

    // 3. 3x Dense Matte-Black Carbon Particle Mantle Layered Over the Core (42,000 particles)
    const GPU_PARTICLES = isSoftwareGl ? 14000 : 42000;
    const pPos = new Float32Array(GPU_PARTICLES * 3);
    const pOrbit = new Float32Array(GPU_PARTICLES * 4);
    const pMotion = new Float32Array(GPU_PARTICLES * 4);

    for (let i = 0; i < GPU_PARTICLES; i++) {
      const layerRoll = Math.random();
      const mode = i % 3;
      // Hug right onto the 0.89 matte-black face/core: 92% at 0.889..0.903, 8% at 0.903..0.914
      const r =
        layerRoll < 0.92
          ? 0.889 + Math.random() ** 1.8 * 0.014
          : 0.903 + Math.random() ** 2.0 * 0.011;
      const theta0 = Math.random() * Math.PI * 2;
      const phi0 = Math.acos(2 * Math.random() - 1);
      // Calm, slow, gentle drift
      const speedTheta = (0.045 + Math.random() * 0.12) * (Math.random() < 0.78 ? 1 : -1);
      const speedPhi = (0.025 + Math.random() * 0.07) * (Math.random() < 0.5 ? 1 : -1);
      const flockPhase = Math.floor(i / 85) * 0.75 + Math.random() * 0.45;
      const ptSize = layerRoll < 0.92 ? 0.028 + Math.random() * 0.018 : 0.014 + Math.random() * 0.012;

      pPos.set([0, 0, 0], i * 3);
      pOrbit.set([r, theta0, phi0, mode], i * 4);
      pMotion.set([speedTheta, speedPhi, flockPhase, ptSize], i * 4);
    }

    const cloudGeo = new THREE.BufferGeometry();
    cloudGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    cloudGeo.setAttribute('aOrbit', new THREE.BufferAttribute(pOrbit, 4));
    cloudGeo.setAttribute('aMotion', new THREE.BufferAttribute(pMotion, 4));

    const cloudMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: true,
      uniforms: {
        uTime: u.uTime,
        uSwarmSpeed: u.uSwarmSpeed,
        uExpansion: u.uExpansion,
        uGaze: u.uGaze,
        uEyeCount: u.uEyeCount,
        uBlink: u.uBlink,
        uFocusMorph: u.uFocusMorph,
        uFearMorph: u.uFearMorph,
        uVoiceBoost: u.uVoiceBoost,
        uDiamond: u.uDiamond,
        uSeamColor: u.uSeamColor,
        uPxScale: u.uPxScale,
      },
      vertexShader: `
        attribute vec4 aOrbit;
        attribute vec4 aMotion;
        uniform float uTime;
        uniform float uSwarmSpeed;
        uniform float uExpansion;
        uniform vec2 uGaze;
        uniform float uEyeCount;
        uniform float uBlink;
        uniform float uFocusMorph;
        uniform float uFearMorph;
        uniform float uVoiceBoost;
        uniform float uPxScale;

        varying float vShade;
        varying float vRim;
        varying float vRand;
        varying float vEyeDist;

        float eyeSDF(vec2 p, float side, float halfH, float focus, float fear) {
          float r = mix(0.105, 0.125, fear);
          vec2 q = vec2(abs(p.x), abs(p.y) - max(0.004, halfH - r));
          float cap = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
          float lowerLid = (-halfH * 0.42 - p.x * p.x * 1.2) - p.y;
          float d = side < 0.0 ? mix(cap, max(cap, lowerLid), focus) : cap;
          float scaredCut = (p.y - (halfH * 0.45 - side * p.x * 0.55)) * 0.75;
          return mix(d, max(d, scaredCut), fear * 0.85);
        }

        void main() {
          float r0 = aOrbit.x;
          float th0 = aOrbit.y;
          float ph0 = aOrbit.z;
          float mode = aOrbit.w;

          float spd = uTime * uSwarmSpeed;
          float wave = mode > 1.5
            ? sin(spd * 0.35 + aMotion.z) * 0.18
            : mode > 0.5
              ? cos(spd * 0.55 + aMotion.z) * 0.1
              : sin(spd * 0.28 + ph0 * 3.0) * 0.06;

          float th = th0 + spd * aMotion.x + wave;
          float ph = ph0 + sin(spd * aMotion.y + aMotion.z) * (mode > 1.5 ? 0.22 : 0.14);

          float radialPulse = mode > 0.5 && mode < 1.5
            ? sin(spd * 0.8 + aMotion.z * 7.0) * 0.003
            : sin(spd * 0.45 + aMotion.z * 5.0) * 0.0015;
          float rad = r0 + uExpansion + radialPulse;

          float sp = sin(ph);
          vec3 p = vec3(rad * sp * cos(th), rad * cos(ph), rad * sp * sin(th));
          vec3 n = normalize(p);

          // Strictly remove all carbon on and directly around his eyes
          float eyeKeep = 1.0;
          float dEyeOut = 10.0;
          if (n.z > 0.08) {
            vec2 g = n.xy - uGaze;
            float halfH = 0.285;
            if (uEyeCount < 1.5) {
              dEyeOut = eyeSDF(g - vec2(0.0, 0.01), 0.0, halfH * 1.05, 0.0, 0.0);
            } else if (uEyeCount > 2.5) {
              float dL = eyeSDF(g - vec2(-0.34, -0.02), -1.0, halfH, 0.0, 0.0);
              float dR = eyeSDF(g - vec2( 0.34, -0.02),  1.0, halfH, 0.0, 0.0);
              float dC = eyeSDF(g - vec2( 0.0,  0.26),   0.0, halfH * 0.7, 0.0, 0.0);
              dEyeOut = min(min(dL, dR), dC);
            } else {
              float dL = eyeSDF(g - vec2(-0.33, 0.01), -1.0, halfH, 0.0, 0.0);
              float dR = eyeSDF(g - vec2( 0.33, 0.01),  1.0, halfH, 0.0, 0.0);
              dEyeOut = min(dL, dR);
            }
            eyeKeep = smoothstep(0.135, 0.22, dEyeOut);
          }

          vEyeDist = dEyeOut;

          if (eyeKeep <= 0.001) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            gl_PointSize = 0.0;
            vShade = 0.0;
            vRim = 0.0;
            vRand = 0.0;
            return;
          }

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (aMotion.w * uPxScale / max(1.0, -mv.z)) * eyeKeep;

          vShade = clamp(dot(n, normalize(vec3(-0.6, 0.75, 0.6))) * 0.5 + 0.5, 0.0, 1.0);
          vRim = pow(1.0 - max(0.0, n.z), 2.5);
          vRand = fract(aMotion.z * 3.71);
        }
      `,
      fragmentShader: `
        uniform float uDiamond;
        uniform vec3 uSeamColor;
        varying float vShade;
        varying float vRim;
        varying float vRand;
        varying float vEyeDist;

        void main() {
          if (vEyeDist < 0.135) discard;
          vec2 uv = (gl_PointCoord - 0.5) * 2.0;
          float r2 = dot(uv, uv);
          if (r2 > 1.0) discard;

          float nz = sqrt(1.0 - r2);
          vec3 pNorm = normalize(vec3(uv, nz));
          float light = clamp(dot(pNorm, normalize(vec3(-0.45, 0.65, 0.6))), 0.0, 1.0);

          // Deep dark matte carbon black (subtle matte diffuse, zero shiny grey wash)
          vec3 baseCarbon = vec3(0.005, 0.005, 0.007) + vec3(0.016, 0.017, 0.021) * light * (0.4 + 0.6 * vShade);
          vec3 innerGlow = uSeamColor * vRim * 0.025;
          vec3 diamondSpark = vec3(0.28, 0.38, 0.5) * uDiamond * step(0.78, vRand) * light * 0.8;

          gl_FragColor = vec4(baseCarbon + innerGlow + diamondSpark, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    const particleCloud = new THREE.Points(cloudGeo, cloudMat);
    particleCloud.frustumCulled = false;
    coreGroup.add(particleCloud);

    // 4. Dense Matte-Black Macro Carbon Clusters Layered on Top (5,400 tight 3D carbon grains)
    const SWARM_COUNT = isSoftwareGl ? 1800 : 5400;
    const atomGeo = new THREE.IcosahedronGeometry(1, 0);
    const atomMat = new THREE.MeshStandardMaterial({
      color: 0x040406,
      roughness: 0.97,
      metalness: 0.0,
      envMap: envTex,
      envMapIntensity: 0.04,
    });
    const swarm = new THREE.InstancedMesh(atomGeo, atomMat, SWARM_COUNT);
    swarm.frustumCulled = false;

    const swarmData = Array.from({ length: SWARM_COUNT }, (_, idx) => {
      const mode = idx % 3;
      return {
        mode,
        r:
          mode === 0
            ? 0.889 + Math.random() * 0.011
            : mode === 1
              ? 0.89 + Math.random() ** 2.0 * 0.014
              : 0.891 + Math.random() ** 2.2 * 0.018,
        theta: Math.random() * Math.PI * 2,
        phi: Math.acos(2 * Math.random() - 1),
        speedTheta: (0.05 + Math.random() * 0.11) * (Math.random() < 0.75 ? 1 : -1),
        speedPhi: (0.03 + Math.random() * 0.07) * (Math.random() < 0.5 ? 1 : -1),
        flockPhase: Math.floor(idx / 60) * 0.9 + Math.random() * 0.35,
        size: mode === 0 ? 0.009 + Math.random() * 0.007 : 0.006 + Math.random() ** 2 * 0.007,
        spin: Math.random() * 0.7,
      };
    });
    const dummy = new THREE.Object3D();
    const posVec = new THREE.Vector3();
    const localNorm = new THREE.Vector3();
    coreGroup.add(swarm);

    // 5. Periodic-Table Self-Evolution Robotic Upgrades (hidden by default until Cero evolves!)
    const ceramicMat = new THREE.MeshPhysicalMaterial({
      envMap: envTex,
      color: 0x16181e,
      roughness: 0.18,
      metalness: 0.35,
      clearcoat: 0.9,
      clearcoatRoughness: 0.06,
      envMapIntensity: 0.9,
    });
    ceramicMat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uOpen: u.uOpen, uGod: u.uGod, uSeamColor: u.uSeamColor });
      s.vertexShader = s.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aEdgeGlow; attribute vec3 aLift; attribute vec3 aGod;
          uniform float uOpen; uniform float uGod;
          varying float vEdgeGlow;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          transformed += aLift * uOpen + aGod * uGod;
          vEdgeGlow = aEdgeGlow;`
        );
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform vec3 uSeamColor;\nvarying float vEdgeGlow;`)
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          totalEmissiveRadiance += uSeamColor * pow(clamp(vEdgeGlow, 0.0, 1.0), 1.4) * 1.15;`
        );
    };

    const upperGeo = buildShell(true);
    const lowerGeo = buildShell(false);
    const upperShell = new THREE.Mesh(upperGeo, ceramicMat);
    const lowerShell = new THREE.Mesh(lowerGeo, ceramicMat);
    upperShell.scale.y = lowerShell.scale.y = 0.93;
    upperShell.visible = false;
    lowerShell.visible = false;
    root.add(upperShell, lowerShell);

    const ringMat = new THREE.MeshPhysicalMaterial({
      envMap: envTex,
      color: 0x14161a,
      metalness: 0.88,
      roughness: 0.34,
      envMapIntensity: 2.8,
    });
    const ringPivot = new THREE.Group();
    ringPivot.rotation.set(0.32, 0, -0.18);
    root.add(ringPivot);

    const innerRing = new THREE.Group();
    const outerRing = new THREE.Group();
    ringPivot.add(innerRing, outerRing);

    const innerGeo = new THREE.TorusGeometry(1.66, 0.04, 24, 160);
    const outerGeo = new THREE.TorusGeometry(1.86, 0.04, 24, 160);
    const beadGeo = new THREE.SphereGeometry(0.09, 24, 18);

    const buildRing = (g: THREE.Group, geo: THREE.TorusGeometry, r: number, beads: number[]) => {
      const m = new THREE.Mesh(geo, ringMat);
      m.rotation.x = Math.PI / 2;
      g.add(m);
      beads.forEach((a) => {
        const b = new THREE.Mesh(beadGeo, ringMat);
        b.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
        g.add(b);
      });
    };
    buildRing(innerRing, innerGeo, 1.66, [2.55, 5.75]);
    buildRing(outerRing, outerGeo, 1.86, [0.25, 1.85, 3.65, 5.15]);
    innerRing.visible = false;
    outerRing.visible = false;

    const podGeo = buildPod();
    const podGroup = new THREE.Group();
    podGroup.visible = false;
    root.add(podGroup);
    const pods = [-1, 1].flatMap((side) =>
      [1, 0, -1].map((k) => {
        const holder = new THREE.Group();
        const mesh = new THREE.Mesh(podGeo, ceramicMat);
        holder.add(mesh);
        podGroup.add(holder);
        return { holder, mesh, side, k, x: 1.52 + (k === 0 ? 0.1 : 0), y: 0.58 * k };
      })
    );

    const onPointerMove = (e: PointerEvent) => {
      pointerRef.current.x = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      pointerRef.current.y = -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
    };
    window.addEventListener('pointermove', onPointerMove);

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const auraColor = new THREE.Color(auraRef.current || '#FFFFFF');

    let last = performance.now();
    let t = 0;
    let gx = 0;
    let gvx = 0;
    let gy = 0;
    let gvy = 0;
    let posX = 0;
    let velX = 0;
    let posY = 0;
    let velY = 0;
    let dragX = 0;
    let dragVx = 0;
    let dragY = 0;
    let dragVy = 0;
    let squash = 0;
    let squashVel = 0;
    let lookAwayY = 0;
    let lookVy = 0;
    let lookAwayX = 0;
    let lookVx = 0;
    let headTiltZ = 0;
    let headTiltVz = 0;
    let nextBlink = 2.6;
    let frameId = 0;
    let visible = true;
    let disposed = false;

    const stepSpring = (
      val: number,
      vel: number,
      target: number,
      stiffness: number,
      damping: number,
      dt: number
    ): [number, number] => {
      const accel = (target - val) * stiffness - vel * damping;
      const nextVel = vel + accel * dt;
      const nextVal = val + nextVel * dt;
      return [nextVal, nextVel];
    };

    const onVis = () => {
      visible = document.visibilityState === 'visible';
    };
    document.addEventListener('visibilitychange', onVis);

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) frameId = window.setTimeout(poll, 5);
        else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      if (!visible) {
        if (isSoftwareGl) frameId = window.setTimeout(tick, 120);
        else frameId = requestAnimationFrame(tick);
        return;
      }

      const now = performance.now();
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      t += dt;
      u.uTime.value = t;

      const curStyle = styleRef.current;
      const curEmotion = emotionRef.current;
      const curActivity = activityRef.current;
      const readingNow = isReadingRef.current;

      const showDiamond = curStyle === 'diamond';
      const showIsos = curStyle === 'isos' || curStyle === 'c6' || curStyle === 'sovereign';
      const showC6Shell = curStyle === 'c6' || curStyle === 'sovereign';
      const showSovereign = curStyle === 'sovereign';

      u.uDiamond.value = THREE.MathUtils.lerp(u.uDiamond.value, showDiamond ? 1 : 0, 1 - Math.exp(-3 * dt));
      u.uEyeCount.value = eyeCountRef.current;
      auraColor.set(auraRef.current || '#FFFFFF');
      u.uSeamColor.value.lerp(auraColor, 0.06);
      magneticHaloMat.color.copy(u.uSeamColor.value);

      innerRing.visible = showIsos;
      outerRing.visible = showC6Shell;
      lowerShell.visible = showIsos;
      upperShell.visible = showC6Shell;
      podGroup.visible = showSovereign;
      u.uGod.value = THREE.MathUtils.lerp(u.uGod.value, showSovereign ? 1 : 0, 1 - Math.exp(-3 * dt));

      const voiceIn =
        curActivity === 'listening'
          ? Math.max(micLevelRef.current, (Math.sin(t * 6) * 0.5 + 0.5) * 0.24)
          : 0;
      const voiceOut =
        curActivity === 'speaking'
          ? Math.max(voiceLevelRef.current, (Math.sin(t * 9) * 0.5 + 0.5) * 0.42)
          : 0;

      u.uVoiceBoost.value = THREE.MathUtils.lerp(
        u.uVoiceBoost.value,
        curActivity === 'listening' ? voiceIn : voiceOut * 0.7,
        1 - Math.exp(-7 * dt)
      );
      u.uOpen.value = THREE.MathUtils.lerp(
        u.uOpen.value,
        curActivity === 'listening' ? 0.7 + voiceIn * 0.45 : 0,
        1 - Math.exp(-5 * dt)
      );

      const isScared = curEmotion === 'scared' || curEmotion === 'jumpy';
      const isShy = curEmotion === 'shy';
      const isBored = curEmotion === 'uninterested';
      const isHappy = curEmotion === 'happy' || curEmotion === 'excited';

      u.uFearMorph.value = THREE.MathUtils.lerp(u.uFearMorph.value, isScared ? 1 : 0, 1 - Math.exp(-4.5 * dt));
      u.uFocusMorph.value = THREE.MathUtils.lerp(
        u.uFocusMorph.value,
        curActivity === 'thinking' || isBored ? 0.68 : readingNow ? 0.28 : 0,
        1 - Math.exp(-4.5 * dt)
      );

      if (t > nextBlink) {
        const ph = (t - nextBlink) / 0.18;
        if (ph <= 1) u.uBlink.value = Math.max(0.06, Math.abs(Math.cos(ph * Math.PI)));
        else {
          u.uBlink.value = 1;
          nextBlink = t + (isScared ? 1.4 : 3.2) + Math.random() * 2.5;
        }
      }

      // Soft, cloud-like underdamped springs (movements start & stop slowly, bounce slows exponentially)
      const targetPosX = isScared ? -0.92 : isShy ? -0.18 : isBored ? 0.26 : 0;
      const targetPosY = isScared ? -0.52 : isShy ? -0.1 : readingNow ? -0.06 : 0;
      const targetLookY = isScared ? -0.78 : isBored ? 0.72 : isShy ? -0.14 : 0;
      const targetLookX = isScared ? 0.18 : isBored ? -0.12 : readingNow ? 0.16 : 0;

      [posX, velX] = stepSpring(posX, velX, targetPosX, 14, 4.6, dt);
      [posY, velY] = stepSpring(posY, velY, targetPosY, 14, 4.6, dt);
      [lookAwayY, lookVy] = stepSpring(lookAwayY, lookVy, targetLookY, 16, 5.2, dt);
      [lookAwayX, lookVx] = stepSpring(lookAwayX, lookVx, targetLookX, 16, 5.2, dt);

      // Drag spring: silky follow while dragging, soft exponentially decaying bounce-back on release
      const dragStiffness = dragRef.current.active ? 42 : 24;
      const dragDamping = dragRef.current.active ? 10 : 4.2;
      [dragX, dragVx] = stepSpring(dragX, dragVx, dragRef.current.targetX, dragStiffness, dragDamping, dt);
      [dragY, dragVy] = stepSpring(dragY, dragVy, dragRef.current.targetY, dragStiffness, dragDamping, dt);

      // Marshmallow squash-and-stretch recoil
      const squashTarget = dragRef.current.active ? -0.06 : 0;
      squashVel += tapVelocityRef.current;
      tapVelocityRef.current = 0;
      [squash, squashVel] = stepSpring(squash, squashVel, squashTarget, 55, 5.8, dt);

      // Gentle gaze tracking — when user is typing in the air, CERO scans/reads the floating words below him
      const readScanX = readingNow
        ? (readingProgressRef.current - 0.5) * 0.45 + Math.sin(t * 2.1) * 0.08
        : pointerRef.current.x;
      const readScanY = readingNow ? -0.52 : pointerRef.current.y;
      [gx, gvx] = stepSpring(gx, gvx, readScanX, 18, 6.4, dt);
      [gy, gvy] = stepSpring(gy, gvy, readScanY, 18, 6.4, dt);
      [headTiltZ, headTiltVz] = stepSpring(
        headTiltZ,
        headTiltVz,
        readingNow ? 0.075 : isShy ? -0.06 : -dragVx * 0.04,
        16,
        5.4,
        dt
      );

      const trembleX = isScared && !reduceMotion ? Math.sin(t * 22) * 0.018 : 0;
      const trembleY = isScared && !reduceMotion ? Math.cos(t * 26) * 0.015 : 0;
      const floatBob = reduceMotion
        ? 0
        : Math.sin(t * (isHappy ? 1.35 : 0.85)) * (isHappy ? 0.042 : 0.028);

      const baseScale = isScared ? 0.88 : 1.0;
      const scaleY = baseScale * (1 + squash);
      const scaleXZ = baseScale * (1 - squash * 0.55);
      root.scale.set(scaleXZ, scaleY, scaleXZ);
      root.position.set(posX + dragX + trembleX, posY + dragY + floatBob + trembleY, 0);

      root.rotation.y = isScared || isBored ? lookAwayY : gx * 0.52 + Math.sin(t * 0.3) * 0.025 + lookAwayY;
      root.rotation.x = -gy * 0.2 + lookAwayX;
      root.rotation.z = headTiltZ;

      coreGroup.rotation.y = isScared ? -0.22 : gx * 0.18;
      coreGroup.rotation.x = isScared ? 0.12 : -gy * 0.14;
      u.uGaze.value.set(
        isScared ? -0.09 : isBored ? 0.09 : -gx * 0.065,
        isScared ? -0.05 : -gy * 0.05
      );

      const swarmSpeedMult = isScared ? 1.45 : isHappy ? 0.92 : isBored ? 0.35 : 0.68;
      const swarmExpansion = isScared ? 0.014 : curActivity === 'listening' ? 0.006 + voiceIn * 0.012 : 0;
      u.uSwarmSpeed.value = swarmSpeedMult;
      u.uExpansion.value = THREE.MathUtils.lerp(u.uExpansion.value, swarmExpansion, 1 - Math.exp(-4.5 * dt));

      for (let i = 0; i < SWARM_COUNT; i++) {
        const p = swarmData[i];
        const flockWave =
          p.mode === 2
            ? Math.sin(t * 0.35 + p.flockPhase) * 0.16
            : p.mode === 1
              ? Math.cos(t * 0.55 + p.flockPhase) * 0.09
              : 0;

        const th = p.theta + t * p.speedTheta * swarmSpeedMult + flockWave;
        const ph =
          p.phi + Math.sin(t * p.speedPhi * swarmSpeedMult + p.flockPhase) * (p.mode === 2 ? 0.22 : 0.14);

        const rad =
          p.r +
          swarmExpansion +
          (p.mode === 1 ? Math.sin(t * 0.9 + i) * 0.003 : Math.sin(t * 0.45 + p.flockPhase) * 0.0015);

        const sinPhi = Math.sin(ph);
        posVec.set(rad * sinPhi * Math.cos(th), rad * Math.cos(ph), rad * sinPhi * Math.sin(th));

        localNorm.copy(posVec).normalize();
        const hiddenInEye = isInEyeGap(
          localNorm.x,
          localNorm.y,
          localNorm.z,
          eyeCountRef.current,
          u.uGaze.value.x,
          u.uGaze.value.y
        );

        dummy.position.copy(posVec);
        dummy.rotation.set(t * p.spin, t * p.spin * 0.7, 0);
        dummy.scale.setScalar(hiddenInEye ? 0.0001 : p.size);
        dummy.updateMatrix();
        swarm.setMatrixAt(i, dummy.matrix);
      }
      swarm.instanceMatrix.needsUpdate = true;

      if (showIsos) {
        innerRing.rotation.y += (curActivity === 'thinking' ? 1.5 : 0.35) * dt;
        outerRing.rotation.y -= (curActivity === 'thinking' ? 1.2 : 0.24) * dt;
      }
      if (showSovereign) {
        pods.forEach((p, idx) => {
          const bob = reduceMotion ? 0 : Math.sin(t * 1.3 + idx * 1.8) * 0.04;
          p.holder.position.set(p.side * p.x, p.y + bob, -0.05);
          p.holder.rotation.set(0, p.side > 0 ? 0 : Math.PI, p.k * 18 * DEG);
          p.mesh.rotation.x = 0.3 + (reduceMotion ? 0 : Math.sin(t * 0.9 + idx) * 0.08);
        });
      }

      renderer.render(scene, camera);
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      [
        innerPowerGeo,
        magneticHaloGeo,
        eyeMaskGeo,
        cloudGeo,
        atomGeo,
        upperGeo,
        lowerGeo,
        innerGeo,
        outerGeo,
        beadGeo,
        podGeo,
      ].forEach((g) => g.dispose());
      [
        innerPowerMat,
        magneticHaloMat,
        eyeMaskMat,
        cloudMat,
        atomMat,
        ceramicMat,
        ringMat,
      ].forEach((m) => m.dispose());
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [size]);

  return (
    <div
      className="relative flex items-center justify-center select-none"
      style={{ width: size, height: size, background: 'transparent' }}
      data-cero-assistant
    >
      {contextLost ? (
        <div
          className="h-44 w-44 rounded-full flex items-center justify-center shadow-lg"
          style={{ backgroundColor: 'var(--fg-primary)' }}
        >
          <div className="h-12 w-12 rounded-full" style={{ backgroundColor: 'var(--bg-canvas)' }} />
        </div>
      ) : (
        <div ref={mountRef} className="pointer-events-none" style={{ background: 'transparent' }} />
      )}
      <button
        type="button"
        onPointerDown={(e) => {
          dragRef.current.active = true;
          dragRef.current.moved = false;
          dragRef.current.startX = e.clientX;
          dragRef.current.startY = e.clientY;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active) return;
          const dx = e.clientX - dragRef.current.startX;
          const dy = e.clientY - dragRef.current.startY;
          if (Math.hypot(dx, dy) > 6) dragRef.current.moved = true;
          const maxShift = 0.72;
          dragRef.current.targetX = THREE.MathUtils.clamp(dx / 160, -maxShift, maxShift);
          dragRef.current.targetY = THREE.MathUtils.clamp(-dy / 160, -maxShift, maxShift);
        }}
        onPointerUp={(e) => {
          const wasMoved = dragRef.current.moved;
          dragRef.current.active = false;
          dragRef.current.targetX = 0;
          dragRef.current.targetY = 0;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          if (!wasMoved) {
            tapVelocityRef.current = -1.65;
            onTapCero?.();
          }
        }}
        onPointerCancel={() => {
          dragRef.current.active = false;
          dragRef.current.targetX = 0;
          dragRef.current.targetY = 0;
        }}
        onPointerEnter={() => {
          pointerRef.current.hovering = true;
        }}
        onPointerLeave={() => {
          pointerRef.current.hovering = false;
        }}
        aria-label="Touch or drag CERO"
        style={{
          width: Math.round(size * 0.58),
          height: Math.round(size * 0.58),
          touchAction: 'none',
        }}
        className="absolute rounded-full cursor-grab active:cursor-grabbing outline-none bg-transparent focus-visible:shadow-[var(--glow-focus)]"
      />
    </div>
  );
};
