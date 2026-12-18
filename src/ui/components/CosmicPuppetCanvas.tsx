import React, { useEffect, useRef, useState } from 'react';
import type { TractVisualState, VowelId, VowelOrRest } from '../../types/contracts';

export interface CosmicPuppetCanvasProps {
  tract: TractVisualState;
  headPose?: { yawDeg: number; pitchDeg: number; rollDeg: number };
  confidence?: number;
  className?: string;
  onManualTractOverride?: (tongueIndex: number, tongueDiameter: number, lipDiameter: number) => void;
  onManualTractEnd?: () => void;
}

const VOWEL_HEX: Record<VowelOrRest, string> = {
  A: '#FF3355',
  E: '#00D4FF',
  I: '#22FF88',
  O: '#B44CFF',
  U: '#FFB820',
  '---': '#66FCF1',
};

const VOWEL_RGB: Record<VowelOrRest, [number, number, number]> = {
  A: [255, 51, 85],
  E: [0, 212, 255],
  I: [34, 255, 136],
  O: [180, 76, 255],
  U: [255, 184, 32],
  '---': [102, 252, 241],
};

const VOWEL_ORDER: readonly VowelId[] = ['A', 'E', 'I', 'O', 'U'];

interface AcousticParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  rgb: [number, number, number];
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function blendColor(
  activeVowel: VowelOrRest,
  weights: Record<VowelId, number> | undefined,
): [number, number, number] {
  if (!weights) return VOWEL_RGB[activeVowel];
  let sum = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  for (const v of VOWEL_ORDER) {
    const w = Math.max(0, weights[v] ?? 0);
    sum += w;
    r += VOWEL_RGB[v][0] * w;
    g += VOWEL_RGB[v][1] * w;
    b += VOWEL_RGB[v][2] * w;
  }
  if (sum < 0.08) return VOWEL_RGB[activeVowel];
  return [Math.round(r / sum), Math.round(g / sum), Math.round(b / sum)];
}

