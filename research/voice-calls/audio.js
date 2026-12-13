import { createInterruptDetector } from './interrupt.js';

export class CallAudio extends AudioWorkletProcessor {
  constructor() {
    super();
    this.room = [];
    this.detector = null;
    this.connected = false;
    this.buffer = new Int16Array(480);
    this.index = 0;
    this.power = 0;
    this.muted = false;
    this.recent = [];
    this.queue = [];
    this.offset = 0;
    this.gain = 1;
    this.target = 1;
    this.step = 0;
    this.playing = false;
    this.drop = false;
    this.replacement = null;
    this.tail = 0;
    this.finished = false;
    this.interrupting = false;
    this.silence = 0;
    this.overlap = 0;
    this.last = 0;
    this.port.onmessage = ({ data }) => {
      if (data instanceof ArrayBuffer) {
        this.finished = false;
        if (this.replacement) this.replacement.push(new Int16Array(data));
        else if (!this.drop) this.queue.push(new Int16Array(data));
      } else if (data === 'ready') {
        this.connected = true;
        this.index = 0;
      } else if (data === 'heard') {
        this.finished = false;
        this.replacement = null;
        this.drop = true;
        this.fade(0);
      } else if (data === 'finished') {
        this.finished = true;
      } else if (data === 'response') {
        if (this.drop) {
          this.replacement ??= [];
          if (this.gain === 0 || (!this.queue.length && this.last === 0)) this.clearReply();
        }
      } else {
        this.muted = data === 'mute';
        if (this.muted) {
          this.buffer.fill(0);
          this.recent = [];
        }
      }
    };
  }
  clearReply() {
    this.queue = this.replacement ?? [];
    this.drop = this.replacement === null;
    this.replacement = null;
    this.tail = 0;
    this.last = 0;
    this.offset = 0;
    this.gain = 1;
    this.target = 1;
    this.step = 0;
  }
  fade(target) {
    if (this.target === target) return;
    this.target = target;
    const seconds = target === 0 ? 0.1 : target < 1 ? 0.08 : 0.18;
    this.step = (target - this.gain) / Math.round(seconds * sampleRate);
  }
  capture() {
    let sum = 0;
    for (const sample of this.buffer) sum += sample * sample;
    const level = Math.sqrt(sum / 480);
    if (!this.detector) {
      this.room.push(level);
      if (this.room.length === 15) {
        this.detector = createInterruptDetector(this.room);
        this.port.postMessage('calibrated');
      }
    }
    if (!this.connected || !this.detector) {
      this.index = this.power = 0;
      return;
    }
    // Allow enough frames to recognize speech starting over the last packet.
    this.tail = this.queue.length ? 10 : Math.max(0, this.tail - 1);
    const threshold = this.detector.threshold;
    const { gain, detected } = this.detector.observe(
      this.muted ? null : level,
      this.tail > 0 && !this.drop,
    );
    this.port.postMessage({
      mic: Math.round(level),
      threshold: Math.round(threshold),
      output: Math.round(Math.sqrt(this.power / 480) * 32768),
      queued: this.queue.length,
      gain: Math.round(this.gain * 100),
      target: this.drop ? 0 : Math.round(gain * 100),
      detected,
    });
    this.power = 0;
    if (this.interrupting) {
      this.silence = detected ? 0 : this.silence + 1;
      if (this.silence >= 10) {
        this.port.postMessage('quiet');
        this.interrupting = false;
        this.overlap = 0;
      }
    } else if (!this.drop) {
      this.overlap = detected && gain < 1 && this.tail > 0 ? this.overlap + 1 : 0;
      if (this.overlap === 4) {
        this.interrupting = true;
        this.silence = 0;
        this.port.postMessage('overlap');
      } else if (this.finished && !this.tail) {
        this.finished = false;
        this.port.postMessage('drained');
      }
    }
    if (!this.drop) {
      if (gain === 0 && this.target !== 0 && this.queue.length) this.port.postMessage('paused');
      this.fade(gain);
    }
    // A false negative may delay the fade, but must never discard the caller's words.
    // Preserve the 60 ms between local detection and the provider hearing the same sound.
    this.recent.push(this.buffer);
    const frame = this.recent.length > 3 ? this.recent.shift() : new Int16Array(480);
    this.port.postMessage(frame.buffer, [frame.buffer]);
    this.buffer = new Int16Array(480);
    this.index = 0;
  }
  process(inputs, outputs) {
    const out = outputs[0][0],
      input = inputs[0][0];
    for (let i = 0; i < out.length; i++) {
      const value = this.muted ? 0 : (input?.[i] ?? 0);
      this.buffer[this.index++] = Math.min(32767, Math.max(-32768, value * 32768));
      if (this.index === 480) this.capture();
      if (this.step !== 0) {
        this.gain += this.step;
        if ((this.target - this.gain) * this.step <= 0) {
          this.gain = this.target;
          this.step = 0;
        }
      }
      if (this.gain === 0) {
        if (this.drop && (this.queue.length || this.replacement)) this.clearReply();
        continue;
      }
      if (!this.queue.length) {
        // Ease the last sample to silence if the packet ends mid-fade.
        this.last *= 0.98;
        if (Math.abs(this.last) < 0.00001) this.last = 0;
        out[i] = this.gain * this.last;
        this.power += out[i] ** 2;
        continue;
      }
      const samples = this.queue[0];
      this.last = samples[this.offset++] / 32768;
      out[i] = this.gain * this.last;
      this.power += out[i] ** 2;
      if (this.offset === samples.length) {
        this.queue.shift();
        this.offset = 0;
      }
    }
    const playing = this.queue.length > 0 && this.gain > 0;
    if (playing !== this.playing) {
      this.playing = playing;
      this.port.postMessage(playing ? 'playing' : 'listening');
    }
    return true;
  }
}
registerProcessor('call-audio', CallAudio);
