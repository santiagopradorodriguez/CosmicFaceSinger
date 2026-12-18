/**
 * Adaptive 1D/2D/3D One-Euro Filter (Casiez et al.)
 * Exact TypeScript port of Nandu's OneEuroLandmarkFilter3D:
 *   f_c(t) = f_{c,min} + beta * |dx/dt|
 * Keeps resting landmarks rock-solid (f_min = 0.85 Hz) while opening bandwidth
 * instantaneously (> 18 Hz) during fast articulatory gestures.
 */

export interface OneEuroOptions {
  fMin?: number;
  beta?: number;
  fD?: number;
}

export class OneEuroLandmarkFilter3D {
  public readonly fMin: number;
  public readonly beta: number;
  public readonly fD: number;

  private xPrev: Float64Array | null = null;
  private dxPrev: Float64Array | null = null;
  private tPrev: number | null = null;

  constructor(options: OneEuroOptions = {}) {
    this.fMin = options.fMin ?? 0.85;
    this.beta = options.beta ?? 0.055;
    this.fD = options.fD ?? 1.0;
  }

  public reset(): void {
    this.xPrev = null;
    this.dxPrev = null;
    this.tPrev = null;
  }

  private static alpha(dt: number, fc: number): number {
    const tau = 1.0 / (2.0 * Math.PI * Math.max(fc, 1e-4));
    return 1.0 / (1.0 + tau / Math.max(dt, 1e-4));
  }

  /**
   * Filter a flat array of coordinates in place-safe fashion (returns a new Float64Array).
   * @param values Flattened coordinates (e.g., length 1, or N*2, or N*3)
   * @param tNowSec Current timestamp in seconds
   */
  public filterFlat(values: ArrayLike<number>, tNowSec?: number): Float64Array {
    const n = values.length;
    const now = tNowSec ?? performance.now() / 1000.0;

    if (!this.xPrev || !this.dxPrev || this.xPrev.length !== n || this.tPrev === null) {
      const out = new Float64Array(n);
      for (let i = 0; i < n; i++) out[i] = values[i];
      this.xPrev = out.slice();
      this.dxPrev = new Float64Array(n);
      this.tPrev = now;
      return out;
    }

    let dt = now - this.tPrev;
    if (dt <= 1e-5 || dt > 1.0) {
      dt = 1.0 / 30.0;
    }
    this.tPrev = now;

    const aD = OneEuroLandmarkFilter3D.alpha(dt, this.fD);
    const out = new Float64Array(n);

    for (let i = 0; i < n; i++) {
      const x = values[i];
      const xP = this.xPrev[i];
      const dxRaw = (x - xP) / dt;
      const dxHat = aD * dxRaw + (1.0 - aD) * this.dxPrev[i];
      const fc = this.fMin + this.beta * Math.abs(dxHat);
      const aX = OneEuroLandmarkFilter3D.alpha(dt, fc);
      const xHat = aX * x + (1.0 - aX) * xP;

      this.xPrev[i] = xHat;
      this.dxPrev[i] = dxHat;
      out[i] = xHat;
    }

    return out;
  }

  /**
   * Convenience wrapper for 2D or 3D landmark arrays: Array<[x,y]> or Array<[x,y,z]>.
   */
  public filterPoints(points: Array<readonly number[]>, tNowSec?: number): number[][] {
    if (points.length === 0) return [];
    const dim = points[0].length;
    const flat = new Float64Array(points.length * dim);
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      for (let d = 0; d < dim; d++) {
        flat[i * dim + d] = p[d];
      }
    }
    const filtered = this.filterFlat(flat, tNowSec);
    const out: number[][] = new Array(points.length);
    for (let i = 0; i < points.length; i++) {
      const row: number[] = new Array(dim);
      for (let d = 0; d < dim; d++) {
        row[d] = filtered[i * dim + d];
      }
      out[i] = row;
    }
    return out;
  }

  public filterScalar(value: number, tNowSec?: number): number {
    return this.filterFlat([value], tNowSec)[0];
  }
}
