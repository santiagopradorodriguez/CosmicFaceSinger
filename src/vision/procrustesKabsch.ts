/**
 * Weighted Orthogonal Procrustes (Kabsch 3x3 SVD) Cranial Head Frame
 * Exact pure-TypeScript port of Nandu's ProcrustesKabschHeadFrame + Euler pose (yaw/pitch/roll).
 *
 * Rigid bony anchor indices: [1, 4, 6, 168, 10, 33, 133, 362, 263]
 * Weights: [1.0, 1.0, 1.0, 1.0, 1.0, 0.35, 0.45, 0.45, 0.35]
 */

import { OneEuroLandmarkFilter3D } from './oneEuroFilter';

export type Vec3 = [number, number, number];
export type Mat3 = [Vec3, Vec3, Vec3];

export interface HeadPoseAngles {
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
}

export interface ProcrustesProjectionResult {
  rLocalMm: Vec3[];
  cCraneoMm: Vec3;
  rCraneo: Mat3;
  escalaMmPx: number;
  dipPx: number;
  protrusionLabialMm: number;
  headPose: HeadPoseAngles;
}

export const BONY_ANCHOR_INDICES = [1, 4, 6, 168, 10, 33, 133, 362, 263] as const;
export const BONY_ANCHOR_WEIGHTS = [1.0, 1.0, 1.0, 1.0, 1.0, 0.35, 0.45, 0.45, 0.35] as const;

function mat3Zero(): Mat3 {
  return [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
}

function mat3Identity(): Mat3 {
  return [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
}

function mat3Mul(a: Mat3, b: Mat3): Mat3 {
  const c = mat3Zero();
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      c[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
    }
  }
  return c;
}

function mat3Transpose(a: Mat3): Mat3 {
  return [
    [a[0][0], a[1][0], a[2][0]],
    [a[0][1], a[1][1], a[2][1]],
    [a[0][2], a[1][2], a[2][2]],
  ];
}

function mat3Det(a: Mat3): number {
  return (
    a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) -
    a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) +
    a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0])
  );
}

function vec3Norm(v: Vec3): number {
  return Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
}

function vec3Cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function vec3Dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Exact symmetric 3x3 eigendecomposition via cyclic Jacobi rotations.
 * Returns eigenvalues and eigenvector columns in V.
 */
function jacobiEigen3x3(symIn: Mat3): { vals: Vec3; vecs: Mat3 } {
  const a: Mat3 = [
    [symIn[0][0], symIn[0][1], symIn[0][2]],
    [symIn[1][0], symIn[1][1], symIn[1][2]],
    [symIn[2][0], symIn[2][1], symIn[2][2]],
  ];
  const v = mat3Identity();

  const pairs: Array<[number, number]> = [
    [0, 1],
    [0, 2],
    [1, 2],
  ];

  for (let sweep = 0; sweep < 32; sweep++) {
    let offDiag = 0;
    for (const [p, q] of pairs) {
      offDiag += Math.abs(a[p][q]);
    }
    if (offDiag < 1e-14) break;

    for (const [p, q] of pairs) {
      const apq = a[p][q];
      if (Math.abs(apq) < 1e-15) continue;

      const tau = (a[q][q] - a[p][p]) / (2.0 * apq);
      const t = tau >= 0 ? 1.0 / (tau + Math.sqrt(1.0 + tau * tau)) : -1.0 / (-tau + Math.sqrt(1.0 + tau * tau));
      const c = 1.0 / Math.sqrt(1.0 + t * t);
      const s = t * c;

      const app = a[p][p];
      const aqq = a[q][q];
      a[p][p] = app - t * apq;
      a[q][q] = aqq + t * apq;
      a[p][q] = 0;
      a[q][p] = 0;

      for (let r = 0; r < 3; r++) {
        if (r !== p && r !== q) {
          const arp = a[r][p];
          const arq = a[r][q];
          a[r][p] = c * arp - s * arq;
          a[p][r] = a[r][p];
          a[r][q] = s * arp + c * arq;
          a[q][r] = a[r][q];
        }
      }

      for (let r = 0; r < 3; r++) {
        const vrp = v[r][p];
        const vrq = v[r][q];
        v[r][p] = c * vrp - s * vrq;
        v[r][q] = s * vrp + c * vrq;
      }
    }
  }

  return { vals: [a[0][0], a[1][1], a[2][2]], vecs: v };
}