function rgba(rgb: readonly [number, number, number], alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamp(alpha, 0, 1)})`;
}

export const CosmicPuppetCanvas: React.FC<CosmicPuppetCanvasProps> = ({
  tract,
  headPose,
  confidence,
  className = '',
  onManualTractOverride,
  onManualTractEnd,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tractRef = useRef<TractVisualState>(tract);
  const headPoseRef = useRef(headPose);
  const confidenceRef = useRef(confidence);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 640, height: 480 });
  const draggingRef = useRef(false);
  const pointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const particlesRef = useRef<AcousticParticle[]>([]);
  const smoothRef = useRef({
    tongueIndexNorm: 0.45,
    tongueDiameterNorm: 0.65,
    lipDiameter: 0.35,
    lipProtrusion: 0.25,
    jawAngle: 0.15,
    velum: 0.05,
    amplitudeRms: 0,
    voicing: 0,
    glottisFreqHz: 220,
    climbProgress: 0,
    rgb: [102, 252, 241] as [number, number, number],
  });

  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    tractRef.current = tract;
  }, [tract]);

  useEffect(() => {
    headPoseRef.current = headPose;
  }, [headPose]);

  useEffect(() => {
    confidenceRef.current = confidence;
  }, [confidence]);

  const computeTractFromPointer = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const w = rect.width || 1;
    const h = rect.height || 1;
    const cx = w * 0.46;
    const cy = h * 0.48;
    const scale = Math.min(w, h) * 0.0023;

    // Oral cavity local bounds matching the rendered cutaway
    const lx = (px - cx) / Math.max(0.1, scale);
    const ly = (py - cy) / Math.max(0.1, scale);

    // Horizontal inside oral cavity: -60 (back/pharynx) to +95 (lips)
    const uX = clamp((lx + 60) / 155, 0, 1);
    const uY = clamp((ly + 36) / 108, 0, 1);

    // Emit normalized 0..1 tract coordinates matching TractVisualState contract
    const tongueIndex = uX;
    const tongueDiameter = 0.2 + uY * 0.78;
    const lipDiameter = clamp(0.12 + uY * 0.85, 0.08, 1.0);

    return { px, py, tongueIndex, tongueDiameter, lipDiameter };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!onManualTractOverride) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    setIsDragging(true);
    const mapped = computeTractFromPointer(e.clientX, e.clientY);
    if (mapped) {
      pointerPosRef.current = { x: mapped.px, y: mapped.py };
      onManualTractOverride(mapped.tongueIndex, mapped.tongueDiameter, mapped.lipDiameter);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingRef.current || !onManualTractOverride) return;
    const mapped = computeTractFromPointer(e.clientX, e.clientY);
    if (mapped) {
      pointerPosRef.current = { x: mapped.px, y: mapped.py };
      onManualTractOverride(mapped.tongueIndex, mapped.tongueDiameter, mapped.lipDiameter);
    }
  };

  const endDrag = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDragging(false);
    pointerPosRef.current = null;
    if (e && e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    onManualTractEnd?.();
  };

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const rect = host.getBoundingClientRect();
      const width = Math.max(200, Math.floor(rect.width));
      const height = Math.max(180, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      sizeRef.current = { width, height };
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    let rafId = 0;
    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const t = now * 0.001;

      const { width, height } = sizeRef.current;
      const target = tractRef.current;
      const s = smoothRef.current;
      const lerp = 1 - Math.exp(-14 * dt);

      // Auto-accept both normalized 0..1 values (contracts.ts) and raw Pink Trombone/Chimera ranges
      const targetTongueIdxNorm =
        target.tongueIndex <= 1.5
          ? clamp(target.tongueIndex, 0, 1)
          : clamp((target.tongueIndex - 12) / 24, 0, 1);
      const targetTongueDiaNorm =
        target.tongueDiameter <= 1.5
          ? clamp(target.tongueDiameter, 0, 1)
          : clamp((target.tongueDiameter - 1.8) / 2.0, 0, 1);
      const targetLipDiaNorm =
        target.lipDiameter <= 1.2
          ? clamp(target.lipDiameter, 0, 1)
          : clamp((target.lipDiameter - 0.15) / 1.85, 0, 1);

      s.tongueIndexNorm += (targetTongueIdxNorm - s.tongueIndexNorm) * lerp;
      s.tongueDiameterNorm += (targetTongueDiaNorm - s.tongueDiameterNorm) * lerp;
      s.lipDiameter += (targetLipDiaNorm - s.lipDiameter) * lerp;
      s.lipProtrusion += (clamp(target.lipProtrusion, 0, 1.5) - s.lipProtrusion) * lerp;
      s.jawAngle += (clamp(target.jawAngle, 0, 1.5) - s.jawAngle) * lerp;
      s.velum += (clamp(target.velum, 0, 1) - s.velum) * lerp;
      s.amplitudeRms += (clamp(target.amplitudeRms, 0, 1.5) - s.amplitudeRms) * (1 - Math.exp(-18 * dt));
      s.voicing += (clamp(target.voicing, 0, 1) - s.voicing) * lerp;
      s.glottisFreqHz += (clamp(target.glottisFreqHz, 40, 1400) - s.glottisFreqHz) * lerp;
      s.climbProgress += (clamp(target.climbProgress, 0, 1) - s.climbProgress) * lerp;

      const targetRgb = blendColor(target.activeVowel, target.vowelWeights);
      s.rgb = [
        s.rgb[0] + (targetRgb[0] - s.rgb[0]) * lerp,
        s.rgb[1] + (targetRgb[1] - s.rgb[1]) * lerp,
        s.rgb[2] + (targetRgb[2] - s.rgb[2]) * lerp,
      ];
      const accentRgb: [number, number, number] = [
        Math.round(s.rgb[0]),
        Math.round(s.rgb[1]),
        Math.round(s.rgb[2]),
      ];

      // Clear background
      ctx.clearRect(0, 0, width, height);

      // Subtle radial cosmic floor glow
      const cx = width * 0.46;
      const cy = height * 0.47;
      const baseScale = Math.min(width, height) * 0.00235;
      const haloRadius = Math.min(width, height) * 0.34;
      const ampBoost = clamp(s.amplitudeRms * 1.4, 0, 1);

      const bgGlow = ctx.createRadialGradient(cx, cy, haloRadius * 0.1, cx, cy, haloRadius * 1.75);
      bgGlow.addColorStop(0, rgba(accentRgb, 0.18 + ampBoost * 0.14));
      bgGlow.addColorStop(0.55, 'rgba(16, 28, 62, 0.16)');
      bgGlow.addColorStop(1, 'rgba(5, 7, 17, 0)');
      ctx.fillStyle = bgGlow;
      ctx.fillRect(0, 0, width, height);

      // Subtle polar reticle rings behind head
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = rgba([102, 252, 241], 0.1);
      ctx.lineWidth = 1;
      for (let i = 1; i <= 3; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, haloRadius * (0.68 + i * 0.22), 0, Math.PI * 2);
        ctx.stroke();
      }

      // Reactive cosmic pitch halo ring
      const pitchNorm = clamp((Math.log2(Math.max(55, s.glottisFreqHz)) - Math.log2(80)) / 3.2, 0, 1);
      const haloWaveR = haloRadius * (0.94 + pitchNorm * 0.14);
      ctx.beginPath();
      const segs = 96;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const harmonic =
          Math.sin(a * (4 + Math.round(pitchNorm * 4)) + t * (2.5 + pitchNorm * 3.5)) *
          (2.5 + ampBoost * 9 + s.voicing * 3);
        const r = haloWaveR + harmonic;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = rgba(accentRgb, 0.28 + s.voicing * 0.35 + ampBoost * 0.2);
      ctx.lineWidth = 1.6 + ampBoost * 1.4;
      ctx.stroke();

      // Hold-to-Climb radial gauge around the puppet
      const gaugeR = haloRadius * 1.18;
      ctx.beginPath();
      ctx.arc(0, 0, gaugeR, -Math.PI * 0.78, Math.PI * 0.78);
      ctx.strokeStyle = 'rgba(156, 176, 209, 0.12)';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.stroke();

      if (s.climbProgress > 0.005) {
        const startA = -Math.PI * 0.78;
        const spanA = Math.PI * 1.56 * s.climbProgress;
        ctx.beginPath();
        ctx.arc(0, 0, gaugeR, startA, startA + spanA);
        ctx.strokeStyle = rgba(accentRgb, 0.9);
        ctx.lineWidth = 4.2;
        ctx.lineCap = 'round';
        ctx.shadowColor = rgba(accentRgb, 0.8);
        ctx.shadowBlur = 12;
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Gauge head dot
        const gx = Math.cos(startA + spanA) * gaugeR;
        const gy = Math.sin(startA + spanA) * gaugeR;
        ctx.beginPath();
        ctx.arc(gx, gy, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
      }

      // Tick marks around outer gauge
      for (let i = 0; i <= 12; i++) {
        const a = -Math.PI * 0.78 + (i / 12) * Math.PI * 1.56;
        const inner = gaugeR + 6;
        const outer = gaugeR + (i % 3 === 0 ? 12 : 9);
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
        ctx.strokeStyle = i / 12 <= s.climbProgress ? rgba(accentRgb, 0.85) : 'rgba(156,176,209,0.22)';
        ctx.lineWidth = i % 3 === 0 ? 1.5 : 1;
        ctx.stroke();
      }
      ctx.restore();

      // Transform into local midsagittal head coordinates
      const pitchTilt = clamp((headPoseRef.current?.pitchDeg ?? 0) * 0.0045, -0.14, 0.14);
      const yawShift = clamp((headPoseRef.current?.yawDeg ?? 0) * 0.35, -10, 10);

      ctx.save();
      ctx.translate(cx + yawShift, cy);
      ctx.rotate(pitchTilt);
      ctx.scale(baseScale, baseScale);

      // Compute normalized articulation values (all smoothly scaled 0..1)
      const jawRad = clamp(s.jawAngle * 0.48, 0, 0.54);
      const lipOpen = clamp(4 + s.lipDiameter * 28, 3, 34);
      const lipFwd = clamp(s.lipProtrusion * 22, -2, 24);
      const velumOpen = clamp(s.velum, 0, 1);

      // Back cranium & cyber head silhouette
      ctx.beginPath();
      ctx.moveTo(-88, 128);
      ctx.bezierCurveTo(-112, 84, -124, 18, -118, -36);
      ctx.bezierCurveTo(-112, -114, -44, -158, 34, -148);
      ctx.bezierCurveTo(88, -140, 108, -96, 110, -48);
      // Nose bridge & tip
      ctx.lineTo(132, -8);
      ctx.quadraticCurveTo(139, 6, 118, 14);
      // Upper lip outer
      ctx.lineTo(116 + lipFwd * 0.5, 28);
      ctx.quadraticCurveTo(126 + lipFwd, 36, 112 + lipFwd, 44 - lipOpen * 0.25);
      // Mouth opening notch
      ctx.lineTo(100 + lipFwd * 0.4, 48 - lipOpen * 0.2);
      ctx.lineTo(100 + lipFwd * 0.4, 48 + lipOpen * 0.65);
      // Lower lip & chin rotating gently with jaw
      const jawSin = Math.sin(jawRad);
      const chinX = 104 + lipFwd * 0.3 - jawSin * 16;
      const chinY = 98 + jawSin * 38;
      ctx.quadraticCurveTo(122 + lipFwd, 54 + lipOpen * 0.72, 112 + lipFwd * 0.5, 68 + lipOpen * 0.5);
      ctx.quadraticCurveTo(118, chinY - 12, chinX, chinY);
      ctx.quadraticCurveTo(72, chinY + 20, 18, 120 + jawSin * 20);
      ctx.lineTo(14, 152);
      ctx.strokeStyle = rgba([102, 252, 241], 0.52);
      ctx.fillStyle = 'rgba(10, 18, 40, 0.74)';
      ctx.lineWidth = 2.6;
      ctx.fill();
      ctx.stroke();

      // Inner wireframe cranium grid arcs
      ctx.save();
      ctx.strokeStyle = rgba([102, 252, 241], 0.14);
      ctx.lineWidth = 1.1;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.ellipse(-28, -56, 74 - i * 16, 62 - i * 13, -0.18, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Subtle cyber eye node
      ctx.beginPath();
      ctx.moveTo(64, -36);
      ctx.lineTo(94, -32);
      ctx.lineTo(80, -24);
      ctx.closePath();
      ctx.strokeStyle = rgba(accentRgb, 0.75);
      ctx.fillStyle = rgba(accentRgb, 0.25);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Spine / Neck guide
      ctx.save();
      ctx.strokeStyle = 'rgba(156, 176, 209, 0.22)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(-72, 16);
      ctx.quadraticCurveTo(-78, 86, -68, 150);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Nasal cavity chamber
      ctx.beginPath();
      ctx.moveTo(100, 6);
      ctx.quadraticCurveTo(54, -28, -22, -26);
      ctx.quadraticCurveTo(-56, -24, -60, 16);
      ctx.lineTo(-42, 16);
      ctx.quadraticCurveTo(-24, -4, 18, -4);
      ctx.quadraticCurveTo(64, -4, 98, 14);
      ctx.closePath();
      ctx.fillStyle = rgba(accentRgb, 0.05 + velumOpen * 0.22);
      ctx.strokeStyle = rgba(accentRgb, 0.22 + velumOpen * 0.45);
      ctx.lineWidth = 1.4;
      ctx.fill();
      ctx.stroke();

      // Pharyngeal + Oral airway cavity backdrop
      ctx.beginPath();
      ctx.moveTo(-58, 16);
      ctx.lineTo(-56, 128);
      ctx.lineTo(-16, 128);
      ctx.lineTo(-12, 66);
      ctx.quadraticCurveTo(28, 70 + jawSin * 26, 98, 52 + lipOpen * 0.5);
      ctx.lineTo(98, 34 - lipOpen * 0.15);
      ctx.quadraticCurveTo(46, 12, -2, 14);
      ctx.quadraticCurveTo(-36, 16, -58, 16);
      ctx.closePath();
      ctx.fillStyle = 'rgba(3, 6, 15, 0.88)';
      ctx.strokeStyle = rgba(accentRgb, 0.34);
      ctx.lineWidth = 1.5;
      ctx.fill();
      ctx.stroke();

      // Soft palate / Velum flap
      const velumEndX = -22 - velumOpen * 16;
      const velumEndY = 34 - velumOpen * 10;
      ctx.beginPath();
      ctx.moveTo(-2, 14);
      ctx.quadraticCurveTo(-14, 18, velumEndX, velumEndY);
      ctx.strokeStyle = rgba([255, 184, 32], 0.5 + velumOpen * 0.45);
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Hard palate & alveolar ridge
      ctx.beginPath();
      ctx.moveTo(92, 30);
      ctx.quadraticCurveTo(72, 14, 24, 14);
      ctx.lineTo(-2, 14);
      ctx.strokeStyle = '#EBF4FF';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Tongue body & dorsal contour (from real tractProfile if available, else procedural)
      const profile = target.tractProfile;
      const tongueSamples = 28;
      const tonguePts: Array<[number, number]> = [];

      if (profile && profile.length >= 8) {
        const startIdx = Math.floor(profile.length * 0.12);
        const endIdx = profile.length - 1;
        const count = Math.max(2, endIdx - startIdx);
        for (let i = 0; i < tongueSamples; i++) {
          const u = i / (tongueSamples - 1);
          const pIdx = startIdx + u * count;
          const i0 = Math.floor(pIdx);
          const i1 = Math.min(endIdx, i0 + 1);
          const frac = pIdx - i0;
          const d = (profile[i0] ?? 1.5) * (1 - frac) + (profile[i1] ?? 1.5) * frac;
          // Map tract diameter (~0.4..3.8) to airway floor drop below hard palate
          const drop = clamp((d - 0.3) * 14.5, 4, 56);
          const x = -40 + u * 130;
          const palateY = 18 + Math.sin(u * Math.PI) * -4 + u * 10;
          const y = palateY + drop + jawSin * 18 * u;
          tonguePts.push([x, y]);
        }
      } else {
        // Normalized tongue peak position (0 = back pharynx, 1 = front alveolar)
        const peakU = clamp(s.tongueIndexNorm, 0, 1);
        // Normalized constriction height (0 = high/close, 1 = low/open)
        const openNorm = clamp(s.tongueDiameterNorm, 0, 1);
        for (let i = 0; i < tongueSamples; i++) {
          const u = i / (tongueSamples - 1);
          const x = -40 + u * 130;
          const gauss = Math.exp(-Math.pow((u - peakU) / 0.34, 2));
          const humpLift = (1 - openNorm) * 40 * gauss;
          const baseY = 66 + jawSin * 22 * u - humpLift + (1 - Math.sin(u * Math.PI)) * 6;
          tonguePts.push([x, clamp(baseY, 20, 88 + jawSin * 22)]);
        }
      }

      // Draw tongue filled mass
      ctx.beginPath();
      ctx.moveTo(-40, 108);
      for (let i = 0; i < tonguePts.length; i++) {
        const [x, y] = tonguePts[i];
        if (i === 0) ctx.lineTo(x, y);
        else {
          const [px, py] = tonguePts[i - 1];
          const mx = (px + x) * 0.5;
          const my = (py + y) * 0.5;
          ctx.quadraticCurveTo(px, py, mx, my);
        }
      }
      const lastPt = tonguePts[tonguePts.length - 1];
      ctx.lineTo(lastPt[0], lastPt[1] + 10);
      ctx.quadraticCurveTo(38, 92 + jawSin * 24, -14, 108);
      ctx.closePath();

      const tongueGrad = ctx.createLinearGradient(-40, 26, 92, 92);
      tongueGrad.addColorStop(0, rgba(accentRgb, 0.38));
      tongueGrad.addColorStop(0.55, rgba(accentRgb, 0.68));
      tongueGrad.addColorStop(1, rgba(accentRgb, 0.42));
      ctx.fillStyle = tongueGrad;
      ctx.fill();

      // Tongue luminous dorsal crest
      ctx.beginPath();
      for (let i = 0; i < tonguePts.length; i++) {
        const [x, y] = tonguePts[i];
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgba(accentRgb, 0.96);
      ctx.lineWidth = 2.8;
      ctx.shadowColor = rgba(accentRgb, 0.8);
      ctx.shadowBlur = 10;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Upper & lower teeth hints
      ctx.fillStyle = 'rgba(235, 244, 255, 0.82)';
      ctx.fillRect(88, 28, 7, 10);
      ctx.save();
      ctx.translate(10, 62);
      ctx.rotate(jawRad * 0.65);
      ctx.fillRect(76, -6 + lipOpen * 0.25, 7, 9);
      ctx.restore();

      // Highlighted neon lips
      ctx.strokeStyle = rgba(accentRgb, 0.92);
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      // Upper lip
      ctx.beginPath();
      ctx.moveTo(98, 34 - lipOpen * 0.12);
      ctx.quadraticCurveTo(116 + lipFwd, 30, 114 + lipFwd, 40 - lipOpen * 0.2);
      ctx.stroke();
      // Lower lip
      ctx.beginPath();
      ctx.moveTo(98, 50 + lipOpen * 0.55);
      ctx.quadraticCurveTo(116 + lipFwd, 54 + lipOpen * 0.72, 112 + lipFwd * 0.5, 62 + lipOpen * 0.5);
      ctx.stroke();

      // Articulated jaw bone wireframe
      ctx.save();
      ctx.translate(6, 54);
      ctx.rotate(jawRad * 0.7);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(14, 34);
      ctx.lineTo(86, 34);
      ctx.strokeStyle = rgba([156, 176, 209], 0.32);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = rgba([102, 252, 241], 0.7);
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Pulsing vocal folds / glottis
      const glottisPulse = s.voicing > 0.05 ? Math.sin(t * (18 + pitchNorm * 36)) : 0;
      const glottisOpen = 3 + s.voicing * (4 + ampBoost * 4) + glottisPulse * s.voicing * 2.4;
      const gy = 118;
      ctx.save();
      ctx.shadowColor = rgba(accentRgb, 0.9);
      ctx.shadowBlur = 10 + s.voicing * 10;
      ctx.strokeStyle = s.voicing > 0.05 ? rgba(accentRgb, 0.95) : 'rgba(156,176,209,0.45)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-54, gy);
      ctx.lineTo(-36 - glottisOpen * 0.6, gy);
      ctx.moveTo(-18, gy);
      ctx.lineTo(-36 + glottisOpen * 0.6, gy);
      ctx.stroke();
      ctx.restore();

      // Emission origin at lips
      const mouthOutX = 122 + lipFwd;
      const mouthOutY = 44 + lipOpen * 0.2;

      // Acoustic wave arcs emanating from lips
      const wavePower = clamp(ampBoost + s.voicing * 0.25, 0, 1);
      if (wavePower > 0.04) {
        for (let i = 0; i < 4; i++) {
          const phase = (t * (1.8 + pitchNorm * 1.4) + i * 0.25) % 1;
          const arcR = 14 + phase * (78 + wavePower * 44);
          const alpha = (1 - phase) * (0.18 + wavePower * 0.56);
          ctx.beginPath();
          ctx.arc(mouthOutX, mouthOutY, arcR, -0.58, 0.58);
          ctx.strokeStyle = rgba(accentRgb, alpha);
          ctx.lineWidth = 1.6 + (1 - phase) * 2.4 * wavePower;
          ctx.stroke();
        }
      }

      // Emit and update cosmic particles in local coords
      const particles = particlesRef.current;
      if (wavePower > 0.14 && Math.random() < wavePower * 0.65 && particles.length < 48) {
        const angle = (Math.random() - 0.5) * 0.95;
        const speed = 55 + Math.random() * 110 * (0.5 + wavePower);
        particles.push({
          x: mouthOutX + 4,
          y: mouthOutY + (Math.random() - 0.5) * lipOpen * 0.6,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          maxLife: 0.45 + Math.random() * 0.55,
          size: 1.8 + Math.random() * 2.8,
          rgb: accentRgb,
        });
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const alpha = (1 - p.life / p.maxLife) * 0.85;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - p.life / p.maxLife * 0.5), 0, Math.PI * 2);
        ctx.fillStyle = rgba(p.rgb, alpha);
        ctx.fill();
      }

      // Optional drag guide highlight inside oral cavity
      if (draggingRef.current) {
        ctx.strokeStyle = rgba([255, 255, 255], 0.35);
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(-44, 8, 138, 86);
        ctx.setLineDash([]);
      }

      ctx.restore();

      // Pointer crosshair in screen coords during manual sculpting
      if (draggingRef.current && pointerPosRef.current) {
        const { x, y } = pointerPosRef.current;
        ctx.save();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(x, y, 10, 0, Math.PI * 2);
        ctx.moveTo(x - 16, y);
        ctx.lineTo(x + 16, y);
        ctx.moveTo(x, y - 16);
        ctx.lineTo(x, y + 16);
        ctx.stroke();
        ctx.restore();
      }

      // --- Integrated Crisp Canvas HUD Badges ---
      const pad = 12;
      const vowelHex = VOWEL_HEX[target.activeVowel];

      // Top-left: Active vowel telemetry card
      ctx.save();
      ctx.fillStyle = 'rgba(7, 11, 25, 0.78)';
      ctx.strokeStyle = rgba(accentRgb, 0.5);
      ctx.lineWidth = 1;
      roundRect(ctx, pad, pad, 108, 54, 9);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = vowelHex;
      roundRect(ctx, pad, pad, 4, 54, 2);
      ctx.fill();

      ctx.font = '700 28px "Orbitron", "Space Grotesk", sans-serif';
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'middle';
      ctx.fillText(target.activeVowel, pad + 14, pad + 26);

      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = '#9CB0D1';
      ctx.fillText('VOWEL', pad + 60, pad + 18);
      ctx.fillStyle = vowelHex;
      const confPct =
        confidenceRef.current !== undefined
          ? `${Math.round(clamp(confidenceRef.current, 0, 1) * 100)}%`
          : `${Math.round(s.voicing * 100)}%`;
      ctx.fillText(confPct, pad + 60, pad + 36);
      ctx.restore();

      // Top-right: Quantized note + glottis Hz badge
      const noteW = 122;
      ctx.save();
      ctx.fillStyle = 'rgba(7, 11, 25, 0.78)';
      ctx.strokeStyle = 'rgba(102, 252, 241, 0.34)';
      ctx.lineWidth = 1;
      roundRect(ctx, width - pad - noteW, pad, noteW, 54, 9);
      ctx.fill();
      ctx.stroke();

      ctx.font = '700 22px "Orbitron", "Space Grotesk", sans-serif';
      ctx.fillStyle = '#EBF4FF';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(target.quantizedNoteName || '---', width - pad - 12, pad + 22);

      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillStyle = '#66FCF1';
      ctx.fillText(`${Math.round(s.glottisFreqHz)} Hz`, width - pad - 12, pad + 41);
      ctx.restore();

      // Bottom-center: Integrated live mini-oscilloscope
      const scopeW = Math.min(280, Math.max(150, width * 0.42));
      const scopeH = 40;
      const scopeX = (width - scopeW) * 0.5;
      const scopeY = height - pad - scopeH;

      ctx.save();
      ctx.fillStyle = 'rgba(4, 7, 18, 0.82)';
      ctx.strokeStyle = rgba(accentRgb, 0.34);
      ctx.lineWidth = 1;
      roundRect(ctx, scopeX, scopeY, scopeW, scopeH, 8);
      ctx.fill();
      ctx.stroke();

      // Center zero line
      ctx.strokeStyle = 'rgba(156, 176, 209, 0.16)';
      ctx.beginPath();
      ctx.moveTo(scopeX + 8, scopeY + scopeH * 0.5);
      ctx.lineTo(scopeX + scopeW - 8, scopeY + scopeH * 0.5);
      ctx.stroke();

      // Waveform polyline
      const wf = target.waveform;
      ctx.beginPath();
      const samples = wf && wf.length >= 8 ? wf.length : 48;
      for (let i = 0; i < samples; i++) {
        const u = i / (samples - 1);
        const x = scopeX + 8 + u * (scopeW - 16);
        let val = 0;
        if (wf && wf.length >= 8) {
          val = clamp(wf[i], -1, 1);
        } else {
          val = Math.sin(u * Math.PI * 6 + t * 14) * ampBoost * 0.55;
        }
        const y = scopeY + scopeH * 0.5 - val * (scopeH * 0.36);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgba(accentRgb, 0.92);
      ctx.lineWidth = 1.8;
      ctx.shadowColor = rgba(accentRgb, 0.55);
      ctx.shadowBlur = 6;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.restore();

      // Subtle interactive hint (placed cleanly with zero overlap against oscilloscope)
      if (onManualTractOverride && !draggingRef.current && width > 300) {
        ctx.save();
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.fillStyle = 'rgba(156, 176, 209, 0.55)';
        ctx.textBaseline = 'bottom';
        if (scopeX > pad + 188) {
          ctx.textAlign = 'left';
          ctx.fillText('DRAG ORAL CAVITY TO SCULPT', pad + 4, height - pad - 4);
        } else {
          ctx.textAlign = 'center';
          ctx.fillText('DRAG ORAL CAVITY TO SCULPT', width * 0.5, scopeY - 6);
        }
        ctx.restore();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [onManualTractOverride]);

  return (
    <div ref={hostRef} className={`cfs-canvas-host ${className}`.trim()}>
      <canvas
        ref={canvasRef}
        className={`cfs-canvas-fill cfs-puppet-canvas ${isDragging ? 'is-dragging' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={() => {
          if (draggingRef.current) endDrag();
        }}
        aria-label="Cosmic Puppet vocal tract visualization"
      />
    </div>
  );
};

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export default CosmicPuppetCanvas;
