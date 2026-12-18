/**
 * Encodes stereo Float32 PCM buffers into a standard 16-bit PCM WAV Blob.
 */
export function encodeWavFromFloat32(
  leftChunks: Float32Array[],
  rightChunks: Float32Array[],
  sampleRate: number,
): Blob {
  let totalSamples = 0;
  for (let i = 0; i < leftChunks.length; i++) {
    totalSamples += leftChunks[i].length;
  }

  const numChannels = 2;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = totalSamples * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, Math.round(sampleRate), true);
  view.setUint32(28, Math.round(sampleRate) * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let c = 0; c < leftChunks.length; c++) {
    const l = leftChunks[c];
    const r = rightChunks[c] ?? l;
    for (let i = 0; i < l.length; i++) {
      const ls = Math.max(-1, Math.min(1, l[i]));
      const rs = Math.max(-1, Math.min(1, r[i]));
      view.setInt16(offset, ls < 0 ? ls * 0x8000 : ls * 0x7fff, true);
      view.setInt16(offset + 2, rs < 0 ? rs * 0x8000 : rs * 0x7fff, true);
      offset += 4;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Captures the master Web Audio bus directly to downloadable WAV files.
 */
export class AudioRecorder {
  private ctx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private sink: GainNode | null = null;
  private recording = false;
  private leftChunks: Float32Array[] = [];
  private rightChunks: Float32Array[] = [];

  attach(ctx: AudioContext, sourceNode: AudioNode): void {
    this.ctx = ctx;
    const processor = ctx.createScriptProcessor(4096, 2, 2);
    const sink = ctx.createGain();
    sink.gain.value = 0;

    processor.onaudioprocess = (ev) => {
      if (!this.recording) return;
      const inL = ev.inputBuffer.getChannelData(0);
      const inR = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : inL;
      this.leftChunks.push(new Float32Array(inL));
      this.rightChunks.push(new Float32Array(inR));
    };

    sourceNode.connect(processor);
    processor.connect(sink);
    sink.connect(ctx.destination);

    this.processor = processor;
    this.sink = sink;
  }

  isRecording(): boolean {
    return this.recording;
  }

  start(): void {
    this.leftChunks = [];
    this.rightChunks = [];
    this.recording = true;
  }

  stop(): Blob {
    this.recording = false;
    const sr = this.ctx?.sampleRate ?? 48000;
    const blob = encodeWavFromFloat32(this.leftChunks, this.rightChunks, sr);
    this.leftChunks = [];
    this.rightChunks = [];
    return blob;
  }

  downloadLast(blob: Blob, filename?: string): void {
    if (typeof document === 'undefined' || typeof URL === 'undefined') return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename ?? `cosmic-face-singer-${Date.now()}.wav`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  dispose(): void {
    this.recording = false;
    if (this.processor) {
      this.processor.onaudioprocess = null;
      this.processor.disconnect();
      this.processor = null;
    }
    if (this.sink) {
      this.sink.disconnect();
      this.sink = null;
    }
  }
}
