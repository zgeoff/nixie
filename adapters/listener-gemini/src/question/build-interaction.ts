import { MOST_ANSWER_TOKENS } from '../constants.ts';
import type { Asked, SoundSource } from '../types.ts';
import { buildPrompt } from './build-prompt.ts';
import { toGeminiMediaType } from './to-gemini-media-type.ts';

// store is false, so Gemini keeps neither the file nor the question.
export function buildInteraction(asked: Omit<Asked, 'bytes'>, source: SoundSource) {
  const hasPart = asked.fromMs !== null || asked.toMs !== null;

  return {
    model: asked.model,
    store: false,
    generation_config: { max_output_tokens: MOST_ANSWER_TOKENS },
    input: [
      { type: 'text', text: buildPrompt(asked) },
      {
        type: 'audio',
        mime_type: toGeminiMediaType(asked.mediaType),
        ...source,
        ...(hasPart
          ? {
              processing: {
                type: 'static',
                ...(asked.fromMs === null ? {} : { start_offset: toOffset(asked.fromMs) }),
                ...(asked.toMs === null ? {} : { end_offset: toOffset(asked.toMs) }),
              },
            }
          : {}),
      },
    ],
  };
}

function toOffset(positionMs: number): string {
  return `${String(positionMs / 1000)}s`;
}
