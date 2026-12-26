import type { Encoder, EncoderSession } from '@heynixie/search';

export interface ScriptedEncoderOptions {
  readonly id?: string;

  readonly open?: 'ready' | 'never' | 'throws';
  readonly queries?: 'encode' | 'throw';

  // held makes each document encode wait until the test releases it.
  readonly documents?: 'encode' | 'throw' | 'held';

  // throw makes close fail once the runs in flight end, as a model that won't release would.
  readonly close?: 'release' | 'throw';
}

// An encoder that loads no model: a text becomes a unit vector on its first topic's axes. It records
// each document it encodes and each session it opens and closes, and, as the ONNX session does,
// waits for each encode in flight before it releases the model.
export function buildScriptedEncoder(options: ScriptedEncoderOptions = {}) {
  const encodedDocuments: string[] = [];
  const sessionEvents: ('open' | 'close')[] = [];
  const released = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();

  const runs = new Set<Promise<void>>();

  const model: { encodedAtRelease: readonly string[] | null } = { encodedAtRelease: null };

  const runEncode: EncoderSession['encode'] = async (texts, kind) => {
    if (kind === 'query' && options.queries === 'throw') {
      throw new Error('the query could not be encoded');
    }

    if (kind === 'document' && options.documents === 'throw') {
      throw new Error('the text could not be encoded');
    }

    if (kind === 'document' && options.documents === 'held') {
      held.resolve();

      await released.promise;
    }

    if (kind === 'document') {
      encodedDocuments.push(...texts);
    }

    return texts.map((text) => buildTopicVector(text));
  };

  const session: EncoderSession = {
    encode: async (texts, kind) => {
      const run = Promise.withResolvers<void>();

      runs.add(run.promise);

      try {
        return await runEncode(texts, kind);
      } finally {
        runs.delete(run.promise);
        run.resolve();
      }
    },
    close: async () => {
      await Promise.all(runs);

      if (options.close === 'throw') {
        throw new RangeError('the model would not release');
      }

      model.encodedAtRelease = [...encodedDocuments];

      sessionEvents.push('close');
    },
  };

  const encoder: Encoder = {
    id: options.id ?? 'scripted-1',
    open: () => {
      if (options.open === 'never') {
        return new Promise<EncoderSession>(() => {});
      }

      if (options.open === 'throws') {
        return Promise.reject(new Error('the model folder is empty'));
      }

      sessionEvents.push('open');

      return Promise.resolve(session);
    },
  };

  return {
    encoder,
    encodedDocuments,
    sessionEvents,

    // The documents encoded when the model was released, or null while it is held.
    readEncodedAtRelease: () => model.encodedAtRelease,
    waitForHeldDocument: () => held.promise,
    releaseDocuments: () => {
      released.resolve();
    },
  };
}

const WIDTH = 256;

// Words that mean the same thing share axes, so a query finds a text by meaning alone.
const TOPICS = [
  ['boiler', 'heating'],
  ['lactose', 'dairy'],
];

// Search stores each number within ±0.3, as a real model's numbers fall, so a topic spreads its
// weight over 16 axes: 16 numbers of 0.25 make a unit vector.
const TOPIC_AXES = 16;
const TOPIC_VALUE = 0.25;

function buildTopicVector(text: string): Float32Array {
  const lower = text.toLowerCase();
  const axis = TOPICS.findIndex((words) => words.some((word) => lower.includes(word)));
  const first = axis === -1 ? WIDTH - TOPIC_AXES : axis * TOPIC_AXES;

  return new Float32Array(WIDTH).fill(TOPIC_VALUE, first, first + TOPIC_AXES);
}
