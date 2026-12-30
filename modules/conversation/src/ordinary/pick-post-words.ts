import { isPastedPlaced } from '../chat/schema/is-pasted-placed.ts';
import type { OrdinaryWords } from './types.ts';

interface PostWords {
  readonly message: string;
  readonly files?: string[] | undefined;
  readonly pasted?: OrdinaryWords['pasted'];
  readonly zone?: string | undefined;
  readonly writtenAtMs?: number | undefined;
}

export function pickPostWords(input: PostWords, session: string | null | undefined): OrdinaryWords {
  return {
    text: input.message,
    ...(input.files === undefined || input.files.length === 0 ? {} : { fileIDs: input.files }),
    ...(input.pasted === undefined ||
    input.pasted.length === 0 ||
    !isPastedPlaced(input.message, input.pasted)
      ? {}
      : { pasted: input.pasted }),
    ...(input.zone === undefined ? {} : { zone: input.zone }),
    ...(input.writtenAtMs === undefined ? {} : { writtenAtMs: input.writtenAtMs }),
    ...(session === null || session === undefined ? {} : { session }),
  };
}
