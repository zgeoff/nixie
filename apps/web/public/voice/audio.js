import { createInterruptDetector } from './create-interrupt-detector.js';

// The worklet constructs one processor per call and looks up process on its prototype.
function createCallAudio() {
  const audio = Reflect.construct(AudioWorkletProcessor, [], new.target);
  audio.room = [];
  audio.detector = null;
  audio.connected = false;
  audio.buffer = new Int16Array(480);
  audio.index = 0;
  audio.power = 0;
  audio.muted = false;
  audio.recent = [];
  audio.queue = [];
  audio.offset = 0;
  audio.gain = 1;
  audio.target = 1;
  audio.step = 0;
  audio.playing = false;
  audio.drop = false;
  audio.replacement = null;
  audio.tail = 0;
  audio.reply = 0;
  audio.finished = false;
  audio.interrupting = false;
  audio.silence = 0;
  audio.last = 0;
  audio.port.addEventListener('message', (event) => {
    const data = event.data;
    if (data instanceof ArrayBuffer) {
      audio.finished = false;
      if (audio.replacement) {
        audio.replacement.push(new Int16Array(data));
      } else if (!audio.drop) {
        audio.queue.push(new Int16Array(data));
      }
    } else if (data === 'ready') {
      audio.connected = true;
      audio.index = 0;
    } else if (data === 'heard') {
      audio.finished = false;
      audio.replacement = null;
      audio.drop = true;
      audio.fade(0);
    } else if (data.kind === 'finished' && data.reply === audio.reply) {
      audio.finished = true;
    } else if (data.kind === 'response') {
      audio.reply = data.reply;
      audio.finished = false;
      if (audio.drop) {
        audio.replacement ??= [];
        if (audio.gain === 0 || (audio.queue.length === 0 && audio.last === 0)) {
          audio.clearReply();
        }
      }
    } else {
      audio.muted = data === 'mute';
      if (audio.muted) {
        audio.buffer.fill(0);
        audio.recent = [];
      }
    }
  });
  audio.port.start();
  return audio;
}
createCallAudio.prototype = Object.create(AudioWorkletProcessor.prototype);
Object.assign(createCallAudio.prototype, {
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
  },
  fade(target) {
    if (this.target === target) {
      return;
    }
    this.target = target;
    const dip = target < 1 ? 0.08 : 0.18;
    const seconds = target === 0 ? 0.1 : dip;
    this.step = (target - this.gain) / Math.round(seconds * sampleRate);
  },
  capture() {
    let sum = 0;
    for (const sample of this.buffer) {
      sum += sample * sample;
    }
    const level = Math.sqrt(sum / 480);
    if (!this.detector) {
      this.room.push(level);
      if (this.room.length === 15) {
        this.detector = createInterruptDetector(this.room);
        this.port.postMessage('calibrated', []);
      }
    }
    if (!this.connected || !this.detector) {
      this.index = 0;
      this.power = 0;
      return;
    }

    // Allow enough frames to recognize speech starting over the last packet.
    this.tail = this.queue.length > 0 ? 10 : Math.max(0, this.tail - 1);
    const threshold = this.detector.threshold;
    const observed = this.muted ? null : level;
    const result = this.detector.observe(observed, this.tail > 0 && !this.drop);
    const gain = result.gain;
    const detected = result.detected;
    this.port.postMessage(
      {
        mic: Math.round(level),
        threshold: Math.round(threshold),
        output: Math.round(Math.sqrt(this.power / 480) * 32_768),
        queued: this.queue.length,
        gain: Math.round(this.gain * 100),
        target: this.drop ? 0 : Math.round(gain * 100),
        detected,
      },
      [],
    );
    this.power = 0;
    if (this.interrupting) {
      this.silence = detected ? 0 : this.silence + 1;
      if (this.silence >= 10) {
        this.port.postMessage('quiet', []);
        this.interrupting = false;
      }
    } else if (!this.drop) {
      if (result.claim) {
        this.interrupting = true;
        this.silence = 0;
        this.port.postMessage('overlap', []);
      } else if (this.finished && !this.tail) {
        this.finished = false;
        this.port.postMessage({ kind: 'drained', reply: this.reply }, []);
      }
    }
    if (!this.drop) {
      if (gain === 0 && this.target !== 0 && this.queue.length > 0) {
        this.port.postMessage('paused', []);
      }
      this.fade(gain);
    }

    // A false negative may delay the fade, but must never discard the caller's words.
    // Preserve the 60 ms between local detection and the provider hearing the same sound.
    this.recent.push(this.buffer);
    const frame = this.recent.length > 3 ? this.recent.shift() : new Int16Array(480);
    this.port.postMessage(frame.buffer, [frame.buffer]);
    this.buffer = new Int16Array(480);
    this.index = 0;
  },
  process(inputs, outputs) {
    const [[out]] = outputs;
    const [[input]] = inputs;
    for (let index = 0; index < out.length; index++) {
      const value = this.muted ? 0 : (input?.[index] ?? 0);
      this.buffer[this.index++] = Math.min(32_767, Math.max(-32_768, value * 32_768));
      if (this.index === 480) {
        this.capture();
      }
      if (this.step !== 0) {
        this.gain += this.step;
        if ((this.target - this.gain) * this.step <= 0) {
          this.gain = this.target;
          this.step = 0;
        }
      }
      if (this.gain === 0) {
        if (this.drop && (this.queue.length > 0 || this.replacement)) {
          this.clearReply();
        }
        continue;
      }
      if (this.queue.length === 0) {
        // Ease the last sample to silence if the packet ends mid-fade.
        this.last *= 0.98;
        if (Math.abs(this.last) < 0.00001) {
          this.last = 0;
        }
        out[index] = this.gain * this.last;
        this.power += out[index] ** 2;
        continue;
      }
      const [samples] = this.queue;
      this.last = samples[this.offset++] / 32_768;
      out[index] = this.gain * this.last;
      this.power += out[index] ** 2;
      if (this.offset === samples.length) {
        this.queue.shift();
        this.offset = 0;
      }
    }
    const playing = this.queue.length > 0 && this.gain > 0;
    if (playing !== this.playing) {
      this.playing = playing;
      const mode = playing ? 'playing' : 'listening';
      this.port.postMessage(mode, []);
    }
    return true;
  },
});
registerProcessor('call-audio', createCallAudio);