/**
 * Pure-TS optimal Kabsch rotation matrix R minimizing sum_i w_i ||R^T b_i - t_i||^2
 * equivalent to Nandu's:
 *   H = (B_centered * w[:, None]).T @ ref_template_mm
 *   U, _, Vt = svd(H)
 *   d = 1 if det(U @ Vt) >= 0 else -1
 *   R = U @ diag(1, 1, d) @ Vt
 *
 * Uses polar decomposition via symmetric 3x3 eigendecomposition of H^T H, which yields
 * the exact same proper rotation R in SO(3) without external numeric libraries.
 */
export function kabschRotation3x3(h: Mat3): Mat3 {
  const ht = mat3Transpose(h);
  const hth = mat3Mul(ht, h);
  const { vals, vecs: V } = jacobiEigen3x3(hth);

  // Sort eigenvalues descending
  const order = [0, 1, 2].sort((i, j) => vals[j] - vals[i]);
  const sVals: Vec3 = [
    Math.sqrt(Math.max(vals[order[0]], 0)),
    Math.sqrt(Math.max(vals[order[1]], 0)),
    Math.sqrt(Math.max(vals[order[2]], 0)),
  ];

  const vCols: Mat3 = mat3Zero();
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      vCols[r][c] = V[r][order[c]];
    }
  }

  // Ensure V is right-handed
  if (mat3Det(vCols) < 0) {
    vCols[0][2] = -vCols[0][2];
    vCols[1][2] = -vCols[1][2];
    vCols[2][2] = -vCols[2][2];
  }

  const uCols: Mat3 = mat3Zero();
  for (let c = 0; c < 2; c++) {
    const col: Vec3 = [
      h[0][0] * vCols[0][c] + h[0][1] * vCols[1][c] + h[0][2] * vCols[2][c],
      h[1][0] * vCols[0][c] + h[1][1] * vCols[1][c] + h[1][2] * vCols[2][c],
      h[2][0] * vCols[0][c] + h[2][1] * vCols[1][c] + h[2][2] * vCols[2][c],
    ];
    const norm = Math.max(vec3Norm(col), sVals[c], 1e-12);
    uCols[0][c] = col[0] / norm;
    uCols[1][c] = col[1] / norm;
    uCols[2][c] = col[2] / norm;
  }

  // Orthogonalize second column against first for numerical stability
  const dot01 =
    uCols[0][0] * uCols[0][1] + uCols[1][0] * uCols[1][1] + uCols[2][0] * uCols[2][1];
  const u1: Vec3 = [
    uCols[0][1] - dot01 * uCols[0][0],
    uCols[1][1] - dot01 * uCols[1][0],
    uCols[2][1] - dot01 * uCols[2][0],
  ];
  const u1Norm = vec3Norm(u1);
  if (u1Norm > 1e-9) {
    uCols[0][1] = u1[0] / u1Norm;
    uCols[1][1] = u1[1] / u1Norm;
    uCols[2][1] = u1[2] / u1Norm;
  }

  // Third column as cross product guarantees det(U) = +1 -> det(U V^T) = +1 (SO(3))
  const u0: Vec3 = [uCols[0][0], uCols[1][0], uCols[2][0]];
  const u1f: Vec3 = [uCols[0][1], uCols[1][1], uCols[2][1]];
  const u2 = vec3Cross(u0, u1f);
  const u2Norm = Math.max(vec3Norm(u2), 1e-12);
  uCols[0][2] = u2[0] / u2Norm;
  uCols[1][2] = u2[1] / u2Norm;
  uCols[2][2] = u2[2] / u2Norm;

  return mat3Mul(uCols, mat3Transpose(vCols));
}

