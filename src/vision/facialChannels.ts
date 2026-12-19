/**
 * 5 Anatomical Facial Distances -> 6 Subject-Invariant Relative Articulation Channels
 * Exact port of Nandu's calcular_canales_relativos_invariantes &
 * calcular_norma_cinematica_ponderada, plus eyebrow lift extraction and 1-click rest calibration.
 */

import type { Vec3 } from './procrustesKabsch';

export type Channels6 = [number, number, number, number, number, number];

export interface AnatomicalDistancesMm {
  apMm: number;   // Lip opening (13-14)
  comMm: number;  // Lip corner width (61-291)
  mejMm: number;  // Cheek retraction avg (61-207, 291-427)
  malMm: number;  // Malar lift avg (61-123, 291-352)
  masMm: number;  // Masseter compression avg (61-58, 291-288)
}

export interface FacialBaselineStats {
  base_ap: number;
  base_com: number;
  base_mej: number;
  base_mal: number;
  base_mas: number;
  escala?: number;
}

export const CANON_REST_DIST_MM: readonly number[] = [
  52.06666667, // CH0: ref corner width in rest (mm)
  52.06666667, // CH1: ref corner width in rest (mm)
  52.06666667, // CH2: ref corner width in rest (mm)
  24.02434085, // CH3: ref corner-cheek dist in rest (mm)
  47.91229808, // CH4: ref corner-malar dist in rest (mm)
  34.64579414, // CH5: ref corner-masseter dist in rest (mm)
];

export const DEADBAND_RATIO_CANALES: readonly number[] = [
  0.014, // CH0: mandibular opening
  0.011, // CH1: smile traction
  0.007, // CH2: orbicular constriction/protrusion (/o/, /u/)
  0.011, // CH3: cheek retraction
  0.010, // CH4: malar lift
  0.011, // CH5: masseter compression
];

export const NORM_S_SCALES_6CH: readonly number[] = [
  12.5 / 15.0,
  5.5 / 15.0,
  3.6 / 15.0,
  1.8 / 15.0,
  1.8 / 15.0,
  2.2 / 15.0,
];

export const NORM_S_WEIGHTS_6CH: readonly number[] = [
  1.0,
  1.15,
  2.25,
  0.3,
  0.3,
  0.3,
];

function dist3(a: Vec3, b: Vec3): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Compute the 5 canonical anatomical distances in mm from Procrustes-stabilized local landmarks.
 */
export function extractAnatomicalDistancesMm(rLocalMm: Vec3[]): AnatomicalDistancesMm {
  if (rLocalMm.length <= 427) {
    return { apMm: 0, comMm: 52.0, mejMm: 24.0, malMm: 47.9, masMm: 34.6 };
  }
  const apMm = dist3(rLocalMm[13], rLocalMm[14]);
  const comMm = dist3(rLocalMm[61], rLocalMm[291]);
  const mejMm = 0.5 * (dist3(rLocalMm[61], rLocalMm[207]) + dist3(rLocalMm[291], rLocalMm[427]));
  const malMm = 0.5 * (dist3(rLocalMm[61], rLocalMm[123]) + dist3(rLocalMm[291], rLocalMm[352]));
  const masMm = 0.5 * (dist3(rLocalMm[61], rLocalMm[58]) + dist3(rLocalMm[291], rLocalMm[288]));
  return { apMm, comMm, mejMm, malMm, masMm };
}

/**
 * Estimate eyebrow lift in [0, 1] relative to eye-bridge height using MediaPipe indices:
 * Left eyebrow inner/mid (65, 105) vs left eye upper lid (159),
 * Right eyebrow inner/mid (295, 334) vs right eye upper lid (386).
 */
export function extractEyebrowLift(
  rLocalMm: Vec3[],
  baselineEyebrowMm?: number | null
): { lift01: number; rawMm: number } {
  if (rLocalMm.length <= 386) return { lift01: 0, rawMm: 0 };
  const leftDist = Math.abs(rLocalMm[105][1] - rLocalMm[159][1]);
  const rightDist = Math.abs(rLocalMm[334][1] - rLocalMm[386][1]);
  const rawMm = 0.5 * (leftDist + rightDist);
  const base = baselineEyebrowMm && baselineEyebrowMm > 1.0 ? baselineEyebrowMm : 14.5;
  const delta = rawMm - base;
  const lift01 = Math.max(0, Math.min(1, delta / 7.5));
  return { lift01, rawMm };
}

/**
 * Exact port of Nandu's calcular_canales_relativos_invariantes (scalar frame).
 */
