/**
 * GeoSupConvOrthoNet 4D Decoder — Exact TypeScript Port of Nandu's RealtimeDecoderEngine
 *
 * Implements:
 *   1. alignWindowToKinematicPeak (centers S(t) peak/centroid at sample 12)
 *   2. preprocessWindowAntiBiasI (feature_version >= 2 gain boost)
 *   3. buildMultiscaleFeatures (1D conv mode='nearest', v3 stats, Isomap projection)
 *   4. Z = (F - mu) @ W_enc, gate gain scaling
 *   5. Mahalanobis softmax + /E/ vs /I/ biomechanical tie-breaker
 *   6. Continuous streaming mode (25-sample ring buffer inferring at 30-60 Hz with EMA smoothing)
 */

import type { VowelId, VowelOrRest } from '../types/contracts';
import {
  computeWeightedKinematicNormS,
  NORM_S_SCALES_6CH,
  NORM_S_WEIGHTS_6CH,
  type Channels6,
} from './facialChannels';

export const VOWELS: readonly VowelId[] = ['A', 'E', 'I', 'O', 'U'] as const;

export interface TensorSpec {
  offset: number;
  length: number;
  shape: number[];
  dtype: 'float32' | 'float64';
}

export interface GeoSupModelMetadata {
  version: string;
  modelName: string;
  featureVersion: number;
  latentDim: number;
  nChannels: number;
  targetLen: number;
  kIso: number;
  nAnchor: number;
  featDim: number;
  isoDim: number;
  uBajo: number;
  uAlto: number;
  vowels: VowelId[];
  clusterToVocal: Record<string, number>;
  baselineStats: Record<string, number>;
  canonRestDistMm: number[];
  deadbandRatioCanales: number[];
  sScales: number[];
  sWeights: number[];
  shiftHybridMs: number;
  shiftCentroidMs: number;
  shiftCfd55Ms: number;
  shiftOnsetMs: number;
  weightsFile: string;
  weightsBytes: number;
  tensors: Record<string, TensorSpec>;
}

export interface ReferenceProjectionPoint {
  z1: number;
  z2: number;
  z3: number;
  z4: number;
  vowel: VowelId;
}

export interface ReferenceCentroid {
  vowel: VowelId;
  z1: number;
  z2: number;
  z3: number;
  z4: number;
}

export interface ReferenceProjectionsData {
  modelName: string;
  count: number;
  centroids: ReferenceCentroid[];
  points: ReferenceProjectionPoint[];
}

export interface DecodedWindowResult {
  pred: number; // 0..4 (or -1 if rest when returnRest=true)
  topVowel: VowelOrRest;
  probs: [number, number, number, number, number];
  vowels: Record<VowelId, number>;
  confidence: number;
  latent4d: [number, number, number, number];
  peakS: number;
  isArticulating: boolean;
}

function getTypedArrayView(
  buffer: ArrayBuffer,
  spec: TensorSpec
): Float32Array | Float64Array {
  if (spec.dtype === 'float32') {
    return new Float32Array(buffer, spec.offset, spec.length);
  }
  return new Float64Array(buffer, spec.offset, spec.length);
}

/**
 * Exact equivalent of numpy.percentile(..., q, interpolation='linear')
 */