/**
 * Geometric Euler angles (yaw, pitch, roll in degrees) ported from Nandu's
 * calibracion_espacial_electrodos.py (respaldo_geometrico_478pts).
 */
export function computeGeometricHeadPose(
  puntos2dPx: Array<readonly [number, number]>,
  puntos3d?: Array<readonly [number, number, number]> | null
): HeadPoseAngles {
  const n = puntos2dPx.length;
  if (n <= 454) {
    return { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };
  }

  const eyeL2 = n >= 478 ? puntos2dPx[468] : [
    0.5 * (puntos2dPx[33][0] + puntos2dPx[133][0]),
    0.5 * (puntos2dPx[33][1] + puntos2dPx[133][1]),
  ];
  const eyeR2 = n >= 478 ? puntos2dPx[473] : [
    0.5 * (puntos2dPx[263][0] + puntos2dPx[362][0]),
    0.5 * (puntos2dPx[263][1] + puntos2dPx[362][1]),
  ];

  const dxEye = eyeR2[0] - eyeL2[0];
  const dyEye = eyeR2[1] - eyeL2[1];
  const rollDeg = (Math.atan2(dyEye, Math.max(Math.abs(dxEye), 1e-6)) * 180) / Math.PI;

  if (!puntos3d || puntos3d.length < n) {
    return { yawDeg: 0, pitchDeg: 0, rollDeg };
  }

  const nose = puntos3d[1];
  const cL = puntos3d[33];
  const cR = puntos3d[263];
  const pL = puntos3d[234];
  const pR = puntos3d[454];
  const glab = puntos3d[10];
  const chin = puntos3d[152];

  const centerCantos: Vec3 = [0.5 * (cL[0] + cR[0]), 0.5 * (cL[1] + cR[1]), 0.5 * (cL[2] + cR[2])];
  const centerPomulos: Vec3 = [0.5 * (pL[0] + pR[0]), 0.5 * (pL[1] + pR[1]), 0.5 * (pL[2] + pR[2])];
  const spanCantos = Math.max(vec3Norm([cR[0] - cL[0], cR[1] - cL[1], cR[2] - cL[2]]), 1e-6);
  const spanPomulos = Math.max(vec3Norm([pR[0] - pL[0], pR[1] - pL[1], pR[2] - pL[2]]), 1e-6);

  const dxCantos = nose[0] - centerCantos[0];
  const dxPomulos = nose[0] - centerPomulos[0];
  const depthRef = Math.max(
    Math.abs(nose[2] - centerPomulos[2]),
    0.45 * spanPomulos,
    0.65 * spanCantos,
    1e-6
  );
  const yawDeg = (Math.atan2(0.65 * dxPomulos + 0.35 * dxCantos, 0.5 * depthRef) * 180) / Math.PI;

  const eyeL3 = n >= 478 ? puntos3d[468] : cL;
  const eyeR3 = n >= 478 ? puntos3d[473] : cR;
  const eyeMidY = 0.5 * (eyeL3[1] + eyeR3[1]);
  const faceHeight = Math.max(chin[1] - glab[1], 1e-6);
  const eyeChinSpan = Math.max(chin[1] - eyeMidY, 1e-6);
  const ratioNoseVert = (nose[1] - eyeMidY) / eyeChinSpan - 0.365;
  const tiltZ = (chin[2] - glab[2]) / faceHeight;
  const pitchDeg = (Math.atan2(0.7 * ratioNoseVert + 0.3 * tiltZ, 0.45) * 180) / Math.PI;

  return { yawDeg, pitchDeg, rollDeg };
}

export class ProcrustesKabschHeadFrame {
  private refTemplateMm: Vec3[] | null = null;
  private refLipZMm: number | null = null;
  private readonly dipFilter = new OneEuroLandmarkFilter3D({ fMin: 0.25, beta: 0.008, fD: 0.5 });

  public reset(): void {
    this.refTemplateMm = null;
    this.refLipZMm = null;
    this.dipFilter.reset();
  }