export function computeRelativeInvariantChannels(
  dist: AnatomicalDistancesMm,
  baseline: FacialBaselineStats,
  options?: {
    applyDeadband?: boolean;
    returnCanonicalMm?: boolean;
    protrusionLabialMm?: number | null;
    canonRestDistMm?: readonly number[];
    deadbandRatio?: readonly number[];
  }
): Channels6 {
  const applyDeadband = options?.applyDeadband ?? true;
  const returnCanonicalMm = options?.returnCanonicalMm ?? true;
  const canon = options?.canonRestDistMm ?? CANON_REST_DIST_MM;
  const deadband = options?.deadbandRatio ?? DEADBAND_RATIO_CANALES;

  const refCom = Math.max(Math.abs(baseline.base_com), 25.0);
  const refMej = Math.max(Math.abs(baseline.base_mej), 10.0);
  const refMal = Math.max(Math.abs(baseline.base_mal), 20.0);
  const refMas = Math.max(Math.abs(baseline.base_mas), 15.0);

  const r0 = Math.max(0.0, dist.apMm - baseline.base_ap) / refCom;
  const comRel = (dist.comMm - baseline.base_com) / refCom;
  const r1 = Math.max(0.0, comRel);
  const protTerm =
    options?.protrusionLabialMm != null
      ? (0.55 * Math.max(0.0, options.protrusionLabialMm)) / refCom
      : 0.0;
  const r2 = Math.max(0.0, -comRel) + protTerm;
  const r3 = Math.max(0.0, -(dist.mejMm - baseline.base_mej)) / refMej;
  const r4 = Math.max(0.0, -(dist.malMm - baseline.base_mal)) / refMal;
  const r5 = Math.max(0.0, -(dist.masMm - baseline.base_mas)) / refMas;

  const raw: Channels6 = [r0, r1, r2, r3, r4, r5];
  const out: Channels6 = [0, 0, 0, 0, 0, 0];

  for (let i = 0; i < 6; i++) {
    let v = applyDeadband ? Math.max(0.0, raw[i] - deadband[i]) : raw[i];
    if (returnCanonicalMm) v *= canon[i];
    out[i] = v;
  }

  return out;
}

/**
 * Exact port of Nandu's calcular_norma_cinematica_ponderada S(t).
 * Uses enhanced CH2 weight (2.25) and scale (3.6/15) so /o/ and /u/ activate reliably.
 */
