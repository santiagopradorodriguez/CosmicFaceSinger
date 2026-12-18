# Cosmic Face Singer - Art Direction

## Concept
A deep-space holographic vocal synthesizer cockpit merging the canonical Nandu 4D vowel latent space with an interactive midsagittal physical vocal-tract avatar ("El Muneco"). The interface prioritizes dark-room readability, zero panel overlap across desktop viewports (`1440x900` and `1024x768`), high-contrast telemetry, and 60fps Canvas2D rendering.

## Color System

### Surfaces & Atmosphere
- Deep space void: `#050711`
- Nebula indigo gradient stops: `#0A1024`, `#101736`, `#070B19`
- Dark glass panel surface: `rgba(11, 17, 36, 0.85)`
- Elevated glass surface: `rgba(16, 25, 52, 0.90)`
- Recessed well / canvas backdrop: `rgba(4, 6, 14, 0.92)`
- Hairline border (neutral): `rgba(102, 252, 241, 0.16)`
- Hairline border (active): `rgba(102, 252, 241, 0.48)`

### Typography & Ink
- Display font: `'Orbitron', 'Space Grotesk', system-ui, sans-serif`
- UI body font: `'Space Grotesk', system-ui, sans-serif`
- Telemetry / mono font: `'JetBrains Mono', ui-monospace, SFMono-Regular, monospace`
- Primary text: `#EBF4FF`
- Secondary text: `#9CB0D1`
- Muted label text: `#667899`

### Canonical Nandu Vowel Palette (Cyber-Neon)
| Vowel | Hex | RGB | Semantic Role |
|---|---|---|---|
| `A` | `#FF3355` | `255, 51, 85` | Open low front/central resonance |
| `E` | `#00D4FF` | `0, 212, 255` | Mid front articulation |
| `I` | `#22FF88` | `34, 255, 136` | High front palatal focus |
| `O` | `#B44CFF` | `180, 76, 255` | Mid back rounded cavity |
| `U` | `#FFB820` | `255, 184, 32` | High back rounded lip protrusion |
| `---` | `#66FCF1` | `102, 252, 241` | Neutral rest / telemetry cyan |

## Layout Architecture
CSS Grid cockpit (`height: 100dvh; overflow: hidden` on desktop viewports, graceful scroll fallback below `900px`):
1. **Top Control Bar** (`56px` height): wordmark, dual performance mode switcher, Chimera voice preset, scale/root controls, record, panic/mute, architecture drawer trigger.
2. **Main Stage** (3-column responsive grid):
   - Left column (`280px`..`320px`): Camera HUD, cyber landmark overlay, 6 kinematic channel bars (`CH0..CH5`), calibration, simulator controls, virtual vowel pads.
   - Center column (`1fr`): "El Muneco" (`CosmicPuppetCanvas`) primary hero stage with direct oral-cavity pointer manipulation, pitch halo, hold-to-climb radial gauge, and mini-oscilloscope.
   - Right column (`280px`..`340px`): 2D Latent Radar (`LatentRadarCanvas`) + compact Musical Controls panel.
3. **Bottom Dock** (`136px`..`152px`): `CyberKeyboardDock` 2-octave interactive piano, QWERTY hints, Web MIDI badge, and quick vowel pads.

## Responsive Breakpoints
- `>= 1280px`: Full 3-column cockpit (`300px 1fr 320px`) with zero scrolling at `1440x900`.
- `1024px - 1279px`: Compact 3-column cockpit (`260px 1fr 270px`), tighter padding and font scales so all controls remain unobstructed at `1024x768`.
- `< 1024px`: Stacked responsive flow with vertical scrolling.

## Visual Signature
- Subtle multi-layer starfield and radial nebula glow behind glass panels via pure CSS pseudo-elements (zero bitmap dependencies).
- Crisp neon hairline borders with subtle corner ticks on hero panels.
- Zero emoji iconography: use clean geometric SVGs, typography, and color-coded status indicators.
- Motion honors `prefers-reduced-motion`.

## Canvas Components

### `CosmicPuppetCanvas` ("El Muneco")
- HiDPI (`devicePixelRatio`) Canvas2D midsagittal cutaway of a cyber-holographic human head.
- Wireframe cranium, cervical spine guide, reactive cosmic pitch halo, articulated jaw (`jawAngle`), upper/lower lips (`lipDiameter`, `lipProtrusion`), tongue contour and airway (`tongueIndex`, `tongueDiameter`, or real `tractProfile`), nasal cavity and soft palate/velum (`velum`), pulsing glottis (`glottisFreqHz`, `voicing`).
- Acoustic emission arcs and subtle particles scaled by `amplitudeRms` and tinted by active vowel color.
- Radial arc gauge around the cranium displaying `climbProgress` (`0..1`).
- Crisp corner HUD badges: active vowel, quantized note (`C4`, `D#4`, etc.), glottis frequency, and integrated live mini-oscilloscope (`waveform`).
- Pointer drag inside the oral cavity directly overrides the tract via `onManualTractOverride(tongueIndex, tongueDiameter, lipDiameter)` and releases via `onManualTractEnd()`.

### `LatentRadarCanvas`
- HiDPI (`devicePixelRatio`) Canvas2D polar radar plotting `(Z1, Z2)` from the Nandu 4D latent space.
- Concentric telemetry rings, crosshair axes, soft glowing Voronoi-like / radial decision zones around centroids `A, E, I, O, U`.
- Optional `referencePoints` cloud and custom `centroids` with canonical Nandu defaults.
- Live luminous trajectory trail decaying smoothly over time, highlighting the current active point and dominant vowel lock ring.
