import { createSoundMixer } from './create-sound-mixer.ts';
import type { MixerOrder, SoundMixer } from './create-sound-mixer.ts';

// A worklet has these globals, which the page's own types lack.
declare const AudioWorkletProcessor: {
  readonly prototype: { readonly port: MessagePort };
  new (): { readonly port: MessagePort };
};

declare const sampleRate: number;

declare function registerProcessor(name: string, processor: unknown): void;

// The browser reads the answer as true, which keeps the processor alive while nothing plays.
const KEEP_ALIVE = 1;

const mixers = new WeakMap<object, SoundMixer>();

// The browser makes one with new, and calls process on its prototype for each block of sound.
function makeCallAudio(): object {
  const processor: unknown = Reflect.construct(
    AudioWorkletProcessor,
    [],
    new.target ?? makeCallAudio,
  );

  if (!(processor instanceof AudioWorkletProcessor)) {
    throw new TypeError('the browser made no sound processor');
  }

  const port = processor.port;

  const mixer = createSoundMixer(sampleRate, (news) => {
    const moved = news instanceof Int16Array ? [news.buffer] : [];

    port.postMessage(news, moved);
  });

  mixers.set(processor, mixer);

  port.addEventListener('message', (event: MessageEvent<MixerOrder>) => {
    mixer.receive(event.data);
  });

  port.start();

  return processor;
}

function mixBlock(
  this: object,
  inputs: readonly (readonly Float32Array[])[],
  outputs: readonly (readonly Float32Array[])[],
): number {
  const output = outputs[0]?.[0];

  if (output !== undefined) {
    mixers.get(this)?.mix(inputs[0]?.[0], output);
  }

  return KEEP_ALIVE;
}

Object.setPrototypeOf(makeCallAudio.prototype, AudioWorkletProcessor.prototype);
Object.assign(makeCallAudio.prototype, { process: mixBlock });

registerProcessor('call-audio', makeCallAudio);
