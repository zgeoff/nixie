import { MOST_ANSWER_TOKENS } from '../constants.ts';
import type { Asked, SoundSource } from '../types.ts';
import { buildPrompt } from './build-prompt.ts';
import { toGeminiMediaType } from './to-gemini-media-type.ts';

// store is false, so Gemini keeps neither the file nor the question. The end is always named, because
// a file can hold more sound than its header says, and the price counts what the header says.
export function buildInteraction(asked: Omit<Asked, 'bytes'>, source: SoundSource) {
  return {
    model: asked.model,
    store: false,

    // What the model thinks counts among its tokens, so it thinks little.
    generation_config: { max_output_tokens: MOST_ANSWER_TOKENS, thinking_level: 'low' },
    input: [
      { type: 'text', text: buildPrompt(asked) },
      {
        type: 'audio',
        mime_type: toGeminiMediaType(asked.mediaType),
        ...source,
        processing: {
          type: 'static',
          ...(asked.fromMs === null ? {} : { start_offset: toOffset(asked.fromMs) }),
          end_offset: toOffset(asked.toMs),
        },
      },
    ],
  };
}

function toOffset(positionMs: number): string {
  return `${String(positionMs / 1000)}s`;
}
