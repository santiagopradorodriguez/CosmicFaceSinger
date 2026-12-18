import { describe, expect, it } from 'vitest';
import { OneEuroLandmarkFilter3D } from '../../src/vision/oneEuroFilter';
import {
  kabschRotation3x3,
  ProcrustesKabschHeadFrame,
  type Mat3,
} from '../../src/vision/procrustesKabsch';
import {
  computeRelativeInvariantChannels,
  computeWeightedKinematicNormS,
  extractAnatomicalDistancesMm,
  FacialChannelExtractor,
  type AnatomicalDistancesMm,
  type FacialBaselineStats,
} from '../../src/vision/facialChannels';
import { VirtualFaceSimulator } from '../../src/vision/virtualFaceSimulator';

function makeSyntheticFace478(offsetY = 0, yawShiftX = 0): {
  p2d: Array<[number, number]>;
  p3d: Array<[number, number, number]>;
} {
  const p2d: Array<[number, number]> = Array.from({ length: 478 }, () => [320, 240 + offsetY]);
  const p3d: Array<[number, number, number]> = Array.from({ length: 478 }, () => [0.5, 0.5, 0.0]);

  const setPt = (idx: number, x: number, y: number, z = 0) => {
    p2d[idx] = [x, y];
    p3d[idx] = [x / 640, y / 480, z];
  };

  // Eyes / irises
  setPt(468, 280, 200, 0.0);
  setPt(473, 360, 200, 0.0);
  setPt(33, 265, 200, 0.01);
  setPt(133, 295, 200, 0.01);
  setPt(362, 345, 200, 0.01);
  setPt(263, 375, 200, 0.01);

  // Bony nose ridge & forehead
  setPt(1, 320 + yawShiftX, 245, -0.05);
  setPt(4, 320 + yawShiftX * 0.7, 232, -0.04);
  setPt(6, 320 + yawShiftX * 0.4, 210, -0.02);
  setPt(168, 320 + yawShiftX * 0.3, 198, -0.015);
  setPt(10, 320, 150, 0.0);
  setPt(234, 235, 225, 0.06);
  setPt(454, 405, 225, 0.06);
  setPt(152, 320, 330, 0.02);

  // Mouth & cheeks
  setPt(13, 320, 280 + offsetY, -0.02);
  setPt(14, 320, 283 + offsetY, -0.02);
  setPt(61, 290, 282, 0.0);
  setPt(291, 350, 282, 0.0);
  setPt(207, 268, 278, 0.03);
  setPt(427, 372, 278, 0.03);
  setPt(123, 255, 250, 0.04);
  setPt(352, 385, 250, 0.04);
  setPt(58, 260, 300, 0.05);
  setPt(288, 380, 300, 0.05);

  // Eyebrows & upper lids
  setPt(105, 280, 178, -0.01);
  setPt(159, 280, 194, 0.0);
  setPt(334, 360, 178, -0.01);
  setPt(386, 360, 194, 0.0);

  return { p2d, p3d };
}

describe('OneEuroLandmarkFilter3D', () => {
  it('suppresses resting jitter while tracking large rapid steps', () => {
    const f = new OneEuroLandmarkFilter3D({ fMin: 0.85, beta: 0.055, fD: 1.0 });
    const rest0 = f.filterScalar(100.0, 0.0);
    expect(rest0).toBe(100.0);

    // Small +/-2 px jitter should be heavily damped
    const j1 = f.filterScalar(102.0, 0.033);
    expect(Math.abs(j1 - 100.0)).toBeLessThan(0.8);

    // Large fast movement should jump much closer to target
    const s1 = f.filterScalar(140.0, 0.066);
    expect(s1).toBeGreaterThan(125.0);
  });
});

