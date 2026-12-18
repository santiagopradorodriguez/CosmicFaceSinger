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
    expect(src).toContain('wasmBytes');
    expect(src).toContain('% 10 === 0');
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

  it('produces audible RMS for all 5 vowels and silence when gate=0 using real chimera.wasm', () => {
    const ARTIC_KEYS = [
      'jaw', 'tbX', 'tbY', 'ttX', 'ttY', 'ttCurl', 'root', 'lipAp', 'lipProt',
      'lipWidth', 'labiodental', 'velum', 'larynx', 'epilarynx', 'ventricular',
      'lateral', 'dorsum',
    ] as const;
    const SOURCE_KEYS = [
      'f0', 'glide', 'pressure', 'breathiness', 'tension', 'fry', 'roughness',
      'vibratoDepth', 'vibratoRate', 'drift', 'voiced', 'brightness',
    ] as const;

    const wasmPath = resolve(process.cwd(), 'public/wasm/chimera.wasm');
    const bytes = readFileSync(wasmPath);
    const mod = new WebAssembly.Module(bytes);
    const ex = new WebAssembly.Instance(mod, {}).exports as unknown as {
      memory: WebAssembly.Memory;
      chimera_alloc: (n: number) => number;
      chimera_free: (p: number, n: number) => void;
      chimera_result_ptr: () => number;
      chimera_result_len: () => number;
      engine_new: (sr: number) => number;
      engine_free: (h: number) => void;
      engine_values: (h: number) => number;
      engine_set_artic: (h: number, tipFree: number) => void;
      engine_set_source: (h: number) => void;
      engine_set_gate: (h: number, level: number) => void;
      engine_set_creature: (h: number, p: number, n: number) => number;
      engine_creature_param: (h: number, idx: number, val: number) => void;
      engine_render: (h: number, n: number) => number;
    };

    const renderStats = (h: number) => {
      let sumSq = 0;
      let maxAbs = 0;
      let count = 0;
      for (let b = 0; b < 80; b++) {
        const ptr = ex.engine_render(h, 128);
        const samples = new Float32Array(ex.memory.buffer, ptr, 128);
        if (b >= 15) {
          for (let i = 0; i < 128; i++) {
            const s = samples[i];
            sumSq += s * s;
            if (Math.abs(s) > maxAbs) maxAbs = Math.abs(s);
            count++;
          }
        }
      }
      return { rms: Math.sqrt(sumSq / count), maxAbs };
    };

    const setHuman = (
      h: number,
      vowel: 'A' | 'E' | 'I' | 'O' | 'U',
      gate: number,
    ) => {
      const weights = { A: 0, E: 0, I: 0, O: 0, U: 0, [vowel]: 1 };
      const artic = blendVowelsToChimeraArtic({ vowelWeights: weights });
      const valsA = new Float64Array(ex.memory.buffer, ex.engine_values(h), 32).fill(NaN);
      ARTIC_KEYS.forEach((k, i) => {
        valsA[i] = artic[k];
      });
      ex.engine_set_artic(h, 1);

      const valsS = new Float64Array(ex.memory.buffer, ex.engine_values(h), 32).fill(NaN);
      const src: Record<string, number> = {
        f0: 220,
        glide: 0.025,
        pressure: 6.5 + gate * 7.5,
        breathiness: 0.14,
        tension: 0.5,
        fry: 0,
        roughness: 0.03,
        vibratoDepth: 25,
        vibratoRate: 5.4,
        drift: 0,
        voiced: gate > 0.05 ? 1 : 0,
        brightness: 0.6,
      };
      SOURCE_KEYS.forEach((k, i) => {
        valsS[i] = src[k];
      });
      ex.engine_set_source(h);
      ex.engine_set_gate(h, gate);
    };

    const results: Record<string, string> = {};
    for (const v of ['A', 'E', 'I', 'O', 'U'] as const) {
      const h = ex.engine_new(48000);
      setHuman(h, v, 0.9);
      const stats = renderStats(h);
      ex.engine_free(h);
      results[v] = `rms=${stats.rms.toFixed(4)} max=${stats.maxAbs.toFixed(4)}`;
      expect(stats.rms, `Vowel ${v} RMS too low: ${stats.rms}`).toBeGreaterThan(0.05);
      expect(stats.maxAbs, `Vowel ${v} maxAbs too low: ${stats.maxAbs}`).toBeGreaterThan(0.15);
    }

    // Verify silence when gate = 0
    const hSilent = ex.engine_new(48000);
    setHuman(hSilent, 'A', 0);
    const silentStats = renderStats(hSilent);
    ex.engine_free(hSilent);
    expect(silentStats.rms).toBeLessThan(0.005);

    // Verify all 4 creatures produce audible output with our mapped parameter ranges
    const enc = new TextEncoder();
    const dec = new TextDecoder();
    const creatures: Array<{ id: string; params: Record<string, number> }> = [
      { id: 'songbird', params: { pitch: 550, pressure: 0.76, drive: 0.82, gape: 0.7, tension: 0.55 } },
      { id: 'seal', params: { pitch: 220, pressure: 13.3, mouth: 0.7, bright: 0.5 } },
      { id: 'alligator', params: { pitch: 132, pressure: 13.3, mouth: 0.7, chaos: 0.18 } },
      { id: 'elephant', params: { mode: 0, pitch: 48.4, lipPitch: 308, pressure: 14.4, trunk: 0.7 } },
    ];
    for (const c of creatures) {
      const h = ex.engine_new(48000);
      const payload = enc.encode(JSON.stringify({ id: c.id, params: {} }));
      const p = ex.chimera_alloc(payload.length);
      new Uint8Array(ex.memory.buffer, p, payload.length).set(payload);
      expect(ex.engine_set_creature(h, p, payload.length)).toBe(0);
      ex.chimera_free(p, payload.length);
      const info = JSON.parse(
        dec.decode(new Uint8Array(ex.memory.buffer, ex.chimera_result_ptr(), ex.chimera_result_len())),
      ) as { params: string[] };
      for (const [k, val] of Object.entries(c.params)) {
        const idx = info.params.indexOf(k);
        if (idx >= 0) ex.engine_creature_param(h, idx, val);
      }
      ex.engine_set_gate(h, 0.9);
      const stats = renderStats(h);
      ex.engine_free(h);
      results[c.id] = `rms=${stats.rms.toFixed(4)} max=${stats.maxAbs.toFixed(4)}`;
      expect(stats.rms, `Creature ${c.id} RMS too low: ${stats.rms}`).toBeGreaterThan(0.02);
    }

    // Surface measured RMS values in test output for visibility
    console.log('[chimera-wasm-rms]', JSON.stringify(results));
  });
});
