#!/usr/bin/env python3
"""
Export canonical Nandu 4D GeoSupConvOrthoNet checkpoint to compact Web/TS assets
and generate golden numerical parity test fixture.

STRICTLY READ-ONLY on Nandu repository.
Outputs (inside CosmicFaceSinger):
  - public/models/geosup_conv_ortho_4d.json
  - public/models/geosup_conv_ortho_4d.bin
  - public/models/reference_projections_4d.json
  - tests/fixtures/nandu_golden_parity.json
"""

import json
import os
import sys
import numpy as np
import pandas as pd

NANDU_ROOT = "/home/santiago/repositorios/Nandu_SistemadeAdqusicionEMG"
MODEL_PATH = os.path.join(
    NANDU_ROOT, "EMG_desarrollo", "modelos", "campeon_geosup_conv_ortho_4d.pt"
)
PROJ_CSV_PATH = os.path.join(
    NANDU_ROOT, "EMG_desarrollo", "modelos", "proyecciones_campeon_geosup_conv_ortho_4d.csv"
)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
OUT_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "models")
OUT_FIXTURES_DIR = os.path.join(PROJECT_ROOT, "tests", "fixtures")

# Add Nandu deep_learning dir to path for read-only import
sys.path.insert(0, os.path.join(NANDU_ROOT, "EMG_desarrollo", "deep_learning"))
from realtime_facial_decoder_engine import (
    RealtimeDecoderEngine,
    GeoSupConvOrthoNet,
    VOCALES,
    CANON_REST_DIST_MM,
    DEADBAND_RATIO_CANALES,
    NORM_S_SCALES_6CH,
    NORM_S_WEIGHTS_6CH,
)


def align_padding(buf: bytearray, align: int = 8) -> None:
    rem = len(buf) % align
    if rem != 0:
        buf.extend(b"\x00" * (align - rem))


def pack_tensor(buf: bytearray, manifest: dict, name: str, arr: np.ndarray, dtype_str: str) -> None:
    align_padding(buf, 8)
    np_dtype = np.float32 if dtype_str == "float32" else np.float64
    arr_c = np.ascontiguousarray(arr, dtype=np_dtype)
    offset = len(buf)
    buf.extend(arr_c.tobytes())
    manifest[name] = {
        "offset": offset,
        "length": int(arr_c.size),
        "shape": [int(s) for s in arr_c.shape],
        "dtype": dtype_str,
    }


def make_synthetic_vowel_window(peak_ch: list, rng: np.random.Generator, center: float = 12.0, width: float = 4.2) -> np.ndarray:
    """Create a smooth bell-shaped (6, 25) gesture window centered near `center`."""
    t = np.arange(25, dtype=np.float64)
    env = np.exp(-0.5 * ((t - center) / width) ** 2)
    win = np.zeros((6, 25), dtype=np.float64)
    for c in range(6):
        amp = peak_ch[c] * (0.92 + 0.16 * rng.random())
        noise = rng.normal(0.0, 0.04, size=25)
        win[c] = np.maximum(0.0, amp * env + noise)
    return win