describe('ProcrustesKabschHeadFrame', () => {
  it('produces a proper SO(3) rotation matrix (R^T R = I, det = +1)', () => {
    const angle = 0.42;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const h: Mat3 = [
      [c * 12, -s * 8, 0.5],
      [s * 12, c * 8, -0.3],
      [-0.2, 0.4, 5.0],
    ];
    const R = kabschRotation3x3(h);
    const det =
      R[0][0] * (R[1][1] * R[2][2] - R[1][2] * R[2][1]) -
      R[0][1] * (R[1][0] * R[2][2] - R[1][2] * R[2][0]) +
      R[0][2] * (R[1][0] * R[2][1] - R[1][1] * R[2][0]);
    expect(det).toBeCloseTo(1.0, 6);

    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const dot = R[0][i] * R[0][j] + R[1][i] * R[1][j] + R[2][i] * R[2][j];
        expect(dot).toBeCloseTo(i === j ? 1.0 : 0.0, 6);
      }
    }
  });

  it('projects synthetic 478-point face mesh and extracts finite pose & anatomical distances', () => {
    const hf = new ProcrustesKabschHeadFrame();
    const { p2d, p3d } = makeSyntheticFace478();
    const res1 = hf.project(p2d, p3d, 63.0, 640, 0.0);
    expect(res1.rLocalMm).toHaveLength(478);
    expect(res1.escalaMmPx).toBeGreaterThan(0);

    const dist = extractAnatomicalDistancesMm(res1.rLocalMm);
    expect(dist.apMm).toBeGreaterThan(0);
    expect(dist.comMm).toBeGreaterThan(20);

    // Yaw right should produce positive yawDeg
    const turned = makeSyntheticFace478(0, 12);
    const res2 = hf.project(turned.p2d, turned.p3d, 63.0, 640, 0.033);
    expect(res2.headPose.yawDeg).toBeGreaterThan(res1.headPose.yawDeg);
  });
});

describe('Facial Channels & Kinematic Norm S(t)', () => {
  const baseline: FacialBaselineStats = {
    base_ap: 2.0,
    base_com: 52.0,
    base_mej: 24.0,
    base_mal: 48.0,
    base_mas: 35.0,
  };

  it('outputs exact zeros at rest and activates CH0 for /A/ and CH2 for /O/', () => {
    const rest: AnatomicalDistancesMm = { apMm: 2.0, comMm: 52.0, mejMm: 24.0, malMm: 48.0, masMm: 35.0 };
    const chRest = computeRelativeInvariantChannels(rest, baseline);
    expect(chRest).toEqual([0, 0, 0, 0, 0, 0]);
    expect(computeWeightedKinematicNormS(chRest)).toBe(0);

    // Jaw opening (/A/)
    const openA: AnatomicalDistancesMm = { apMm: 16.0, comMm: 53.0, mejMm: 23.5, malMm: 47.5, masMm: 34.5 };
    const chA = computeRelativeInvariantChannels(openA, baseline);
    expect(chA[0]).toBeGreaterThan(10.0);
    expect(computeWeightedKinematicNormS(chA)).toBeGreaterThan(8.0);

    // Lip rounding/protrusion (/O/ /U/)
    const roundU: AnatomicalDistancesMm = { apMm: 4.5, comMm: 47.5, mejMm: 24.0, malMm: 48.0, masMm: 35.0 };
    const chU = computeRelativeInvariantChannels(roundU, baseline, { protrusionLabialMm: 2.5 });
    expect(chU[2]).toBeGreaterThan(3.0);
    expect(computeWeightedKinematicNormS(chU)).toBeGreaterThan(8.0);
  });

  it('calibrates rest in 1 click via FacialChannelExtractor', () => {
    const extractor = new FacialChannelExtractor(5);
    const rest: AnatomicalDistancesMm = { apMm: 2.1, comMm: 51.8, mejMm: 24.2, malMm: 47.9, masMm: 34.8 };
    extractor.calibrateRest([rest, rest, rest]);
    expect(extractor.calibrated).toBe(true);
    const out = extractor.update(rest);
    expect(out.channels6).toEqual([0, 0, 0, 0, 0, 0]);
    expect(out.kinematicNormS).toBe(0);
  });
});

describe('VirtualFaceSimulator', () => {
  it('converges smoothly toward target vowels and cycles in auto-sequence mode', () => {
    const sim = new VirtualFaceSimulator();
    sim.setTargetVowel('A', true);
    let snap = sim.step(0);
    for (let i = 1; i <= 40; i++) {
      snap = sim.step(i * 20);
    }
    expect(snap.detected).toBe(true);
    expect(snap.calibrated).toBe(true);
    expect(snap.jawOpen).toBeGreaterThan(0.75);
    expect(snap.kinematicNormS).toBeGreaterThan(8.0);

    sim.setTargetVowel('U', true);
    for (let i = 41; i <= 100; i++) {
      snap = sim.step(i * 20);
    }
    expect(snap.lipRoundness).toBeGreaterThan(0.75);
    expect(snap.jawOpen).toBeLessThan(0.35);

    sim.setAutoSequence(true, 2000);
    const s1 = sim.step(2000);
    const s2 = sim.step(3600);
    expect(s1.targetVowel).not.toBe(s2.targetVowel);
  });
});
