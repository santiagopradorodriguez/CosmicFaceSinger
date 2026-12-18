import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  VOICE_PRESETS,
  blendVowelsToChimeraArtic,
  chimeraArticToVisualState,
  encodeWavFromFloat32,
  getChimeraWorkletSource,
} from '../../src/audio';

describe('audio/vowelToTract', () => {
  it('exposes human and Chimera creature voice presets', () => {
    expect(VOICE_PRESETS.some((p) => p.kind === 'human')).toBe(true);
    expect(VOICE_PRESETS.some((p) => p.kind === 'creature')).toBe(true);
  });

  it('produces distinct physical tract geometries for A vs O vs I', () => {
    const articA = blendVowelsToChimeraArtic({
      vowelWeights: { A: 1, E: 0, I: 0, O: 0, U: 0 },
    });
    const articO = blendVowelsToChimeraArtic({
      vowelWeights: { A: 0, E: 0, I: 0, O: 1, U: 0 },
    });
    const articI = blendVowelsToChimeraArtic({
      vowelWeights: { A: 0, E: 0, I: 1, O: 0, U: 0 },
    });

    // A has wider jaw/lips than O
    expect(articA.jaw).toBeGreaterThan(articO.jaw);
    expect(articA.lipAp).toBeGreaterThan(articO.lipAp);
    // O has rounded protruding lips compared to I
    expect(articO.lipProt).toBeGreaterThan(articI.lipProt);
    // I has higher/fronter tongue body than A
    expect(articI.tbY).toBeGreaterThan(articA.tbY);
    expect(articI.tbX).toBeGreaterThan(articA.tbX);

    const visA = chimeraArticToVisualState(articA, {
      glottisFreqHz: 220,
      voicing: 1,
      amplitudeRms: 0.4,
      activeVowel: 'A',
      vowelWeights: { A: 1, E: 0, I: 0, O: 0, U: 0 },
      targetMidiNote: 57,
      quantizedNoteName: 'A3',
      climbProgress: 0.25,
    });
    expect(visA.jawAngle).toBeGreaterThan(0.5);
    expect(visA.lipDiameter).toBeGreaterThan(0.5);
  });

  it('supports continuous 50/50 vowel blending', () => {
    const a = blendVowelsToChimeraArtic({ vowelWeights: { A: 1, E: 0, I: 0, O: 0, U: 0 } });
    const u = blendVowelsToChimeraArtic({ vowelWeights: { A: 0, E: 0, I: 0, O: 0, U: 1 } });
    const mix = blendVowelsToChimeraArtic({ vowelWeights: { A: 0.5, E: 0, I: 0, O: 0, U: 0.5 } });
    expect(mix.jaw).toBeCloseTo((a.jaw + u.jaw) / 2, 5);
    expect(mix.lipProt).toBeCloseTo((a.lipProt + u.lipProt) / 2, 5);
  });
});

describe('audio/wav-and-worklet', () => {
  it('encodes valid RIFF/WAVE header for stereo Float32 PCM', async () => {
    const left = new Float32Array([0, 0.5, -0.5, 0.25]);
    const right = new Float32Array([0, 0.5, -0.5, 0.25]);
    const blob = encodeWavFromFloat32([left], [right], 48000);
    expect(blob.type).toBe('audio/wav');
    const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
    const bytes = new Uint8Array(buf);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...bytes.slice(8, 12))).toBe('WAVE');
    expect(bytes.length).toBe(44 + 4 * 2 * 2);
  });

  it('generates self-contained AudioWorklet source registering chimera processor', () => {
    const src = getChimeraWorkletSource();
    expect(src).toContain('registerProcessor("chimera"');
    expect(src).not.toContain('SharedArrayBuffer');
  });

  it('ships a valid compiled chimera.wasm binary in public/wasm/', () => {
    const wasmPath = resolve(process.cwd(), 'public/wasm/chimera.wasm');
    expect(existsSync(wasmPath)).toBe(true);
    const bytes = readFileSync(wasmPath);
    expect(bytes.byteLength).toBeGreaterThan(100_000);
    // WASM magic header: \0asm
    expect(bytes[0]).toBe(0x00);
    expect(bytes[1]).toBe(0x61);
    expect(bytes[2]).toBe(0x73);
    expect(bytes[3]).toBe(0x6d);
    const mod = new WebAssembly.Module(bytes);
    expect(WebAssembly.Module.imports(mod)).toHaveLength(0);
    const exportNames = WebAssembly.Module.exports(mod).map((e) => e.name);
    expect(exportNames).toContain('engine_new');
    expect(exportNames).toContain('engine_render');
    expect(exportNames).toContain('engine_set_artic');
    expect(exportNames).toContain('engine_set_source');
    expect(exportNames).toContain('engine_set_gate');
  });
});