function percentileLinear(arr: ArrayLike<number>, start: number, len: number, q: number): number {
  const tmp = new Float64Array(len);
  for (let i = 0; i < len; i++) tmp[i] = arr[start + i];
  tmp.sort();
  if (len === 1) return tmp[0];
  const idx = (q / 100.0) * (len - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return tmp[lo];
  const frac = idx - lo;
  return tmp[lo] * (1.0 - frac) + tmp[hi] * frac;
}

/**
 * Exact equivalent of numpy.interp(x, [0..T-1], y, left=y[0], right=y[T-1])
 */
function interpLinearUnitGrid(srcIdx: number, y: ArrayLike<number>, yOffset: number, T: number): number {
  if (srcIdx <= 0) return y[yOffset];
  if (srcIdx >= T - 1) return y[yOffset + T - 1];
  const i0 = Math.floor(srcIdx);
  const frac = srcIdx - i0;
  return y[yOffset + i0] * (1.0 - frac) + y[yOffset + i0 + 1] * frac;
}

/**
 * Exact equivalent of scipy.ndimage.convolve1d(x, [k0, k1, k2], axis=-1, mode='nearest').
 * Note: scipy's convolve1d flips the kernel (true convolution, not correlation):
 *   out[t] = k[0]*x[t+1] + k[1]*x[t] + k[2]*x[t-1]
 */
function convolve1dNearest3(
  src: Float64Array,
  offset: number,
  T: number,
  k0: number,
  k1: number,
  k2: number,
  dst: Float64Array,
  dstOffset: number,
  scale = 1.0
): void {
  for (let t = 0; t < T; t++) {
    const tPrev = t > 0 ? t - 1 : 0;
    const tNext = t < T - 1 ? t + 1 : T - 1;
    // scipy convolve1d reverses the kernel weights:
    // y[t] = k2 * x[t-1] + k1 * x[t] + k0 * x[t+1]
    const v = k2 * src[offset + tPrev] + k1 * src[offset + t] + k0 * src[offset + tNext];
    dst[dstOffset + t] = v * scale;
  }
}

export class GeoSupDecoder {
  public readonly meta: GeoSupModelMetadata;
  public readonly latentDim: number;
  public readonly featureVersion: number;
  public readonly nChannels: number;
  public readonly targetLen: number;
  public readonly kIso: number;
  public readonly nAnchor: number;
  public readonly featDim: number;
  public readonly isoDim: number;

  public uBajo: number;
  public uAlto: number;

  public readonly sScales: Float64Array;
  public readonly sWeights: Float64Array;

  private readonly xAnchor: Float32Array;
  private readonly dGeo: Float32Array;
  private readonly colRowMean: Float64Array;
  private readonly grandMean: number;
  private readonly projVecs: Float64Array;
  private readonly chMean: Float64Array;
  private readonly chStd: Float64Array;
  private readonly mu: Float64Array;
  private readonly wEnc: Float64Array;
  private readonly gmmMeans: Float64Array;
  private readonly invPooledCov: Float64Array;
  public readonly pooledCov: Float64Array;

  // Reusable scratch buffers to keep 60Hz streaming allocation-free
  private readonly xPosBuf: Float64Array;
  private readonly xProcBuf: Float64Array;
  private readonly xAlignedBuf: Float64Array;
  private readonly xNormBuf: Float64Array;
  private readonly posBuf: Float64Array;
  private readonly velBuf: Float64Array;
  private readonly accBuf: Float64Array;
  private readonly featBuf: Float64Array;
  private readonly dQBuf: Float64Array;
  private readonly idxSortedBuf: Int32Array;
  private readonly topKIdxBuf: Int32Array;
  private readonly dGeoQBuf: Float64Array;
  private readonly bQBuf: Float64Array;

  // Continuous streaming ring buffer (6 x 25)
  private readonly ringBuf: Float64Array;
  private ringFilled = false;
  private streamActive = false;
  private streamProbsEma: [number, number, number, number, number] = [0.2, 0.2, 0.2, 0.2, 0.2];
  private streamLatentEma: [number, number, number, number] = [0, 0, 0, 0];
  private streamAlpha = 0.42;
  private ringLastPushMs = 0;

  // Reusable scratch buffers for peak alignment (zero per-frame alloc)
  private readonly alignSiBuf: Float64Array;

  constructor(meta: GeoSupModelMetadata, weightsBuffer: ArrayBuffer) {
    this.meta = meta;
    this.latentDim = meta.latentDim;
    this.featureVersion = meta.featureVersion;
    this.nChannels = meta.nChannels;
    this.targetLen = meta.targetLen;
    this.kIso = meta.kIso;
    this.nAnchor = meta.nAnchor;
    this.featDim = meta.featDim;
    this.isoDim = meta.isoDim;
    this.uBajo = meta.uBajo;
    this.uAlto = meta.uAlto;

    this.sScales = Float64Array.from(meta.sScales ?? NORM_S_SCALES_6CH);
    this.sWeights = Float64Array.from(meta.sWeights ?? NORM_S_WEIGHTS_6CH);

    const t = meta.tensors;
    this.xAnchor = getTypedArrayView(weightsBuffer, t.X_anchor) as Float32Array;
    this.dGeo = getTypedArrayView(weightsBuffer, t.D_geo) as Float32Array;
    this.colRowMean = getTypedArrayView(weightsBuffer, t.col_RowMean) as Float64Array;
    this.grandMean = (getTypedArrayView(weightsBuffer, t.grand_mean) as Float64Array)[0];
    this.projVecs = getTypedArrayView(weightsBuffer, t.proj_vecs) as Float64Array;
    this.chMean = getTypedArrayView(weightsBuffer, t.ch_mean) as Float64Array;
    this.chStd = getTypedArrayView(weightsBuffer, t.ch_std) as Float64Array;
    this.mu = getTypedArrayView(weightsBuffer, t.mu) as Float64Array;
    this.wEnc = getTypedArrayView(weightsBuffer, t.W_enc) as Float64Array;
    this.gmmMeans = getTypedArrayView(weightsBuffer, t.gmm_means) as Float64Array;
    this.invPooledCov = getTypedArrayView(weightsBuffer, t.inv_pooled_cov) as Float64Array;
    this.pooledCov = getTypedArrayView(weightsBuffer, t.pooled_cov) as Float64Array;

    const size = this.nChannels * this.targetLen;
    this.xPosBuf = new Float64Array(size);
    this.xProcBuf = new Float64Array(size);
    this.xAlignedBuf = new Float64Array(size);
    this.xNormBuf = new Float64Array(size);
    this.posBuf = new Float64Array(size);
    this.velBuf = new Float64Array(size);
    this.accBuf = new Float64Array(size);
    this.featBuf = new Float64Array(this.featDim);
    this.dQBuf = new Float64Array(this.nAnchor);
    this.idxSortedBuf = new Int32Array(this.nAnchor);
    this.topKIdxBuf = new Int32Array(this.kIso);
    this.dGeoQBuf = new Float64Array(this.nAnchor);
    this.bQBuf = new Float64Array(this.nAnchor);
    this.ringBuf = new Float64Array(size);
    this.alignSiBuf = new Float64Array(this.targetLen);
  }

  /**
   * Load model metadata + binary weights using relative base URL safe for GitHub Pages.
   */
  public static async load(baseUrl?: string): Promise<GeoSupDecoder> {
    const rawBase = baseUrl ?? (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL ? import.meta.env.BASE_URL : './');
    const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
    const metaUrl = `${normalizedBase}models/geosup_conv_ortho_4d.json`;
    const metaRes = await fetch(metaUrl);
    if (!metaRes.ok) {
      throw new Error(`Failed to fetch Nandu model metadata (${metaRes.status}): ${metaUrl}`);
    }
    const meta = (await metaRes.json()) as GeoSupModelMetadata;
    const binUrl = `${normalizedBase}models/${meta.weightsFile}`;
    const binRes = await fetch(binUrl);
    if (!binRes.ok) {
      throw new Error(`Failed to fetch Nandu model weights (${binRes.status}): ${binUrl}`);
    }
    const buf = await binRes.arrayBuffer();
    return new GeoSupDecoder(meta, buf);
  }

  public static async loadReferenceProjections(baseUrl?: string): Promise<ReferenceProjectionsData> {
    const rawBase = baseUrl ?? (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL ? import.meta.env.BASE_URL : './');
    const normalizedBase = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
    const url = `${normalizedBase}models/reference_projections_4d.json`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch reference projections (${res.status}): ${url}`);
    }
    return (await res.json()) as ReferenceProjectionsData;
  }

  public getCentroids(): ReferenceCentroid[] {
    const out: ReferenceCentroid[] = [];
    for (let i = 0; i < 5; i++) {
      out.push({
        vowel: VOWELS[i],
        z1: this.gmmMeans[i * this.latentDim + 0],
        z2: this.gmmMeans[i * this.latentDim + 1],
        z3: this.latentDim > 2 ? this.gmmMeans[i * this.latentDim + 2] : 0,
        z4: this.latentDim > 3 ? this.gmmMeans[i * this.latentDim + 3] : 0,
      });
    }
    return out;
  }

  public resetStream(): void {
    this.ringBuf.fill(0);
    this.ringFilled = false;
    this.streamActive = false;
    this.streamProbsEma = [0.2, 0.2, 0.2, 0.2, 0.2];
    this.streamLatentEma = [0, 0, 0, 0];
    this.ringLastPushMs = 0;
  }

  /**
   * Align a (6, 25) window so the S(t) peak/centroid is centered at sample 12.
   */
  public alignWindowToKinematicPeak(xIn: ArrayLike<number>, out: Float64Array): void {
    const C = this.nChannels;
    const T = this.targetLen;

    let pkVal = 0.0;
    let iPk = 0;
    const si = this.alignSiBuf;
    for (let t = 0; t < T; t++) {
      let sumSq = 0.0;
      for (let c = 0; c < C; c++) {
        const wPos = Math.max(0.0, xIn[c * T + t]);
        const r = wPos / this.sScales[c];
        sumSq += this.sWeights[c] * r * r;
      }
      const val = Math.sqrt(sumSq);
      si[t] = val;
      if (val > pkVal) {
        pkVal = val;
        iPk = t;
      }
    }

    if (pkVal > 0.5) {
      const th = 0.45 * pkVal;
      let wSum = 0.0;
      let tWSum = 0.0;
      for (let t = 0; t < T; t++) {
        const d = Math.max(0.0, si[t] - th);
        const w = d * d;
        wSum += w;
        tWSum += t * w;
      }
      const iCen = tWSum / (wSum + 1e-8);
      const centerIdx = 0.5 * iPk + 0.5 * iCen;
      let shift = centerIdx - 12.0;
      if (shift < -8.5) shift = -8.5;
      if (shift > 8.5) shift = 8.5;

      for (let c = 0; c < C; c++) {
        const off = c * T;
        for (let t = 0; t < T; t++) {
          out[off + t] = interpLinearUnitGrid(t + shift, xIn, off, T);
        }
      }
    } else {
      for (let i = 0; i < C * T; i++) {
        out[i] = xIn[i];
      }
    }
  }

  /**
   * Exact port of RealtimeDecoderEngine._preprocess_window_anti_bias_i (feature_version >= 2).
   */
  public preprocessWindowAntiBiasI(xIn: ArrayLike<number>, out: Float64Array): number {
    const C = this.nChannels;
    const T = this.targetLen;

    let pkS0 = 0.0;
    for (let t = 0; t < T; t++) {
      let sumSq = 0.0;
      for (let c = 0; c < C; c++) {
        const v = Math.max(0.0, xIn[c * T + t]);
        this.xPosBuf[c * T + t] = v;
        const r = v / this.sScales[c];
        sumSq += this.sWeights[c] * r * r;
      }
      const sVal = Math.sqrt(sumSq);
      if (sVal > pkS0) pkS0 = sVal;
    }

    let gain = 1.0;
    if (pkS0 >= 4.2 && pkS0 < 12.0) {
      gain = Math.max(1.0, Math.min(2.15, 14.5 / Math.max(pkS0, 4.2)));
    }

    for (let i = 0; i < C * T; i++) {
      out[i] = this.xPosBuf[i] * gain;
    }
    return pkS0;
  }

  /**
   * Exact port of GeoSupConvOrthoNet.build_multiscale_features_np for single window (feature_version=3).
   */
  public buildMultiscaleFeatures(xProc: Float64Array): Float64Array {
    const C = this.nChannels;
    const T = this.targetLen;

    // 1. Align window to kinematic peak
    this.alignWindowToKinematicPeak(xProc, this.xAlignedBuf);

    // 2. Channel z-normalization
    for (let c = 0; c < C; c++) {
      const m = this.chMean[c];
      const s = this.chStd[c];
      const off = c * T;
      for (let t = 0; t < T; t++) {
        this.xNormBuf[off + t] = (this.xAlignedBuf[off + t] - m) / s;
      }
    }

    // 3. 1D depthwise convolutions (mode='nearest')
    for (let c = 0; c < C; c++) {
      const off = c * T;
      convolve1dNearest3(this.xNormBuf, off, T, 0.2, 0.6, 0.2, this.posBuf, off, 1.0);
      convolve1dNearest3(this.xNormBuf, off, T, -0.5, 0.0, 0.5, this.velBuf, off, 2.2);
      convolve1dNearest3(this.xNormBuf, off, T, 0.25, -0.5, 0.25, this.accBuf, off, 2.8);
    }

    // 4. Assemble feature vector in exact Python hstack order
    const f = this.featBuf;
    let cursor = 0;

    // pos (150), vel (150), acc (150)
    f.set(this.posBuf, cursor);
    cursor += C * T;
    f.set(this.velBuf, cursor);
    cursor += C * T;
    f.set(this.accBuf, cursor);
    cursor += C * T;

    // c_max*2.5, c_p90*2.5, c_mean*2.5, c_energy*2.5, c_vel_pk*1.5
    const cMax = new Float64Array(C);
    const cP90 = new Float64Array(C);
    const cMean = new Float64Array(C);
    const cEnergy = new Float64Array(C);
    const cVelPk = new Float64Array(C);

    for (let c = 0; c < C; c++) {
      const off = c * T;
      let mx = -Infinity;
      for (let t = 0; t < T; t++) {
        const v = this.posBuf[off + t];
        if (v > mx) mx = v;
      }
      cMax[c] = mx;
      cP90[c] = percentileLinear(this.posBuf, off, T, 90);

      let sm = 0.0;
      for (let t = 5; t < 20; t++) sm += this.posBuf[off + t];
      cMean[c] = sm / 15.0;

      let sq = 0.0;
      for (let t = 4; t < 21; t++) {
        const v = this.posBuf[off + t];
        sq += v * v;
      }
      cEnergy[c] = Math.sqrt(sq / 17.0);

      let vmx = 0.0;
      for (let t = 2; t < 22; t++) {
        const av = Math.abs(this.velBuf[off + t]);
        if (av > vmx) vmx = av;
      }
      cVelPk[c] = vmx;
    }

    for (let c = 0; c < C; c++) f[cursor++] = cMax[c] * 2.5;
    for (let c = 0; c < C; c++) f[cursor++] = cP90[c] * 2.5;
    for (let c = 0; c < C; c++) f[cursor++] = cMean[c] * 2.5;
    for (let c = 0; c < C; c++) f[cursor++] = cEnergy[c] * 2.5;
    for (let c = 0; c < C; c++) f[cursor++] = cVelPk[c] * 1.5;

    // v3 features: exc_core*2.4, mean_core*2.4, delta_onset*1.8, vel_attack*1.6
    const excCore = new Float64Array(C);
    const meanCore = new Float64Array(C);
    const deltaOnset = new Float64Array(C);
    const velAttack = new Float64Array(C);

    for (let c = 0; c < C; c++) {
      const off = c * T;
      const p25Start = percentileLinear(this.posBuf, off, 5, 25);
      const p25End = percentileLinear(this.posBuf, off + 20, 5, 25);
      const edgeBase = 0.5 * (p25Start + p25End);

      let onsetSum = 0.0;
      for (let t = 0; t < 5; t++) onsetSum += this.posBuf[off + t];
      const onsetBase = onsetSum / 5.0;

      let mxCore = -Infinity;
      for (let t = 6; t < 19; t++) {
        const v = this.posBuf[off + t];
        if (v > mxCore) mxCore = v;
      }
      excCore[c] = mxCore - edgeBase;

      let mCoreSum = 0.0;
      for (let t = 7; t < 18; t++) mCoreSum += this.posBuf[off + t];
      meanCore[c] = mCoreSum / 11.0 - edgeBase;

      let dOnSum = 0.0;
      for (let t = 8; t < 17; t++) dOnSum += this.posBuf[off + t];
      deltaOnset[c] = dOnSum / 9.0 - onsetBase;

      let v1 = 0.0;
      for (let t = 5; t < 12; t++) v1 += this.velBuf[off + t];
      let v2 = 0.0;
      for (let t = 14; t < 21; t++) v2 += this.velBuf[off + t];
      velAttack[c] = v1 / 7.0 - v2 / 7.0;
    }

    for (let c = 0; c < C; c++) f[cursor++] = excCore[c] * 2.4;
    for (let c = 0; c < C; c++) f[cursor++] = meanCore[c] * 2.4;
    for (let c = 0; c < C; c++) f[cursor++] = deltaOnset[c] * 1.8;
    for (let c = 0; c < C; c++) f[cursor++] = velAttack[c] * 1.6;

    // r_10, r_20, r_21 from mean(max(0, X_3d[:, :, 7:18]), axis=2)
    const rc = new Float64Array(C);
    for (let c = 0; c < C; c++) {
      const off = c * T;
      let sm = 0.0;
      for (let t = 7; t < 18; t++) sm += Math.max(0.0, this.xAlignedBuf[off + t]);
      rc[c] = sm / 11.0;
    }
    const r10 = rc[1] / (rc[0] + 1.2);
    const r20 = rc[2] / (rc[0] + 1.2);
    const r21 = (rc[2] - rc[1]) / (rc[1] + rc[2] + 1.0);
    f[cursor++] = r10 * 2.5;
    f[cursor++] = r20 * 2.8;
    f[cursor++] = r21 * 3.2;

    // sup_ratios (from raw_core = max(0, X_3d[:, :, 5:20]))
    const chPeakCore = new Float64Array(C);
    const chMeanCore = new Float64Array(C);
    let maxPeakCore = 0.0;
    let maxMeanCore = 0.0;
    for (let c = 0; c < C; c++) {
      const off = c * T;
      let mx = 0.0;
      for (let t = 5; t < 20; t++) {
        const v = Math.max(0.0, this.xAlignedBuf[off + t]);
        if (v > mx) mx = v;
      }
      chPeakCore[c] = mx;
      if (mx > maxPeakCore) maxPeakCore = mx;

      // raw_core[:, :, 2:13] corresponds to original t in [7, 18)
      let sm = 0.0;
      for (let t = 7; t < 18; t++) {
        sm += Math.max(0.0, this.xAlignedBuf[off + t]);
      }
      const mc = sm / 11.0;
      chMeanCore[c] = mc;
      if (mc > maxMeanCore) maxMeanCore = mc;
    }
    const supCore = maxPeakCore + 0.35;
    const supMeanCore = maxMeanCore + 0.35;
    for (let c = 0; c < C; c++) f[cursor++] = (chPeakCore[c] / supCore) * 3.5;
    for (let c = 0; c < C; c++) f[cursor++] = (chMeanCore[c] / supMeanCore) * 2.5;

    // Isomap out-of-sample projection (iso_w = 0.25)
    const Na = this.nAnchor;
    const D = C * T; // 150
    for (let a = 0; a < Na; a++) {
      const aOff = a * D;
      let sumSq = 0.0;
      for (let j = 0; j < D; j++) {
        const diff = this.xAlignedBuf[j] - this.xAnchor[aOff + j];
        sumSq += diff * diff;
      }
      this.dQBuf[a] = Math.sqrt(sumSq);
      this.idxSortedBuf[a] = a;
    }

    // Find kIso smallest distances via partial selection (fast, zero alloc)
    const kIso = this.kIso;
    for (let k = 0; k < kIso; k++) {
      let minPos = k;
      let minVal = this.dQBuf[this.idxSortedBuf[k]];
      for (let j = k + 1; j < Na; j++) {
        const v = this.dQBuf[this.idxSortedBuf[j]];
        if (v < minVal) {
          minVal = v;
          minPos = j;
        }
      }
      const tmp = this.idxSortedBuf[k];
      this.idxSortedBuf[k] = this.idxSortedBuf[minPos];
      this.idxSortedBuf[minPos] = tmp;
      this.topKIdxBuf[k] = this.idxSortedBuf[k];
    }

    // Geodesic distance D_geo_q[a] = min_{k in topK} (D_q[k] + D_geo[k, a])
    let qSumSq = 0.0;
    for (let a = 0; a < Na; a++) {
      let best = Infinity;
      for (let k = 0; k < kIso; k++) {
        const idxK = this.topKIdxBuf[k];
        const cand = this.dQBuf[idxK] + this.dGeo[idxK * Na + a];
        if (cand < best) best = cand;
      }
      const d2 = best * best;
      this.dGeoQBuf[a] = d2;
      qSumSq += d2;
    }
    const qMean = qSumSq / Na;
    for (let a = 0; a < Na; a++) {
      this.bQBuf[a] = -0.5 * (this.dGeoQBuf[a] - qMean - this.colRowMean[a] + this.grandMean);
    }

    // z_iso = B_q @ proj_vecs (isoDim = 10), weighted by iso_w = 0.25
    const isoDim = this.isoDim;
    const isoW = 0.25;
    for (let d = 0; d < isoDim; d++) {
      let acc = 0.0;
      for (let a = 0; a < Na; a++) {
        acc += this.bQBuf[a] * this.projVecs[a * isoDim + d];
      }
      f[cursor++] = acc * isoW;
    }

    return f;
  }

  /**
   * Exact port of RealtimeDecoderEngine.encode_and_predict_window for a single 150-element window (6x25 row-major).
   */
  public encodeAndPredictWindow(x150: ArrayLike<number>, returnRest = false): DecodedWindowResult {
    const T = this.targetLen;
    const L = this.latentDim;

    const peakS = this.preprocessWindowAntiBiasI(x150, this.xProcBuf);
    const feat = this.buildMultiscaleFeatures(this.xProcBuf);

    // Z = (F - mu) @ W_enc
    const z: [number, number, number, number] = [0, 0, 0, 0];
    const gateGain = Math.max(0.0, Math.min(1.0, (peakS - 3.0) / 4.2));
    for (let d = 0; d < L; d++) {
      let acc = 0.0;
      for (let j = 0; j < this.featDim; j++) {
        acc += (feat[j] - this.mu[j]) * this.wEnc[j * L + d];
      }
      z[d] = acc * gateGain;
    }

    // Mahalanobis scores
    const scores = new Float64Array(5);
    let maxScore = -Infinity;
    for (let c = 0; c < 5; c++) {
      const mOff = c * L;
      const d0 = z[0] - this.gmmMeans[mOff + 0];
      const d1 = z[1] - this.gmmMeans[mOff + 1];
      const d2 = L > 2 ? z[2] - this.gmmMeans[mOff + 2] : 0;
      const d3 = L > 3 ? z[3] - this.gmmMeans[mOff + 3] : 0;
      const diff = [d0, d1, d2, d3];

      let quad = 0.0;
      for (let i = 0; i < L; i++) {
        let rowDot = 0.0;
        for (let j = 0; j < L; j++) {
          rowDot += diff[j] * this.invPooledCov[j * L + i];
        }
        quad += rowDot * diff[i];
      }
      const s = -0.5 * quad;
      scores[c] = s;
      if (s > maxScore) maxScore = s;
    }

    // Softmax
    const probs: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    let sumExp = 0.0;
    for (let c = 0; c < 5; c++) {
      const e = Math.exp(scores[c] - maxScore);
      probs[c] = e;
      sumExp += e;
    }
    for (let c = 0; c < 5; c++) {
      probs[c] /= sumExp;
    }

    // Biomechanical tie-breaker for /E/ (index 1) vs /I/ (index 2)
    let ch0Max = -Infinity;
    let ch2Max = -Infinity;
    for (let t = 0; t < T; t++) {
      if (x150[t] > ch0Max) ch0Max = x150[t];
      const v2 = x150[2 * T + t];
      if (v2 > ch2Max) ch2Max = v2;
    }
    const pE = probs[1];
    const pI = probs[2];
    if (ch0Max >= 4.0 && ch2Max <= 2.0 && pE >= 0.2 && pI > pE && pI - pE <= 0.4) {
      probs[1] = pI + 0.05;
      probs[2] = pE - 0.05;
      const sum2 = probs[0] + probs[1] + probs[2] + probs[3] + probs[4];
      for (let c = 0; c < 5; c++) probs[c] /= sum2;
    }

    let bestIdx = 0;
    let bestProb = probs[0];
    for (let c = 1; c < 5; c++) {
      if (probs[c] > bestProb) {
        bestProb = probs[c];
        bestIdx = c;
      }
    }

    const restThresh = Math.max(4.2, this.uBajo * 0.85);
    const isRest = peakS < restThresh;
    const pred = returnRest && isRest ? -1 : bestIdx;
    const topVowel: VowelOrRest = pred < 0 ? '---' : VOWELS[pred];

    return {
      pred,
      topVowel,
      probs,
      vowels: {
        A: probs[0],
        E: probs[1],
        I: probs[2],
        O: probs[3],
        U: probs[4],
      },
      confidence: probs[bestIdx],
      latent4d: z,
      peakS,
      isArticulating: !isRest,
    };
  }

  /**
   * Continuous streaming mode for fluid singing (no 1s gate wait!).
   * Maintains a 25-sample ring buffer and infers at 30-60 Hz with exponential smoothing.
   */
  public pushStreamingSample(
    channels6: Channels6,
    nowMs = performance.now(),
    smoothingAlpha = this.streamAlpha
  ): DecodedWindowResult {
    const T = this.targetLen;
    // Push at ~25-40ms effective spacing or every call when used with simulator
    if (!this.ringFilled) {
      // Seed entire ring with the first sample so decoding works instantaneously
      for (let c = 0; c < 6; c++) {
        for (let t = 0; t < T; t++) {
          this.ringBuf[c * T + t] = Math.max(0.0, channels6[c]);
        }
      }
      this.ringFilled = true;
      this.ringLastPushMs = nowMs;
    } else if (nowMs - this.ringLastPushMs >= 16.0 || this.ringLastPushMs === 0) {
      for (let c = 0; c < 6; c++) {
        const off = c * T;
        // Shift left by 1
        for (let t = 0; t < T - 1; t++) {
          this.ringBuf[off + t] = this.ringBuf[off + t + 1];
        }
        this.ringBuf[off + T - 1] = Math.max(0.0, channels6[c]);
      }
      this.ringLastPushMs = nowMs;
    }

    const raw = this.encodeAndPredictWindow(this.ringBuf, true);
    const curS = computeWeightedKinematicNormS(channels6, this.sScales, this.sWeights);
    // Schmitt-trigger hysteresis matching Nandu's u_bajo = 4.2 to eliminate rest flicker:
    // activate at >= 4.0 (or window above gate), hold while >= 2.8, release below 2.8.
    if (this.streamActive) {
      this.streamActive = curS >= 2.8 || raw.isArticulating;
    } else {
      this.streamActive = curS >= 4.0 || raw.isArticulating;
    }
    const active = this.streamActive;

    // Exponential smoothing for buttery vocal morphing
    const a = active ? smoothingAlpha : 0.25;
    for (let i = 0; i < 5; i++) {
      this.streamProbsEma[i] = a * raw.probs[i] + (1 - a) * this.streamProbsEma[i];
    }
    for (let d = 0; d < 4; d++) {
      this.streamLatentEma[d] = a * raw.latent4d[d] + (1 - a) * this.streamLatentEma[d];
    }

    let bestIdx = 0;
    let bestP = this.streamProbsEma[0];
    for (let i = 1; i < 5; i++) {
      if (this.streamProbsEma[i] > bestP) {
        bestP = this.streamProbsEma[i];
        bestIdx = i;
      }
    }

    const probsCopy: [number, number, number, number, number] = [
      this.streamProbsEma[0],
      this.streamProbsEma[1],
      this.streamProbsEma[2],
      this.streamProbsEma[3],
      this.streamProbsEma[4],
    ];

    return {
      pred: active ? bestIdx : -1,
      topVowel: active ? VOWELS[bestIdx] : '---',
      probs: probsCopy,
      vowels: {
        A: probsCopy[0],
        E: probsCopy[1],
        I: probsCopy[2],
        O: probsCopy[3],
        U: probsCopy[4],
      },
      confidence: bestP,
      latent4d: [
        this.streamLatentEma[0],
        this.streamLatentEma[1],
        this.streamLatentEma[2],
        this.streamLatentEma[3],
      ],
      peakS: Math.max(curS, raw.peakS),
      isArticulating: active,
    };
  }
}