def main() -> None:
    os.makedirs(OUT_MODELS_DIR, exist_ok=True)
    os.makedirs(OUT_FIXTURES_DIR, exist_ok=True)

    print(f"[EXPORT] Loading canonical Nandu 4D model: {MODEL_PATH}")
    engine = RealtimeDecoderEngine(
        model_path=MODEL_PATH,
        proyecciones_path=PROJ_CSV_PATH,
        n_canales=6,
        target_len=25,
    )
    if not engine.ckpt or engine.iso_cache is None:
        raise RuntimeError("Failed to load Nandu 4D checkpoint or iso_cache")

    ckpt = engine.ckpt
    iso = engine.iso_cache

    print(f"[EXPORT] latent_dim={engine.latent_dim}, feature_version={engine.feature_version}")
    print(f"[EXPORT] X_anchor={iso['X_anchor'].shape}, D_geo={iso['D_geo'].shape}, W_enc={ckpt['W_enc'].shape}")

    # Pack binary weights (float32 for large anchor/distance matrices, float64 for small critical arrays)
    # 8-byte aligned so Float32Array/Float64Array views work directly in JS/TS.
    buf = bytearray()
    tensors = {}

    pack_tensor(buf, tensors, "X_anchor", iso["X_anchor"], "float32")
    pack_tensor(buf, tensors, "D_geo", iso["D_geo"], "float32")
    pack_tensor(buf, tensors, "col_RowMean", iso["col_RowMean"], "float64")
    pack_tensor(buf, tensors, "grand_mean", np.array([iso["grand_mean"]]), "float64")
    pack_tensor(buf, tensors, "proj_vecs", iso["proj_vecs"], "float64")
    pack_tensor(buf, tensors, "ch_mean", np.asarray(ckpt["ch_mean"]).reshape(6), "float64")
    pack_tensor(buf, tensors, "ch_std", np.asarray(ckpt["ch_std"]).reshape(6), "float64")
    pack_tensor(buf, tensors, "mu", np.asarray(ckpt["mu"]).reshape(-1), "float64")
    pack_tensor(buf, tensors, "W_enc", np.asarray(ckpt["W_enc"]), "float64")
    pack_tensor(buf, tensors, "gmm_means", np.asarray(ckpt["gmm_means"]), "float64")
    pack_tensor(buf, tensors, "inv_pooled_cov", np.asarray(ckpt["inv_pooled_cov"]), "float64")
    pack_tensor(buf, tensors, "pooled_cov", np.asarray(ckpt["gmm_covariances"][0]), "float64")

    bin_path = os.path.join(OUT_MODELS_DIR, "geosup_conv_ortho_4d.bin")
    with open(bin_path, "wb") as f:
        f.write(buf)
    print(f"[EXPORT] Wrote {bin_path} ({len(buf):,} bytes)")

    baseline_stats = {
        k: float(v) for k, v in ckpt.get("baseline_stats", {}).items()
    }
    canon_rest_dist_mm = [
        float(x) for x in ckpt.get("canon_rest_dist_mm", CANON_REST_DIST_MM)
    ]
    deadband_ratio_canales = [
        float(x) for x in ckpt.get("deadband_ratio_canales", DEADBAND_RATIO_CANALES)
    ]
    s_scales = [
        float(x) for x in ckpt.get("s_scales", NORM_S_SCALES_6CH)
    ]
    s_weights = [
        float(x) for x in ckpt.get("s_weights", NORM_S_WEIGHTS_6CH)
    ]
    cluster_to_vocal = {
        str(k): int(v) for k, v in engine.cluster_to_vocal.items()
    }

    metadata = {
        "version": "1.0.0",
        "modelName": str(ckpt.get("nombre", "campeon_geosup_conv_ortho_4d")),
        "featureVersion": int(engine.feature_version),
        "latentDim": int(engine.latent_dim),
        "nChannels": int(engine.n_canales),
        "targetLen": int(engine.target_len),
        "kIso": int(ckpt.get("k_iso", 16)),
        "nAnchor": int(iso["X_anchor"].shape[0]),
        "featDim": int(ckpt["W_enc"].shape[0]),
        "isoDim": int(iso["proj_vecs"].shape[1]),
        "uBajo": float(engine.u_bajo),
        "uAlto": float(engine.u_alto),
        "vowels": list(VOCALES),
        "clusterToVocal": cluster_to_vocal,
        "baselineStats": baseline_stats,
        "canonRestDistMm": canon_rest_dist_mm,
        "deadbandRatioCanales": deadband_ratio_canales,
        "sScales": s_scales,
        "sWeights": s_weights,
        "shiftHybridMs": float(ckpt.get("shift_hybrid_ms", 70.934)),
        "shiftCentroidMs": float(ckpt.get("shift_centroid_ms", 64.474)),
        "shiftCfd55Ms": float(ckpt.get("shift_cfd55_ms", 268.499)),
        "shiftOnsetMs": float(ckpt.get("shift_onset_ms", 416.499)),
        "weightsFile": "geosup_conv_ortho_4d.bin",
        "weightsBytes": len(buf),
        "tensors": tensors,
    }

    json_path = os.path.join(OUT_MODELS_DIR, "geosup_conv_ortho_4d.json")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(metadata, f, indent=2)
    print(f"[EXPORT] Wrote {json_path}")

    # Export reference projections for LatentRadarCanvas
    df = pd.read_csv(PROJ_CSV_PATH)
    points = []
    for _, row in df.iterrows():
        v = str(row["Vocal"]).strip().upper()
        if v not in VOCALES:
            continue
        points.append({
            "z1": round(float(row["Z1"]), 5),
            "z2": round(float(row["Z2"]), 5),
            "z3": round(float(row["Z3"]), 5) if "Z3" in df.columns else 0.0,
            "z4": round(float(row["Z4"]), 5) if "Z4" in df.columns else 0.0,
            "vowel": v,
        })

    centroids = []
    gmm_means = np.asarray(ckpt["gmm_means"], dtype=np.float64)
    for i, v in enumerate(VOCALES):
        centroids.append({
            "vowel": v,
            "z1": round(float(gmm_means[i, 0]), 6),
            "z2": round(float(gmm_means[i, 1]), 6),
            "z3": round(float(gmm_means[i, 2]), 6),
            "z4": round(float(gmm_means[i, 3]), 6),
        })

    ref_proj = {
        "modelName": metadata["modelName"],
        "count": len(points),
        "centroids": centroids,
        "points": points,
    }
    ref_path = os.path.join(OUT_MODELS_DIR, "reference_projections_4d.json")
    with open(ref_path, "w", encoding="utf-8") as f:
        json.dump(ref_proj, f, separators=(",", ":"))
    print(f"[EXPORT] Wrote {ref_path} ({len(points)} points)")

    # Generate golden parity fixture (30 windows: 5 per vowel + 5 rest/edge cases)
    rng = np.random.default_rng(42)
    X_anchor = iso["X_anchor"]
    anchor_preds, _, _ = engine.encode_and_predict_window(X_anchor, return_rest_prob=False)

    # Pick 5 diverse anchor windows per vowel (sorted by peak S)
    samples = []
    for v_idx, v_name in enumerate(VOCALES):
        idxs = np.where(anchor_preds == v_idx)[0]
        if len(idxs) >= 5:
            step = max(1, len(idxs) // 5)
            chosen = [idxs[i * step] for i in range(5)]
            for j, a_idx in enumerate(chosen):
                x150 = X_anchor[a_idx].astype(np.float64)
                samples.append((f"{v_name}_{j+1}", v_name, x150))
        else:
            # Fallback to realistic synthetic gesture
            profiles = {
                "A": [13.0, 2.0, 0.2, 0.5, 0.4, 0.6],
                "E": [6.5, 4.8, 0.2, 1.2, 1.0, 0.8],
                "I": [1.8, 7.2, 0.1, 2.1, 1.8, 0.9],
                "O": [5.5, 0.2, 3.8, 0.2, 0.2, 0.3],
                "U": [2.2, 0.1, 4.4, 0.1, 0.1, 0.2],
            }
            for j in range(5):
                win = make_synthetic_vowel_window(profiles[v_name], rng, center=9.0 + j * 1.5)
                samples.append((f"{v_name}_{j+1}", v_name, win.reshape(-1)))

    # 5 rest / edge-case windows (including shifted off-center gesture and low-amplitude)
    samples.append(("REST_zero", "REST", np.zeros(150, dtype=np.float64)))
    samples.append(("REST_tiny_noise", "REST", np.maximum(0.0, rng.normal(0.05, 0.08, size=150))))
    samples.append(("REST_below_gate", "REST", make_synthetic_vowel_window([1.1, 0.6, 0.3, 0.1, 0.1, 0.1], rng).reshape(-1)))
    # Shifted /O/ peaking early (sample 6) to test align_window_to_kinematic_peak
    samples.append(("EDGE_O_early", "O", make_synthetic_vowel_window([5.2, 0.1, 3.9, 0.1, 0.1, 0.2], rng, center=6.0, width=3.2).reshape(-1)))
    # /E/ with clear jaw opening (ap >= 4.0) and moderate smile (tests tie-breaker path)
    samples.append(("EDGE_E_jaw", "E", make_synthetic_vowel_window([5.0, 5.2, 0.3, 1.4, 1.1, 0.7], rng, center=16.5, width=3.8).reshape(-1)))

    # Verify float32 quantization impact on X_anchor and D_geo
    iso_f32 = {
        "X_anchor": iso["X_anchor"].astype(np.float32).astype(np.float64),
        "D_geo": iso["D_geo"].astype(np.float32).astype(np.float64),
        "col_RowMean": iso["col_RowMean"],
        "grand_mean": iso["grand_mean"],
        "proj_vecs": iso["proj_vecs"],
    }

    cases = []
    max_z_err_f32 = 0.0
    max_p_err_f32 = 0.0
    for cid, label, x150 in samples:
        pred, probs, Z = engine.encode_and_predict_window(x150, return_rest_prob=False)
        pred_r, _, _ = engine.encode_and_predict_window(x150, return_rest_prob=True)
        _, peak_s = engine._preprocess_window_anti_bias_i(x150.reshape(1, 6, 25))

        # Check float32 iso_cache drift
        orig_iso = engine.iso_cache
        engine.iso_cache = iso_f32
        pred_32, probs_32, Z_32 = engine.encode_and_predict_window(x150, return_rest_prob=False)
        engine.iso_cache = orig_iso

        max_z_err_f32 = max(max_z_err_f32, float(np.max(np.abs(Z - Z_32))))
        max_p_err_f32 = max(max_p_err_f32, float(np.max(np.abs(probs - probs_32))))
        if int(pred[0]) != int(pred_32[0]):
            raise RuntimeError(f"Float32 iso_cache changed prediction for {cid}: {pred[0]} vs {pred_32[0]}")

        cases.append({
            "id": cid,
            "label": label,
            "x150": [float(v) for v in x150],
            "peakS": float(peak_s[0]),
            "Z": [float(v) for v in Z[0]],
            "probs": [float(v) for v in probs[0]],
            "pred": int(pred[0]),
            "predWithRest": int(pred_r[0]),
        })

    print(f"[EXPORT] Verified float32 iso_cache drift: max|dZ|={max_z_err_f32:.3e}, max|dP|={max_p_err_f32:.3e}")

    fixture = {
        "modelName": metadata["modelName"],
        "count": len(cases),
        "float32MaxZErr": max_z_err_f32,
        "float32MaxProbErr": max_p_err_f32,
        "cases": cases,
    }
    fixture_path = os.path.join(OUT_FIXTURES_DIR, "nandu_golden_parity.json")
    with open(fixture_path, "w", encoding="utf-8") as f:
        json.dump(fixture, f, indent=2)
    print(f"[EXPORT] Wrote {fixture_path} ({len(cases)} cases)")


if __name__ == "__main__":
    main()
