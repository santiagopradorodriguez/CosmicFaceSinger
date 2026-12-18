import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  GeoSupDecoder,
  VOWELS,
  type GeoSupModelMetadata,
  type ReferenceProjectionsData,
} from '../../src/vision/geoSupDecoder';
import { VIRTUAL_VOWEL_PROFILES } from '../../src/vision/virtualFaceSimulator';

interface GoldenCase {
  id: string;
  label: string;
  x150: number[];
  peakS: number;
  Z: number[];
  probs: number[];
  pred: number;
  predWithRest: number;
}

interface GoldenFixture {
  modelName: string;
  count: number;
  float32MaxZErr: number;
  float32MaxProbErr: number;
  cases: GoldenCase[];
}

function loadLocalDecoder(): GeoSupDecoder {
  const root = process.cwd();
  const metaPath = path.join(root, 'public', 'models', 'geosup_conv_ortho_4d.json');
  const binPath = path.join(root, 'public', 'models', 'geosup_conv_ortho_4d.bin');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as GeoSupModelMetadata;
  const binBuf = fs.readFileSync(binPath);
  // Copy into a cleanly 8-byte aligned ArrayBuffer
  const ab = new ArrayBuffer(binBuf.byteLength);
  new Uint8Array(ab).set(binBuf);
  return new GeoSupDecoder(meta, ab);
}

describe('GeoSupConvOrthoNet 4D Python/TS Parity', () => {
  const decoder = loadLocalDecoder();
  const fixturePath = path.join(process.cwd(), 'tests', 'fixtures', 'nandu_golden_parity.json');
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf-8')) as GoldenFixture;

  it('loads canonical 4D model metadata and reference projections', () => {
    expect(decoder.latentDim).toBe(4);
    expect(decoder.featureVersion).toBe(3);
    expect(decoder.nChannels).toBe(6);
    expect(decoder.targetLen).toBe(25);
    expect(decoder.featDim).toBe(529);
    expect(decoder.nAnchor).toBe(690);

    const refPath = path.join(process.cwd(), 'public', 'models', 'reference_projections_4d.json');
    const refData = JSON.parse(fs.readFileSync(refPath, 'utf-8')) as ReferenceProjectionsData;
    expect(refData.count).toBe(refData.points.length);
    expect(refData.count).toBeGreaterThanOrEqual(200);
    expect(refData.centroids).toHaveLength(5);
    expect(refData.centroids.map((c) => c.vowel)).toEqual([...VOWELS]);
  });

  it('matches Nandu Python golden outputs with < 1e-4 error and 100% pred agreement', () => {
    let maxZErr = 0;
    let maxProbErr = 0;
    let maxPeakSErr = 0;
    let exactPredMatches = 0;
    let exactRestMatches = 0;

    for (const c of fixture.cases) {
      const resNoRest = decoder.encodeAndPredictWindow(c.x150, false);
      const resWithRest = decoder.encodeAndPredictWindow(c.x150, true);

      const peakSErr = Math.abs(resNoRest.peakS - c.peakS);
      if (peakSErr > maxPeakSErr) maxPeakSErr = peakSErr;
      expect(peakSErr, `${c.id} peakS`).toBeLessThan(1e-5);

      for (let d = 0; d < 4; d++) {
        const err = Math.abs(resNoRest.latent4d[d] - c.Z[d]);
        if (err > maxZErr) maxZErr = err;
        expect(err, `${c.id} Z[${d}]`).toBeLessThan(1e-4);
      }

      for (let k = 0; k < 5; k++) {
        const err = Math.abs(resNoRest.probs[k] - c.probs[k]);
        if (err > maxProbErr) maxProbErr = err;
        expect(err, `${c.id} probs[${k}]`).toBeLessThan(1e-4);
      }

      if (resNoRest.pred === c.pred) exactPredMatches++;
      if (resWithRest.pred === c.predWithRest) exactRestMatches++;

      expect(resNoRest.pred, `${c.id} pred`).toBe(c.pred);
      expect(resWithRest.pred, `${c.id} predWithRest`).toBe(c.predWithRest);
    }

    expect(fixture.count).toBeGreaterThanOrEqual(25);
    expect(exactPredMatches).toBe(fixture.count);
    expect(exactRestMatches).toBe(fixture.count);
    expect(maxZErr).toBeLessThan(1e-4);
    expect(maxProbErr).toBeLessThan(1e-4);
    expect(maxPeakSErr).toBeLessThan(1e-5);
    console.info(
      `[PARITY] ${fixture.count} cases | exactPred=${exactPredMatches}/${fixture.count} | exactRest=${exactRestMatches}/${fixture.count} | max|dPeakS|=${maxPeakSErr.toExponential(3)} | max|dZ|=${maxZErr.toExponential(3)} | max|dP|=${maxProbErr.toExponential(3)}`
    );
  });

  it('infers continuously in streaming mode with smooth transitions', () => {
    decoder.resetStream();
    // Feed 15 frames of /O/
    let last = decoder.pushStreamingSample(VIRTUAL_VOWEL_PROFILES['---'], 0);
    expect(last.isArticulating).toBe(false);
    expect(last.topVowel).toBe('---');

    for (let i = 1; i <= 20; i++) {
      last = decoder.pushStreamingSample(VIRTUAL_VOWEL_PROFILES.O, i * 25);
    }
    expect(last.isArticulating).toBe(true);
    const pSum = last.probs.reduce((a, b) => a + b, 0);
    expect(pSum).toBeCloseTo(1.0, 5);
    expect(last.confidence).toBeGreaterThan(0.25);

    // Feed 20 frames of /A/
    for (let i = 21; i <= 40; i++) {
      last = decoder.pushStreamingSample(VIRTUAL_VOWEL_PROFILES.A, i * 25);
    }
    expect(last.isArticulating).toBe(true);
    expect(Number.isFinite(last.latent4d[0])).toBe(true);
    expect(Number.isFinite(last.latent4d[1])).toBe(true);
  });
});
