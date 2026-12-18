import type { MidiStatus } from '../types/contracts';

interface HeldNote {
  midi: number;
  velocity: number;
}

export type MidiNoteCallback = (midi: number, velocity: number) => void;
export type MidiStatusCallback = (status: MidiStatus) => void;

interface MidiAccessLike {
  inputs: { values: () => Iterable<MidiInputLike> };
  onstatechange: ((ev: unknown) => void) | null;
}

interface MidiInputLike {
  name?: string | null;
  onmidimessage: ((ev: { data: Uint8Array | null }) => void) | null;
}

/**
 * Manages both hardware Web MIDI API inputs and virtual QWERTY/UI piano notes
 * with LIFO monophonic lead priority for singing synthesis.
 */
export class MidiController {
  private heldNotes: HeldNote[] = [];
  private status: MidiStatus = {
    supported: false,
    connected: false,
    deviceNames: [],
  };
  private midiAccess: MidiAccessLike | null = null;
  private statusListeners = new Set<MidiStatusCallback>();
  private noteOnListeners = new Set<MidiNoteCallback>();
  private noteOffListeners = new Set<(midi: number) => void>();

  async init(): Promise<MidiStatus> {
    if (typeof navigator === 'undefined') {
      return this.getStatus();
    }
    const nav = navigator as Navigator & {
      requestMIDIAccess?: (opts?: { sysex?: boolean }) => Promise<MidiAccessLike>;
    };
    if (typeof nav.requestMIDIAccess !== 'function') {
      this.status = { supported: false, connected: false, deviceNames: [] };
      this.emitStatus();
      return this.getStatus();
    }

    try {
      const access = await nav.requestMIDIAccess({ sysex: false });
      this.midiAccess = access as unknown as MidiAccessLike;
      this.status.supported = true;
      this.bindInputs();
      access.onstatechange = () => this.bindInputs();
    } catch {
      this.status = { supported: true, connected: false, deviceNames: [] };
      this.emitStatus();
    }
    return this.getStatus();
  }

  private bindInputs(): void {
    if (!this.midiAccess) return;
    const names: string[] = [];
    for (const input of this.midiAccess.inputs.values()) {
      names.push(input.name || 'MIDI Device');
      input.onmidimessage = (ev) => {
        if (!ev.data || ev.data.length < 2) return;
        const statusByte = ev.data[0] & 0xf0;
        const note = ev.data[1];
        const vel = ev.data.length > 2 ? ev.data[2] : 0;
        if (statusByte === 0x90 && vel > 0) {
          this.noteOn(note, vel / 127);
        } else if (statusByte === 0x80 || (statusByte === 0x90 && vel === 0)) {
          this.noteOff(note);
        }
      };
    }
    this.status = {
      ...this.status,
      supported: true,
      connected: names.length > 0,
      deviceNames: names,
    };
    this.emitStatus();
  }

  noteOn(midi: number, velocity = 0.85): void {
    const cleanMidi = Math.max(24, Math.min(96, Math.round(midi)));
    const cleanVel = Math.max(0.05, Math.min(1, velocity));
    this.heldNotes = this.heldNotes.filter((n) => n.midi !== cleanMidi);
    this.heldNotes.push({ midi: cleanMidi, velocity: cleanVel });
    this.status = { ...this.status, lastNote: cleanMidi };
    this.emitStatus();
    for (const cb of this.noteOnListeners) cb(cleanMidi, cleanVel);
  }

  noteOff(midi: number): void {
    const cleanMidi = Math.max(24, Math.min(96, Math.round(midi)));
    this.heldNotes = this.heldNotes.filter((n) => n.midi !== cleanMidi);
    for (const cb of this.noteOffListeners) cb(cleanMidi);
  }

  allNotesOff(): void {
    const prev = this.heldNotes.slice();
    this.heldNotes = [];
    for (const n of prev) {
      for (const cb of this.noteOffListeners) cb(n.midi);
    }
  }

  getActiveNote(): HeldNote | null {
    if (this.heldNotes.length === 0) return null;
    return this.heldNotes[this.heldNotes.length - 1];
  }

  getActiveMidiList(): number[] {
    return this.heldNotes.map((n) => n.midi);
  }

  getStatus(): MidiStatus {
    return {
      ...this.status,
      deviceNames: [...this.status.deviceNames],
    };
  }

  onStatusChange(cb: MidiStatusCallback): () => void {
    this.statusListeners.add(cb);
    cb(this.getStatus());
    return () => this.statusListeners.delete(cb);
  }

  onNoteOn(cb: MidiNoteCallback): () => void {
    this.noteOnListeners.add(cb);
    return () => this.noteOnListeners.delete(cb);
  }

  onNoteOff(cb: (midi: number) => void): () => void {
    this.noteOffListeners.add(cb);
    return () => this.noteOffListeners.delete(cb);
  }

  private emitStatus(): void {
    const snap = this.getStatus();
    for (const cb of this.statusListeners) cb(snap);
  }

  dispose(): void {
    if (this.midiAccess) {
      for (const input of this.midiAccess.inputs.values()) {
        input.onmidimessage = null;
      }
      this.midiAccess.onstatechange = null;
    }
    this.statusListeners.clear();
    this.noteOnListeners.clear();
    this.noteOffListeners.clear();
    this.heldNotes = [];
  }
}
