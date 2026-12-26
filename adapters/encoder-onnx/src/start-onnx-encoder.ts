import { join } from 'node:path';
import { Tokenizer } from '@huggingface/tokenizers';
import pinnedFilesText from '../model-files.txt' with { type: 'text' };
import { buildEncoderID } from './build-encoder-id.ts';
import { collectTextChunks } from './collect-text-chunks.ts';
import { parsePinnedFiles } from './parse-pinned-files.ts';
import { readModelFaults } from './read-model-faults.ts';

// The shape memory's encoder port takes, so the distribution can hand it over as it is. A query
// and a stored text encode differently.
export interface ONNXEncoder {
  readonly encode: (
    texts: readonly string[],
    kind: 'query' | 'document',
  ) => Promise<readonly Float32Array[]>;
  readonly splitText: (text: string) => readonly string[];
  readonly close: () => Promise<void>;
}

// The model reads at most 512 tokens, its 2 special tokens included, so a stored text of more splits
// into chunks. On a 4,000-character note, a passage in the middle scored 0.39 against a paraphrased
// query in chunks of 100 tokens and 0.29 in chunks of 400, under recall's 0.3 floor.
const windowTokens = 510;
const chunkTokens = 100;

// The model card asks for this prefix on a query and for none on a stored text.
const queryPrefix = 'Represent this sentence for searching relevant passages: ';

// The id search keys stored vectors by, known without loading the model.
export const ONNX_ENCODER_ID = buildEncoderID(
  parsePinnedFiles(pinnedFilesText),
  `window ${windowTokens}, chunk ${chunkTokens}`,
);

// Refuses to start on a folder whose files differ from the pinned ones, so a wrong revision or a
// damaged download never encodes.
export async function startONNXEncoder(modelDir: string): Promise<ONNXEncoder> {
  const pinned = parsePinnedFiles(pinnedFilesText);

  const faults = await readModelFaults(modelDir, pinned);

  if (faults.length > 0) {
    throw new Error(`the encoder model in ${modelDir} is not the pinned one: ${faults.join('; ')}`);
  }

  // A dynamic import loads the native ONNX runtime only in a process that runs the encoder.
  const ort = await import('onnxruntime-node');

  // The runtime scans for GPUs even for a CPU session, and on some virtual machines it warns about a
  // device it can't read.
  ort.env.logLevel = 'error';

  const [tokenizerJSON, tokenizerConfig] = await Promise.all([
    readJSONObject(join(modelDir, 'tokenizer.json')),
    readJSONObject(join(modelDir, 'tokenizer_config.json')),
  ]);

  const tokenizer = new Tokenizer(tokenizerJSON, tokenizerConfig);

  const countTokens = (text: string) =>
    tokenizer.encode(text, { add_special_tokens: false }).ids.length;

  // The session loads by path, so the runtime finds the .onnx_data weights beside the graph.
  const session = await ort.InferenceSession.create(join(modelDir, 'onnx/model_quantized.onnx'), {
    executionProviders: ['cpu'],
    interOpNumThreads: 1,

    // The runtime takes a thread per core by default. While every core was busy, a text took 17 ms
    // on all 16 and 4.5 ms on 2, and the index build at each start left the host's other work none.
    intraOpNumThreads: 2,
  });

  // The int8 graph quantizes each run by its largest values, so a text batched with others encodes
  // differently from the same text alone. One text a run keeps each vector free of its neighbours.
  const encodeText = async (text: string): Promise<Float32Array> => {
    const ids = buildModelIDs(tokenizer.encode(text).ids);
    const shape = [1, ids.length];

    const outputs = await session.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), shape),
      attention_mask: new ort.Tensor('int64', new BigInt64Array(ids.length).fill(1n), shape),

      token_type_ids: new ort.Tensor('int64', new BigInt64Array(ids.length), shape),
    });

    const pooled = outputs['sentence_embedding'];

    if (pooled === undefined) {
      throw new Error('the encoder model has no sentence_embedding output');
    }

    if (!(pooled.data instanceof Float32Array)) {
      throw new TypeError(
        `the encoder model's sentence_embedding output is ${pooled.type}, not float32`,
      );
    }

    return normalizeVector(pooled.data);
  };

  // Close can come while a run is in flight, such as when the host stops during a recall. Releasing
  // the session under a run is unsafe, so close waits for that run and later encodes refuse.
  let isStopped = false;

  const runs = new Set<Promise<void>>();

  return {
    encode: async (texts, kind) => {
      const vectors: Float32Array[] = [];

      for (const text of texts) {
        if (isStopped) {
          throw new Error('the encoder is stopped');
        }

        const input = kind === 'query' ? `${queryPrefix}${text}` : text;
        const settled = Promise.withResolvers<void>();

        runs.add(settled.promise);

        try {
          const vector = await encodeText(input);

          vectors.push(vector);
        } finally {
          settled.resolve();
          runs.delete(settled.promise);
        }
      }

      return vectors;
    },
    splitText: (text) =>
      countTokens(text) <= windowTokens
        ? [text]
        : collectTextChunks(text, countTokens, chunkTokens),
    close: async () => {
      isStopped = true;

      await Promise.all(runs);
      await session.release();
    },
  };
}

async function readJSONObject(path: string): Promise<object> {
  const value: unknown = await Bun.file(path).json();

  if (typeof value !== 'object' || value === null) {
    throw new Error(`${path} holds no JSON object`);
  }

  return value;
}

const maxTokens = 512;

function buildModelIDs(ids: readonly number[]): readonly number[] {
  const last = ids.at(-1);

  return ids.length <= maxTokens || last === undefined
    ? ids
    : [...ids.slice(0, maxTokens - 1), last];
}

function normalizeVector(vector: Float32Array): Float32Array {
  const norm = Math.hypot(...vector);

  return norm === 0 ? vector : vector.map((value) => value / norm);
}