export function computeWeightedKinematicNormS(
  channels: ArrayLike<number>,
  scales: ArrayLike<number> = NORM_S_SCALES_6CH,
  weights: ArrayLike<number> = NORM_S_WEIGHTS_6CH
): number {
  let sumSq = 0.0;
  const n = Math.min(channels.length, 6);
  for (let i = 0; i < n; i++) {
    const c = Math.max(0.0, channels[i]);
    const ratio = c / scales[i];
    sumSq += weights[i] * ratio * ratio;
  }
  const sRaw = Math.sqrt(sumSq);
  if (n >= 3) {
    const c0 = Math.max(0.0, channels[0]);
    const c1 = Math.max(0.0, channels[1]);
    const c2 = Math.max(0.0, channels[2]);
    const primAct = Math.max(c0, Math.max(c2 * 2.1, c1 * 1.15));
    const activeGate = Math.max(0.0, Math.min(1.0, (primAct - 0.45) / 0.85));
    return sRaw * activeGate;
  }
  return sRaw;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? 0.5 * (sorted[mid - 1] + sorted[mid]) : sorted[mid];
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const frac = idx - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

/**
 * Stateful rest calibrator + EMA channel smoother matching Nandu's WebcamAudioLiveThread.
 */
export class FacialChannelExtractor {
  public baseline: FacialBaselineStats | null = null;
  public baselineEyebrowMm: number | null = null;
  public calibrated = false;
  public calibrating = true;

  private calibFrames: AnatomicalDistancesMm[] = [];
  private calibEyebrowFrames: number[] = [];
  private calibTargetFrames: number;
  private distEma: AnatomicalDistancesMm | null = null;
  private chEma: Channels6 = [0, 0, 0, 0, 0, 0];

  constructor(calibTargetFrames = 30) {
    this.calibTargetFrames = calibTargetFrames;
  }

  /** Trigger a fresh rest calibration (collects next ~1s of neutral frames). */
  public calibrateRest(immediateSamples?: AnatomicalDistancesMm[]): void {
    this.calibFrames = [];
    this.calibEyebrowFrames = [];
    this.distEma = null;
    this.chEma = [0, 0, 0, 0, 0, 0];
    this.baseline = null;
    this.calibrated = false;
    this.calibrating = true;

    if (immediateSamples && immediateSamples.length > 0) {
      this.finalizeCalibration(immediateSamples);
    }
  }

  private finalizeCalibration(samples: AnatomicalDistancesMm[], escala?: number): void {
    const aps = samples.map((s) => s.apMm);
    const coms = samples.map((s) => s.comMm);
    const mejs = samples.map((s) => s.mejMm);
    const mals = samples.map((s) => s.malMm);
    const mass = samples.map((s) => s.masMm);
    this.baseline = {
      base_ap: percentile(aps, 15),
      base_com: median(coms),
      base_mej: median(mejs),
      base_mal: median(mals),
      base_mas: median(mass),
      escala,
    };
    if (this.calibEyebrowFrames.length > 0) {
      this.baselineEyebrowMm = median(this.calibEyebrowFrames);
    }
    this.calibrating = false;
    this.calibrated = true;
  }

  public update(
    rawDist: AnatomicalDistancesMm,
    options?: {
      escala?: number;
      protrusionLabialMm?: number | null;
      eyebrowRawMm?: number;
    }
  ): { channels6: Channels6; kinematicNormS: number; jawOpen: number; smileWidth: number; lipRoundness: number; eyebrowLift: number; calibrated: boolean } {
    // Causal EMA (alpha = 0.72) matching Nandu
    if (!this.distEma) {
      this.distEma = { ...rawDist };
    } else {
      this.distEma = {
        apMm: 0.72 * rawDist.apMm + 0.28 * this.distEma.apMm,
        comMm: 0.72 * rawDist.comMm + 0.28 * this.distEma.comMm,
        mejMm: 0.72 * rawDist.mejMm + 0.28 * this.distEma.mejMm,
        malMm: 0.72 * rawDist.malMm + 0.28 * this.distEma.malMm,
        masMm: 0.72 * rawDist.masMm + 0.28 * this.distEma.masMm,
      };
    }

    if (this.calibrating) {
      this.calibFrames.push({ ...this.distEma });
      if (options?.eyebrowRawMm !== undefined) {
        this.calibEyebrowFrames.push(options.eyebrowRawMm);
      }
      if (this.calibFrames.length >= this.calibTargetFrames) {
        this.finalizeCalibration(this.calibFrames, options?.escala);
      }
      return {
        channels6: [0, 0, 0, 0, 0, 0],
        kinematicNormS: 0,
        jawOpen: 0,
        smileWidth: 0,
        lipRoundness: 0,
        eyebrowLift: 0,
        calibrated: false,
      };
    }

    if (!this.baseline) {
      return {
        channels6: [0, 0, 0, 0, 0, 0],
        kinematicNormS: 0,
        jawOpen: 0,
        smileWidth: 0,
        lipRoundness: 0,
        eyebrowLift: 0,
        calibrated: false,
      };
    }

    // Gently adapt baseline when clearly at rest so slow camera-distance / head-tilt drift
    // does not cause stuck phantom CH2 / /U/ activations.
    if (
      this.distEma.apMm <= this.baseline.base_ap + 1.8 &&
      Math.abs(this.distEma.comMm - this.baseline.base_com) <= 2.2
    ) {
      this.baseline.base_ap = 0.985 * this.baseline.base_ap + 0.015 * this.distEma.apMm;
      this.baseline.base_com = 0.985 * this.baseline.base_com + 0.015 * this.distEma.comMm;
      this.baseline.base_mej = 0.985 * this.baseline.base_mej + 0.015 * this.distEma.mejMm;
      this.baseline.base_mal = 0.985 * this.baseline.base_mal + 0.015 * this.distEma.malMm;
      this.baseline.base_mas = 0.985 * this.baseline.base_mas + 0.015 * this.distEma.masMm;
    }

    // Dampen noisy monocular 3D lip protrusion with a 1.2 mm noise floor
    const rawProt = options?.protrusionLabialMm ?? 0;
    const dampedProt = rawProt > 1.2 ? rawProt - 1.2 : 0;

    const cRaw = computeRelativeInvariantChannels(this.distEma, this.baseline, {
      applyDeadband: true,
      returnCanonicalMm: true,
      protrusionLabialMm: dampedProt,
    });

    for (let i = 0; i < 6; i++) {
      const smoothed = 0.65 * cRaw[i] + 0.35 * this.chEma[i];
      this.chEma[i] = smoothed < 0.15 ? 0.0 : smoothed;
    }

    const channels6: Channels6 = [
      this.chEma[0],
      this.chEma[1],
      this.chEma[2],
      this.chEma[3],
      this.chEma[4],
      this.chEma[5],
    ];

    const kinematicNormS = computeWeightedKinematicNormS(channels6);
    const jawOpen = Math.max(0, Math.min(1, channels6[0] / 14.0));
    const smileWidth = Math.max(0, Math.min(1, channels6[1] / 7.5));
    const lipRoundness = Math.max(0, Math.min(1, channels6[2] / 4.8));
    const baseBrow = this.baselineEyebrowMm ?? 14.5;
    const eyebrowLift =
      options?.eyebrowRawMm !== undefined
        ? Math.max(0, Math.min(1, (options.eyebrowRawMm - baseBrow) / 7.5))
        : 0;

    return {
      channels6,
      kinematicNormS,
      jawOpen,
      smileWidth,
      lipRoundness,
      eyebrowLift,
      calibrated: true,
    };
  }
}
