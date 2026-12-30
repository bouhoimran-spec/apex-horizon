# APEX HORIZON — 3D Coastal Supercar Racing

A standalone, **100% offline**, single-file HTML5 / Three.js WebGL2 3D coastal supercar racing & optional police chase game (`dist/index.html`, ~1 MB, zero external assets/URLs), engineered for 60 FPS mobile WebView and desktop browsers.

## Features

- **Pure Racing Default (`RACE`)**: 6-car coastal supercar race against 5 competitive AI rivals with distinct metallic clearcoat paints, live `1/6` position HUD, 4-sector checkpoints, 3-lap finish podium standings, and optional 1-tap `CHASE` toggle for Police Interceptor pursuits (1★–5★ Wanted levels, volumetric strobes, Doppler sirens).
- **AAA Mobile WebGL2 Visuals**:
  - Physical clearcoat car paint (`clearcoat: 1.0`) with pre-filtered `PMREMGenerator` sky/city reflections across Day, Sunset, and zero-light-pollution Aurora Night.
  - Real planar `THREE.Reflector` wet-road reflections blended at ~38% over dark charcoal fine-grain asphalt.
  - Drift tire smoke, persistent skid marks, golden-orange guardrail scrape sparks, wet-road tire water spray behind player and rival supercars, dual-exhaust blue/orange N2O afterburner flames, dynamic FOV boost (`60° → 76°`), subtle peripheral speed lines, and high-speed micro camera shake.
  - Selective HDR Bloom (threshold ~0.85) targeting taillights, N2O flames, night streetlamps, and sunset sun glare + soft coastal horizon fog.
- **Unified 3D Coastal Circuit**: One continuous 3D spline driving the roadbed, curbs, guardrails, hollow coastal headland tunnel, elevated bay bridge, jump ramps, ocean shoreline, and AI vehicles.
- **Zero-Asset Procedural Web Audio**: Multi-harmonic racing engine RPM synthesizer, gear-shift turbo flutter & exhaust pops, drift tire screech, N2O whoosh, impact thumps, and Doppler sirens with instant top-bar `SFX / MUTE` toggle.
- **Mobile Portrait & Android WebView Ready**: Responsive portrait chase camera (`+1.2` back, `+0.35` up) clearing minimal corner touch controls, optional tilt steering, and `window.NAPMultiplayerBridge` for Android Nearby Connections.

## Quick Start

Open `dist/index.html` directly in any WebGL2 browser (or embed inside an Android WebView) — no server or internet connection required.

### Rebuild Single-File Offline Bundle

```bash
node build.mjs
```

Outputs the standalone offline bundle to `dist/index.html`.
