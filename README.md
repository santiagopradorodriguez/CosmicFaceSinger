# Cosmic Face Singer

Real-time facial-gesture singing synthesizer combining:

- 6-channel biomechanical facial kinematics and 4D GeoSupConvOrthoNet vowel decoding (from Nandu EMG)
- MusicalBrain with Autotune scale quantization, Hold-to-Climb, Head-Theremin, eyebrow vibrato, and Web MIDI / QWERTY hybrid performance
- Physical vocal tract synthesis via **chimera-vocal-synth** (Rust compiled to WebAssembly, running inside an AudioWorklet with zero `SharedArrayBuffer` requirement)
- Interactive Cosmic Cyber visualization (`CosmicPuppetCanvas` and `LatentRadarCanvas`)

## Development

```bash
npm install
npm run dev
```

## Build & Test

```bash
npx tsc --noEmit
npm test
npm run build
```

## Desktop Launcher (Linux)

```bash
./desktop/build_desktop.sh
./desktop/cosmic-face-singer
```

Pass `--check` to run a non-GUI smoke test:

```bash
./desktop/cosmic-face-singer --check
```

## GitHub Pages Deployment

The workflow `.github/workflows/deploy-pages.yml` builds `dist/` (including `public/wasm/chimera.wasm` and `public/models/`) using relative paths (`base: './'`) and deploys to GitHub Pages.

## Attribution

Vocal tract synthesis engine powered by [chimera-vocal-synth](https://github.com/jamesondh/chimera-vocal-synth) by Jameson Hodge, licensed under the MIT License. See [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md).
