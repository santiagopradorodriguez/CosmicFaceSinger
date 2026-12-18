/**
 * Virtual Face Gesture Simulator
 * Produces realistic canonical 6-channel trajectories, head pose, and eyebrow cues
 * for A / E / I / O / U and auto-singing sequences so Cosmic Face Singer works 100%
 * smoothly without a physical webcam.
 */

import type { VowelId, VowelOrRest } from '../types/contracts';
import { computeWeightedKinematicNormS, type Channels6 } from './facialChannels';
import type { HeadPoseAngles } from './procrustesKabsch';

export interface VirtualFaceSnapshot {
  timestampMs: number;
  detected: boolean;
  targetVowel: VowelOrRest;
  channels6: Channels6;
  kinematicNormS: number;
  jawOpen: number;
  smileWidth: number;
  lipRoundness: number;
  eyebrowLift: number;
  headPose: HeadPoseAngles;
  calibrated: boolean;
  fps: number;
}

/**
 * Canonical 6-channel gesture prototypes in mm (matching Nandu's training distribution):
 * [CH0: jawOpen, CH1: smile, CH2: orbicular, CH3: cheek, CH4: malar, CH5: masseter]
 */
export const VIRTUAL_VOWEL_PROFILES: Record<VowelOrRest, Channels6> = {
  A: [13.2, 1.4, 0.1, 0.4, 0.3, 0.5],
  E: [6.4, 4.9, 0.1, 1.2, 1.0, 0.7],
  I: [1.6, 7.1, 0.05, 2.0, 1.8, 0.9],
  O: [5.4, 0.1, 3.85, 0.1, 0.1, 0.25],
  U: [2.1, 0.05, 4.35, 0.05, 0.05, 0.15],
  '---': [0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
};

const AUTO_SEQUENCE: VowelId[] = ['A', 'E', 'I', 'O', 'U', 'O', 'E', 'A'];

export class VirtualFaceSimulator {
  private targetVowel: VowelOrRest = '---';
  private autoSequence = false;
  private sequenceStepMs = 1500;
  private sequenceStartMs = 0;

  private currentCh: Channels6 = [0, 0, 0, 0, 0, 0];
  private targetPitchDeg = 0;
  private targetYawDeg = 0;
  private targetRollDeg = 0;
  private targetEyebrowLift = 0;
  private currentPose: HeadPoseAngles = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };
  private currentBrow = 0;

  private lastMs = 0;
  private manualHold = false;

  public setTargetVowel(vowel: VowelOrRest, hold = true): void {
    this.autoSequence = false;
    this.targetVowel = vowel;
    this.manualHold = hold && vowel !== '---';
  }

  public getTargetVowel(): VowelOrRest {
    return this.targetVowel;
  }

  public setAutoSequence(enabled: boolean, nowMs = performance.now()): void {
    this.autoSequence = enabled;
    this.manualHold = false;
    if (enabled) {
      this.sequenceStartMs = nowMs;
    } else {
      this.targetVowel = '---';
    }
  }

  public isAutoSequence(): boolean {
    return this.autoSequence;
  }

  public setHeadPose(pose: Partial<HeadPoseAngles>): void {
    if (pose.yawDeg !== undefined) this.targetYawDeg = pose.yawDeg;
    if (pose.pitchDeg !== undefined) this.targetPitchDeg = pose.pitchDeg;
    if (pose.rollDeg !== undefined) this.targetRollDeg = pose.rollDeg;
  }

  public setEyebrowLift(lift01: number): void {
    this.targetEyebrowLift = Math.max(0, Math.min(1, lift01));
  }

  public calibrateRest(): void {
    this.currentCh = [0, 0, 0, 0, 0, 0];
    this.currentBrow = 0;
    this.currentPose = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };
  }

  public step(nowMs = performance.now()): VirtualFaceSnapshot {
    const dt = this.lastMs > 0 ? Math.min(0.1, Math.max(0.001, (nowMs - this.lastMs) / 1000.0)) : 1 / 60;
    this.lastMs = nowMs;

    if (this.autoSequence) {
      const elapsed = Math.max(0, nowMs - this.sequenceStartMs);
      const idx = Math.floor(elapsed / this.sequenceStepMs) % AUTO_SEQUENCE.length;
      this.targetVowel = AUTO_SEQUENCE[idx];
      // Gentle musical sway during auto-singing
      const tSec = nowMs / 1000;
      this.targetPitchDeg = Math.sin(tSec * 0.65) * 14;
      this.targetYawDeg = Math.cos(tSec * 0.42) * 8;
      this.targetRollDeg = Math.sin(tSec * 0.5) * 4;
      this.targetEyebrowLift = 0.25 + 0.2 * Math.sin(tSec * 1.3);
    }

    const proto = VIRTUAL_VOWEL_PROFILES[this.targetVowel];
    const tSec = nowMs / 1000.0;
    const rate = 1.0 - Math.exp(-dt * 11.0); // smooth ~90ms articulatory transition

    for (let i = 0; i < 6; i++) {
      // Subtle organic micro-breathing modulation when articulating
      const tremor =
        this.targetVowel === '---'
          ? 0.0
          : Math.sin(tSec * (2.6 + i * 0.7) + i) * proto[i] * 0.025;
      const tgt = Math.max(0, proto[i] + tremor);
      this.currentCh[i] = this.currentCh[i] + (tgt - this.currentCh[i]) * rate;
    }

    const poseRate = 1.0 - Math.exp(-dt * 6.0);
    this.currentPose = {
      yawDeg: this.currentPose.yawDeg + (this.targetYawDeg - this.currentPose.yawDeg) * poseRate,
      pitchDeg: this.currentPose.pitchDeg + (this.targetPitchDeg - this.currentPose.pitchDeg) * poseRate,
      rollDeg: this.currentPose.rollDeg + (this.targetRollDeg - this.currentPose.rollDeg) * poseRate,
    };
    this.currentBrow = this.currentBrow + (this.targetEyebrowLift - this.currentBrow) * poseRate;

    const chCopy: Channels6 = [
      this.currentCh[0],
      this.currentCh[1],
      this.currentCh[2],
      this.currentCh[3],
      this.currentCh[4],
      this.currentCh[5],
    ];
    const s = computeWeightedKinematicNormS(chCopy);

    return {
      timestampMs: nowMs,
      detected: true,
      targetVowel: this.targetVowel,
      channels6: chCopy,
      kinematicNormS: s,
      jawOpen: Math.max(0, Math.min(1, chCopy[0] / 14.0)),
      smileWidth: Math.max(0, Math.min(1, chCopy[1] / 7.5)),
      lipRoundness: Math.max(0, Math.min(1, chCopy[2] / 4.8)),
      eyebrowLift: this.manualHold ? Math.max(this.currentBrow, 0.0) : this.currentBrow,
      headPose: { ...this.currentPose },
      calibrated: true,
      fps: 60,
    };
  }
}
