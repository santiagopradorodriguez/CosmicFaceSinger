/**
 * Self-contained CHIMERA AudioWorklet processor source.
 * Loaded via Blob URL so it works identically under Vite dev, production preview,
 * GitHub Pages subpath (/CosmicFaceSinger/), and local desktop HTTP servers
 * without requiring SharedArrayBuffer or COOP/COEP headers.
 *
 * Accepts either `processorOptions.wasmBytes` (ArrayBuffer, safe on iOS Safari
 * where cloning WebAssembly.Module throws DataCloneError) or `processorOptions.module`.
 */
export function getChimeraWorkletSource(): string {
  return `
const ARTIC_KEYS = [
  "jaw", "tbX", "tbY", "ttX", "ttY", "ttCurl", "root", "lipAp", "lipProt",
  "lipWidth", "labiodental", "velum", "larynx", "epilarynx", "ventricular",
  "lateral", "dorsum"
];
const SOURCE_KEYS = [
  "f0", "glide", "pressure", "breathiness", "tension", "fry", "roughness",
  "vibratoDepth", "vibratoRate", "drift", "voiced", "brightness"
];
const TELE_HEADER = 16;

function utf8Encode(s) {
  const out = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

function utf8Decode(b) {
  let s = "";
  for (let i = 0; i < b.length;) {
    const c = b[i];
    let cp;
    if (c < 0x80) { cp = c; i += 1; }
    else if (c < 0xe0) { cp = ((c & 31) << 6) | (b[i + 1] & 63); i += 2; }
    else if (c < 0xf0) { cp = ((c & 15) << 12) | ((b[i + 1] & 63) << 6) | (b[i + 2] & 63); i += 3; }
    else { cp = ((c & 7) << 18) | ((b[i + 1] & 63) << 12) | ((b[i + 2] & 63) << 6) | (b[i + 3] & 63); i += 4; }
    s += String.fromCodePoint(cp);
  }
  return s;
}

class ChimeraFaceProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.failed = false;
    this.ready = false;
    this.telemetryOn = true;
    this.blocks = 0;
    this.load = 0;
    this.creature = null;
    this.pendingMessages = [];

    const po = (options && options.processorOptions) || {};
    this.port.onmessage = (e) => {
      if (this.failed) return;
      if (!this.ready) {
        if (this.pendingMessages.length < 32) {
          this.pendingMessages.push(e.data);
        }
        return;
      }
      try {
        this.handle(e.data);
      } catch (err) {
        this.fail(err);
      }
    };

    if (po.wasmBytes) {
      // iOS Safari safe: instantiate directly from cloned ArrayBuffer
      WebAssembly.instantiate(po.wasmBytes, {})
        .then((res) => {
          this.finishInit(res.instance.exports);
        })
        .catch((err) => {
          this.fail(err);
        });
    } else if (po.module) {
      try {
        const inst = new WebAssembly.Instance(po.module, {});
        this.finishInit(inst.exports);
      } catch (err) {
        this.fail(err);
      }
    } else {
      this.fail("Missing WebAssembly module or bytes");
    }
  }

  finishInit(exports) {
    if (this.failed) return;
    try {
      this.x = exports;
      this.h = this.x.engine_new(sampleRate);
      this.ready = true;
      const queued = this.pendingMessages;
      this.pendingMessages = [];
      for (let i = 0; i < queued.length; i++) {
        this.handle(queued[i]);
      }
      this.postReady();
    } catch (err) {
      this.fail(err);
    }
  }

  get mem() {
    return this.x.memory.buffer;
  }

  fail(err) {
    if (this.failed) return;
    this.failed = true;
    this.ready = false;
    this.port.postMessage({ type: "error", message: String(err) });
  }

  postReady() {
    const x = this.x, h = this.h;
    this.port.postMessage({
      type: "ready",
      sampleRate,
      creature: this.creature ? this.creature.id : "human",
      body: {
        female: x.engine_body_female(h),
        child: x.engine_body_child(h),
      },
      nPh: x.engine_n_ph(h),
      nOr: x.engine_n_or(h),
    });
  }

  engineJson(fn, args) {
    const x = this.x;
    const bytes = utf8Encode(JSON.stringify(args));
    const p = x.chimera_alloc(bytes.length);
    new Uint8Array(this.mem, p, bytes.length).set(bytes);
    const status = x[fn](this.h, p, bytes.length);
    x.chimera_free(p, bytes.length);
    const out = utf8Decode(new Uint8Array(this.mem, x.chimera_result_ptr(), x.chimera_result_len()));
    const v = JSON.parse(out);
    if (status !== 0) throw new Error(v.error || "chimera json error");
    return v;
  }

  values() {
    return new Float64Array(this.mem, this.x.engine_values(this.h), 32).fill(NaN);
  }

  handle(m) {
    const x = this.x, h = this.h;
    switch (m.type) {
      case "body":
        x.engine_set_body(h, m.body.female, m.body.child);
        break;
      case "artic": {
        const v = this.values();
        const entries = Object.entries(m.values);
        for (let idx = 0; idx < entries.length; idx++) {
          const k = entries[idx][0];
          const val = entries[idx][1];
          const i = ARTIC_KEYS.indexOf(k);
          if (i >= 0 && typeof val === "number" && Number.isFinite(val)) v[i] = val;
        }
        x.engine_set_artic(h, m.tipFree === undefined ? 2 : m.tipFree ? 1 : 0);
        break;
      }
      case "source": {
        const v = this.values();
        const entries = Object.entries(m.values);
        for (let idx = 0; idx < entries.length; idx++) {
          const k = entries[idx][0];
          const val = entries[idx][1];
          const i = SOURCE_KEYS.indexOf(k);
          if (i >= 0) v[i] = typeof val === "boolean" ? (val ? 1 : 0) : val;
        }
        x.engine_set_source(h);
        break;
      }
      case "gate":
        x.engine_set_gate(h, m.level);
        break;
      case "telemetry":
        this.telemetryOn = Boolean(m.enabled);
        break;
      case "creature":
        if (m.id === "human") {
          x.engine_set_human(h);
          this.creature = null;
        } else {
          this.creature = this.engineJson("engine_set_creature", {
            id: m.id,
            params: m.params || {},
          });
        }
        this.postReady();
        break;
      case "cparams": {
        const c = this.creature;
        if (!c) break;
        const entries = Object.entries(m.values || {});
        for (let idx = 0; idx < entries.length; idx++) {
          const i = c.params.indexOf(entries[idx][0]);
          if (i >= 0 && typeof entries[idx][1] === "number") {
            x.engine_creature_param(h, i, entries[idx][1]);
          }
        }
        break;
      }
      case "call": {
        if (!this.creature) break;
        const i = this.creature.calls.indexOf(m.id);
        if (i >= 0) x.engine_play_call(h, i, m.pitch ?? NaN, m.amp ?? NaN);
        break;
      }
      case "stopCall":
        x.engine_stop_call(h);
        break;
    }
  }

  readHumanTelemetry() {
    const x = this.x, h = this.h;
    const p = x.engine_telemetry(h);
    const head = new Float64Array(this.mem, p, TELE_HEADER);
    const nArtic = head[11];
    const nPh = head[12];
    const nOr = head[13];
    const nScope = head[14];
    const len = TELE_HEADER + nArtic + 3 * (nPh + nOr) + 2 * nScope;
    const block = new Float64Array(this.mem, p, len);
    const areasStart = TELE_HEADER + nArtic;
    const areasLen = nPh + nOr;
    const areas = new Array(areasLen);
    for (let i = 0; i < areasLen; i++) areas[i] = block[areasStart + i];
    return {
      type: "telemetry",
      f0: block[3],
      voicing: block[4],
      outRms: block[6],
      velumPort: block[2],
      areas,
      load: this.load,
    };
  }

  readCreatureTelemetry() {
    const x = this.x, h = this.h, c = this.creature;
    if (!c) return null;
    const tubeSum = c.tubes.reduce((s, t) => s + 2 * t.n, 0);
    const len = 4 + c.params.length + tubeSum + c.sources.length;
    const b = new Float64Array(this.mem, x.engine_creature_telemetry(h), len);
    const outRms = b[1];
    let o = 4 + c.params.length;
    const areas = [];
    if (c.tubes.length > 0) {
      const n = c.tubes[0].n;
      for (let i = 0; i < n; i++) areas.push(b[o + i]);
    }
    return {
      type: "ctelemetry",
      outRms,
      areas,
      load: this.load,
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const ch0 = out[0];
    if (this.failed || !this.ready) {
      for (let c = 0; c < out.length; c++) out[c].fill(0);
      return true;
    }
    const t0 = Date.now();
    try {
      const p = this.x.engine_render(this.h, ch0.length);
      ch0.set(new Float32Array(this.mem, p, ch0.length));
    } catch (err) {
      ch0.fill(0);
      this.fail(err);
      return true;
    }
    for (let c = 1; c < out.length; c++) out[c].set(ch0);
    const dt = Date.now() - t0;
    const budget = (ch0.length / sampleRate) * 1000;
    this.load += 0.05 * (dt / budget - this.load);

    // Every 10 render quanta (~26-37 Hz) to keep mobile GC pressure low
    if (this.telemetryOn && !this.failed && (++this.blocks % 10 === 0)) {
      try {
        const msg = this.creature ? this.readCreatureTelemetry() : this.readHumanTelemetry();
        if (msg) this.port.postMessage(msg);
      } catch (err) {
        this.fail(err);
      }
    }
    return true;
  }
}

registerProcessor("chimera", ChimeraFaceProcessor);
`;
}
