import React, { useEffect, useRef } from 'react';
import type { VowelId, VowelOrRest } from '../../types/contracts';

export interface LatentCentroid {
  vowel: VowelId;
  z1: number;
  z2: number;
}

export interface LatentReferencePoint {
  z1: number;
  z2: number;
  vowel: VowelId;
}

export interface LatentRadarCanvasProps {
  latent4d?: readonly [number, number, number, number];
  activePoint?: { z1: number; z2: number };
  activeVowel: VowelOrRest;
  confidence?: number;
  isArticulating?: boolean;
  vowelWeights?: Record<VowelId, number>;
  centroids?: LatentCentroid[];
  referencePoints?: LatentReferencePoint[];
  trailLength?: number;
  className?: string;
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

// Default canonical 2D projection of Nandu 5-vowel latent centroids
const DEFAULT_CENTROIDS: LatentCentroid[] = [
  { vowel: 'A', z1: 0.0, z2: -1.15 },
  { vowel: 'E', z1: -1.08, z2: 0.22 },
  { vowel: 'I', z1: -0.78, z2: 1.12 },
  { vowel: 'O', z1: 1.08, z2: -0.18 },
  { vowel: 'U', z1: 0.78, z2: 1.06 },
];

function rgba(rgb: readonly [number, number, number], alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`;
}

export const LatentRadarCanvas: React.FC<LatentRadarCanvasProps> = ({
  latent4d,
  activePoint,
  activeVowel,
  confidence = 0,
  isArticulating = false,
  vowelWeights,
  centroids,
  referencePoints,
  trailLength = 42,
  className = '',
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef({ width: 280, height: 220 });
  const propsRef = useRef({
    latent4d,
    activePoint,
    activeVowel,
    confidence,
    isArticulating,
    vowelWeights,
    centroids,
    referencePoints,
    trailLength,
  });

  const smoothPosRef = useRef({ z1: 0, z2: 0 });
  const trailRef = useRef<Array<{ z1: number; z2: number; rgb: [number, number, number] }>>([]);
  const lastSampleRef = useRef(0);

  useEffect(() => {
    propsRef.current = {
      latent4d,
      activePoint,
      activeVowel,
      confidence,
      isArticulating,
      vowelWeights,
      centroids,
      referencePoints,
      trailLength,
    };
  }, [
    latent4d,
    activePoint,
    activeVowel,
    confidence,
    isArticulating,
    vowelWeights,
    centroids,
    referencePoints,
    trailLength,
  ]);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const rect = host.getBoundingClientRect();
      const width = Math.max(160, Math.floor(rect.width));
      const height = Math.max(150, Math.floor(rect.height));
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

    const render = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const t = now * 0.001;

      const { width, height } = sizeRef.current;
      const p = propsRef.current;
      const activeCentroids =
        p.centroids && p.centroids.length > 0 ? p.centroids : DEFAULT_CENTROIDS;

      // Determine live target point in (Z1, Z2)
      const targetZ1 = p.activePoint?.z1 ?? p.latent4d?.[0] ?? 0;
      const targetZ2 = p.activePoint?.z2 ?? p.latent4d?.[1] ?? 0;

      // Auto-scale radius to comfortably enclose centroids & reference cloud
      let maxExtent = 1.6;
      for (const c of activeCentroids) {
        maxExtent = Math.max(maxExtent, Math.hypot(c.z1, c.z2) * 1.25);
      }
      if (p.referencePoints && p.referencePoints.length > 0) {
        const step = Math.max(1, Math.floor(p.referencePoints.length / 80));
        for (let i = 0; i < p.referencePoints.length; i += step) {
          const rp = p.referencePoints[i];
          maxExtent = Math.max(maxExtent, Math.hypot(rp.z1, rp.z2) * 1.12);
        }
      }
      maxExtent = Math.max(1.4, Math.min(12, maxExtent));

      // Smooth active marker
      const lerp = 1 - Math.exp(-16 * dt);
      const cur = smoothPosRef.current;
      if (Number.isFinite(targetZ1) && Number.isFinite(targetZ2)) {
        cur.z1 += (targetZ1 - cur.z1) * lerp;
        cur.z2 += (targetZ2 - cur.z2) * lerp;
      }

      const activeRgb = VOWEL_RGB[p.activeVowel];

      // Sample trajectory trail at ~30Hz
      if (now - lastSampleRef.current >= 32) {
        lastSampleRef.current = now;
        trailRef.current.push({ z1: cur.z1, z2: cur.z2, rgb: activeRgb });
        const maxLen = Math.max(8, p.trailLength);
        if (trailRef.current.length > maxLen) {
          trailRef.current.splice(0, trailRef.current.length - maxLen);
        }
      }

      const cx = width * 0.5;
      const cy = height * 0.52;
      const radius = Math.min(width, height) * 0.42;
      const toScreen = (z1: number, z2: number): [number, number] => [
        cx + (z1 / maxExtent) * radius,
        cy - (z2 / maxExtent) * radius,
      ];

      // Clear background
      ctx.clearRect(0, 0, width, height);

      // Subtle dark radar disc backdrop
      const discGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius * 1.08);
      discGrad.addColorStop(0, 'rgba(13, 24, 52, 0.72)');
      discGrad.addColorStop(1, 'rgba(4, 7, 18, 0.92)');
      ctx.fillStyle = discGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      // Clip interior effects to radar disc
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.clip();

      // Soft glowing decision zones around each vowel centroid
      for (const c of activeCentroids) {
        const [sx, sy] = toScreen(c.z1, c.z2);
        const rgb = VOWEL_RGB[c.vowel];
        const w = p.vowelWeights?.[c.vowel] ?? (p.activeVowel === c.vowel ? 0.85 : 0.14);
        const zoneR = radius * (0.44 + Math.max(0, w) * 0.18);
        const grad = ctx.createRadialGradient(sx, sy, 2, sx, sy, zoneR);
        const isLocked = p.activeVowel === c.vowel && p.isArticulating;
        grad.addColorStop(0, rgba(rgb, isLocked ? 0.34 : 0.1 + w * 0.12));
        grad.addColorStop(1, rgba(rgb, 0));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(sx, sy, zoneR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Rotating faint radar sweep beam
      const sweepAngle = t * 1.15;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(sweepAngle);
      const sweepGrad = ctx.createLinearGradient(0, 0, radius, 0);
      sweepGrad.addColorStop(0, 'rgba(102, 252, 241, 0.16)');
      sweepGrad.addColorStop(1, 'rgba(102, 252, 241, 0.02)');
      ctx.fillStyle = sweepGrad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, radius, -0.32, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Polar telemetry rings
      ctx.strokeStyle = 'rgba(102, 252, 241, 0.16)';
      ctx.lineWidth = 1;
      for (const f of [0.33, 0.66, 1.0]) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius * f, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Crosshair axes
      ctx.strokeStyle = 'rgba(156, 176, 209, 0.16)';
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(cx - radius, cy);
      ctx.lineTo(cx + radius, cy);
      ctx.moveTo(cx, cy - radius);
      ctx.lineTo(cx, cy + radius);
      ctx.stroke();
      ctx.setLineDash([]);

      // Optional reference points cloud
      if (p.referencePoints && p.referencePoints.length > 0) {
        const cap = Math.min(p.referencePoints.length, 320);
        const step = Math.max(1, Math.floor(p.referencePoints.length / cap));
        for (let i = 0; i < p.referencePoints.length; i += step) {
          const rp = p.referencePoints[i];
          const [rx, ry] = toScreen(rp.z1, rp.z2);
          ctx.fillStyle = rgba(VOWEL_RGB[rp.vowel], 0.32);
          ctx.beginPath();
          ctx.arc(rx, ry, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Tether line from live point to active centroid
      if (p.activeVowel !== '---') {
        const targetCentroid = activeCentroids.find((c) => c.vowel === p.activeVowel);
        if (targetCentroid) {
          const [lx, ly] = toScreen(cur.z1, cur.z2);
          const [tx, ty] = toScreen(targetCentroid.z1, targetCentroid.z2);
          ctx.strokeStyle = rgba(activeRgb, 0.45);
          ctx.lineWidth = 1.1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(lx, ly);
          ctx.lineTo(tx, ty);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // Luminous trajectory trail
      const trail = trailRef.current;
      if (trail.length >= 2) {
        for (let i = 1; i < trail.length; i++) {
          const prev = trail[i - 1];
          const curr = trail[i];
          const u = i / (trail.length - 1);
          const [x0, y0] = toScreen(prev.z1, prev.z2);
          const [x1, y1] = toScreen(curr.z1, curr.z2);
          ctx.strokeStyle = rgba(curr.rgb, u * 0.85);
          ctx.lineWidth = 1 + u * 2.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }
      }

      // Centroid markers and labels
      for (const c of activeCentroids) {
        const [sx, sy] = toScreen(c.z1, c.z2);
        const rgb = VOWEL_RGB[c.vowel];
        const isCurrent = p.activeVowel === c.vowel;

        ctx.beginPath();
        ctx.arc(sx, sy, isCurrent ? 11 : 8, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(rgb, isCurrent ? 0.95 : 0.48);
        ctx.lineWidth = isCurrent ? 1.8 : 1.1;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = rgba(rgb, isCurrent ? 1 : 0.72);
        ctx.fill();

        ctx.font = `700 ${isCurrent ? 12 : 10}px "Orbitron", "Space Grotesk", sans-serif`;
        ctx.fillStyle = isCurrent ? '#FFFFFF' : VOWEL_HEX[c.vowel];
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(c.vowel, sx, sy - (isCurrent ? 18 : 14));
      }

      // Active live user point reticle
      const [px, py] = toScreen(cur.z1, cur.z2);
      const pulse = 1 + Math.sin(t * 7) * 0.14;
      ctx.save();
      ctx.shadowColor = rgba(activeRgb, 0.95);
      ctx.shadowBlur = 12;
      ctx.strokeStyle = rgba(activeRgb, 0.92);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, (p.isArticulating ? 9 : 6.5) * pulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(px, py, p.isArticulating ? 3.8 : 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore(); // End clip

      // Crisp outer radar ring
      ctx.strokeStyle = rgba(activeRgb, p.isArticulating ? 0.62 : 0.34);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();

      // Axis labels
      ctx.font = '600 9px "JetBrains Mono", monospace';
      ctx.fillStyle = '#667899';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('Z2+', cx, cy - radius - 2);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText('Z1+', cx + radius - 4, cy - 8);

      // Corner telemetry badge
      ctx.font = '500 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = '#9CB0D1';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`Z1 ${cur.z1.toFixed(2)}`, 8, 6);
      ctx.fillText(`Z2 ${cur.z2.toFixed(2)}`, 8, 18);

      ctx.textAlign = 'right';
      ctx.fillStyle = VOWEL_HEX[p.activeVowel];
      ctx.fillText(
        p.activeVowel === '---'
          ? 'REST'
          : `${p.activeVowel} ${Math.round(Math.max(0, Math.min(1, p.confidence)) * 100)}%`,
        width - 8,
        6,
      );

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  return (
    <div ref={hostRef} className={`cfs-canvas-host ${className}`.trim()}>
      <canvas
        ref={canvasRef}
        className="cfs-canvas-fill"
        aria-label="Nandu 4D latent space 2D radar"
      />
    </div>
  );
};

export default LatentRadarCanvas;