  public project(
    puntos2dPx: Array<readonly [number, number]>,
    puntos3d?: Array<readonly [number, number, number]> | null,
    dIpNominalMm = 63.0,
    anchoImg = 640.0,
    tNowSec?: number
  ): ProcrustesProjectionResult {
    const nPts = puntos2dPx.length;
    const oIzq = nPts >= 478
      ? puntos2dPx[468]
      : [
          0.5 * (puntos2dPx[33][0] + puntos2dPx[133][0]),
          0.5 * (puntos2dPx[33][1] + puntos2dPx[133][1]),
        ];
    const oDer = nPts >= 478
      ? puntos2dPx[473]
      : [
          0.5 * (puntos2dPx[263][0] + puntos2dPx[362][0]),
          0.5 * (puntos2dPx[263][1] + puntos2dPx[362][1]),
        ];

    const dip2d = Math.hypot(oDer[0] - oIzq[0], oDer[1] - oIzq[1]);
    let dzPx = 0.0;
    const has3d = !!puntos3d && puntos3d.length === nPts;
    if (has3d && puntos3d) {
      const idxR = nPts >= 478 ? 473 : 263;
      const idxL = nPts >= 478 ? 468 : 33;
      dzPx = (puntos3d[idxR][2] - puntos3d[idxL][2]) * anchoImg;
    }

    const dipRaw = Math.max(Math.hypot(dip2d, dzPx), 10.0);
    const dipSmooth = this.dipFilter.filterScalar(dipRaw, tNowSec);
    const escala = dIpNominalMm / Math.max(dipSmooth, 10.0);

    const ptsM: Vec3[] = new Array(nPts);
    for (let i = 0; i < nPts; i++) {
      const zMm = has3d && puntos3d ? puntos3d[i][2] * anchoImg * escala : 0.0;
      ptsM[i] = [puntos2dPx[i][0] * escala, puntos2dPx[i][1] * escala, zMm];
    }

    const validIdx: number[] = [];
    for (const idx of BONY_ANCHOR_INDICES) {
      if (idx < nPts) validIdx.push(idx);
    }

    let cCraneo: Vec3 = nPts > 1 ? [...ptsM[1]] : [0, 0, 0];
    let R: Mat3 = mat3Identity();

    if (validIdx.length >= 5) {
      let wSum = 0;
      for (let i = 0; i < validIdx.length; i++) wSum += BONY_ANCHOR_WEIGHTS[i];
      const w = validIdx.map((_, i) => BONY_ANCHOR_WEIGHTS[i] / wSum);

      cCraneo = [0, 0, 0];
      for (let i = 0; i < validIdx.length; i++) {
        const p = ptsM[validIdx[i]];
        cCraneo[0] += p[0] * w[i];
        cCraneo[1] += p[1] * w[i];
        cCraneo[2] += p[2] * w[i];
      }

      const bCentered: Vec3[] = validIdx.map((idx) => {
        const p = ptsM[idx];
        return [p[0] - cCraneo[0], p[1] - cCraneo[1], p[2] - cCraneo[2]];
      });

      const uxRaw: Vec3 = [
        (oDer[0] - oIzq[0]) * escala,
        (oDer[1] - oIzq[1]) * escala,
        dzPx * escala,
      ];
      const uxNorm = Math.max(vec3Norm(uxRaw), 1e-6);
      const ux: Vec3 = [uxRaw[0] / uxNorm, uxRaw[1] / uxNorm, uxRaw[2] / uxNorm];

      const pGlab: Vec3 = nPts > 10
        ? ptsM[10]
        : [
            0.5 * (ptsM[33][0] + ptsM[263][0]),
            0.5 * (ptsM[33][1] + ptsM[263][1]),
            0.5 * (ptsM[33][2] + ptsM[263][2]),
          ];
      const vUp: Vec3 = [pGlab[0] - ptsM[1][0], pGlab[1] - ptsM[1][1], pGlab[2] - ptsM[1][2]];
      const dotUpX = vec3Dot(vUp, ux);
      const vyRaw: Vec3 = [vUp[0] - dotUpX * ux[0], vUp[1] - dotUpX * ux[1], vUp[2] - dotUpX * ux[2]];
      const vyNorm = Math.max(vec3Norm(vyRaw), 1e-6);
      const uy: Vec3 = [vyRaw[0] / vyNorm, vyRaw[1] / vyNorm, vyRaw[2] / vyNorm];
      const uzRaw = vec3Cross(ux, uy);
      const uzNorm = Math.max(vec3Norm(uzRaw), 1e-6);
      const uz: Vec3 = [uzRaw[0] / uzNorm, uzRaw[1] / uzNorm, uzRaw[2] / uzNorm];

      const rTriad: Mat3 = [
        [ux[0], uy[0], uz[0]],
        [ux[1], uy[1], uz[1]],
        [ux[2], uy[2], uz[2]],
      ];

      if (!this.refTemplateMm || this.refTemplateMm.length !== validIdx.length) {
        this.refTemplateMm = bCentered.map((b) => [
          b[0] * rTriad[0][0] + b[1] * rTriad[1][0] + b[2] * rTriad[2][0],
          b[0] * rTriad[0][1] + b[1] * rTriad[1][1] + b[2] * rTriad[2][1],
          b[0] * rTriad[0][2] + b[1] * rTriad[1][2] + b[2] * rTriad[2][2],
        ]);
        R = rTriad;
      } else {
        const H = mat3Zero();
        for (let k = 0; k < validIdx.length; k++) {
          const b = bCentered[k];
          const t = this.refTemplateMm[k];
          const wk = w[k];
          for (let i = 0; i < 3; i++) {
            for (let j = 0; j < 3; j++) {
              H[i][j] += b[i] * wk * t[j];
            }
          }
        }
        R = kabschRotation3x3(H);

        for (let k = 0; k < validIdx.length; k++) {
          const b = bCentered[k];
          const br0 = b[0] * R[0][0] + b[1] * R[1][0] + b[2] * R[2][0];
          const br1 = b[0] * R[0][1] + b[1] * R[1][1] + b[2] * R[2][1];
          const br2 = b[0] * R[0][2] + b[1] * R[1][2] + b[2] * R[2][2];
          this.refTemplateMm[k] = [
            0.995 * this.refTemplateMm[k][0] + 0.005 * br0,
            0.995 * this.refTemplateMm[k][1] + 0.005 * br1,
            0.995 * this.refTemplateMm[k][2] + 0.005 * br2,
          ];
        }
      }
    }

    const rLocalMm: Vec3[] = ptsM.map((p) => {
      const d0 = p[0] - cCraneo[0];
      const d1 = p[1] - cCraneo[1];
      const d2 = p[2] - cCraneo[2];
      return [
        d0 * R[0][0] + d1 * R[1][0] + d2 * R[2][0],
        d0 * R[0][1] + d1 * R[1][1] + d2 * R[2][1],
        d0 * R[0][2] + d1 * R[1][2] + d2 * R[2][2],
      ];
    });

    let protLabialMm = 0.0;
    if (nPts > 14) {
      const lipZRel = 0.5 * (rLocalMm[13][2] + rLocalMm[14][2]) - rLocalMm[1][2];
      if (this.refLipZMm === null) {
        this.refLipZMm = lipZRel;
      }
      const apEst = Math.hypot(
        rLocalMm[13][0] - rLocalMm[14][0],
        rLocalMm[13][1] - rLocalMm[14][1]
      );
      if (apEst < 2.2) {
        this.refLipZMm = 0.98 * this.refLipZMm + 0.02 * lipZRel;
      }
      protLabialMm = Math.max(0.0, this.refLipZMm - lipZRel);
    }

    const headPose = computeGeometricHeadPose(puntos2dPx, puntos3d);

    return {
      rLocalMm,
      cCraneoMm: cCraneo,
      rCraneo: R,
      escalaMmPx: escala,
      dipPx: dipSmooth,
      protrusionLabialMm: protLabialMm,
      headPose,
    };
  }
}
