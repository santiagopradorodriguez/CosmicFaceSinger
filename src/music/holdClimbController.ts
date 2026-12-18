import type { ScaleId, SoloPitchBehavior } from '../types/contracts';
import { scaleDegreeToMidi } from './scales';

export interface HoldClimbOutput {
  degreeFloat: number;
  degreeIndex: number;
  targetMidiNote: number;
  climbProgress: number;
  holding: boolean;
}

export interface HoldClimbParams {
  active: boolean;
  behavior: SoloPitchBehavior;
  rootMidi: number;
  scaleId: ScaleId;
  climbRateStepsPerSec: number;
  climbRangeSteps: number;
  headPitchDeg: number;
  dtSec: number;
}

/**
 * Mode 2 (solo-gesture) pitch controller.
 * - hold-climb: sustaining a vocal gesture starts at rootMidi and climbs quantized
 *   scale degrees at climbRateStepsPerSec up to climbRangeSteps. On release,
 *   gently descends back to degree 0.
 * - head-theremin: maps headPitchDeg smoothly to quantized scale degrees.
 */
export class HoldClimbController {
  private degreeFloat = 0;
  private releaseHangSec = 0;
  private wasActive = false;

  reset(): void {
    this.degreeFloat = 0;
    this.releaseHangSec = 0;
    this.wasActive = false;
  }

  getProgress(climbRangeSteps: number): number {
    const range = Math.max(1, climbRangeSteps);
    return Math.max(0, Math.min(1, this.degreeFloat / range));
  }

  update(params: HoldClimbParams): HoldClimbOutput {
    const {
      active,
      behavior,
      rootMidi,
      scaleId,
      climbRateStepsPerSec,
      climbRangeSteps,
      headPitchDeg,
      dtSec,
    } = params;

    const safeDt = Math.max(0, Math.min(0.25, dtSec));
    const range = Math.max(1, Math.round(climbRangeSteps));
    const rate = Math.max(0.1, climbRateStepsPerSec);

    if (behavior === 'head-theremin') {
      // Map -15 deg (low) .. +20 deg (high) -> 0 .. range
      const norm = Math.max(0, Math.min(1, (headPitchDeg + 15) / 35));
      const targetDeg = norm * range;
      const alpha = 1 - Math.exp(-safeDt / 0.06);
      this.degreeFloat += (targetDeg - this.degreeFloat) * alpha;
      this.wasActive = active;
      const degreeIndex = Math.max(0, Math.min(range, Math.round(this.degreeFloat)));
      return {
        degreeFloat: this.degreeFloat,
        degreeIndex,
        targetMidiNote: scaleDegreeToMidi(degreeIndex, rootMidi, scaleId),
        climbProgress: norm,
        holding: active,
      };
    }

    // hold-climb behavior
    if (active) {
      if (!this.wasActive && this.degreeFloat < 0.35) {
        this.degreeFloat = 0;
      }
      this.releaseHangSec = 0.14;
      this.degreeFloat = Math.min(range, this.degreeFloat + rate * safeDt);
    } else {
      if (this.releaseHangSec > 0) {
        this.releaseHangSec = Math.max(0, this.releaseHangSec - safeDt);
      } else {
        // Gentle descent back to root when released
        const decayRate = Math.max(2.2, rate * 2.1);
        this.degreeFloat = Math.max(0, this.degreeFloat - decayRate * safeDt);
      }
    }

    this.wasActive = active;
    const degreeIndex = Math.max(0, Math.min(range, Math.floor(this.degreeFloat)));
    const climbProgress = Math.max(0, Math.min(1, this.degreeFloat / range));

    return {
      degreeFloat: this.degreeFloat,
      degreeIndex,
      targetMidiNote: scaleDegreeToMidi(degreeIndex, rootMidi, scaleId),
      climbProgress,
      holding: active,
    };
  }
}
