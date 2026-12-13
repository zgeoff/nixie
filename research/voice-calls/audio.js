import { createInterruptDetector } from './interrupt.js';
class CallAudio extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Int16Array(480);
    this.index = 0;
    this.muted = false;
    this.queue = [];
    this.offset = 0;
    this.detector = createInterruptDetector();
    this.drop = false;
    this.playing = false;
    this.port.onmessage = ({ data }) => {
      if (data instanceof ArrayBuffer) {
        if (!this.drop) this.queue.push(new Int16Array(data));
      } else if (data === 'heard') {
        this.queue = [];
        this.offset = 0;
        this.detector = createInterruptDetector();
        this.drop = true;
      } else if (data === 'response') {
        this.drop = false;
      } else {
        this.muted = data === 'mute';
        if (this.muted) this.buffer.fill(0);
      }
    };
  }
  process(inputs, outputs) {
    const out = outputs[0][0],
      input = inputs[0][0];
    for (let i = 0; i < out.length; i++) {
      const value = this.muted ? 0 : (input?.[i] ?? 0);
      this.buffer[this.index++] = Math.min(32767, Math.max(-32768, value * 32768));
      if (this.index === 480) {
        let sum = 0;
        for (const sample of this.buffer) sum += sample * sample;
        const level = Math.sqrt(sum / 480);
        if (this.detector.observe(level, currentTime, this.queue.length > 0)) {
          this.port.postMessage('paused');
        }
        this.port.postMessage(this.buffer.buffer, [this.buffer.buffer]);
        this.buffer = new Int16Array(480);
        this.index = 0;
      }
      if (this.detector.isPaused(currentTime) || !this.queue.length) continue;
      const samples = this.queue[0];
      out[i] = samples[this.offset++] / 32768;
      if (this.offset === samples.length) {
        this.queue.shift();
        this.offset = 0;
      }
    }
    const playing = this.queue.length > 0 && !this.detector.isPaused(currentTime);
    if (playing !== this.playing) {
      this.playing = playing;
      this.port.postMessage(playing ? 'playing' : 'listening');
    }
    return true;
  }
}
registerProcessor('call-audio', CallAudio);
