import type { ModelWords } from '@heynixie/agent';
import { field } from '@heynixie/kernel';
import type { WiredRead } from '@heynixie/kernel';
import type { JsonValue } from '@heynixie/script-replay';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import { PICTURES_LIMIT } from '../constants.ts';
import type { ShownPicture } from '../types.ts';
import type { CallAnswer } from './to-answer.ts';

export interface PictureAsk {
  readonly input: JsonValue;

  // The thread that started the script, which decides the files that it may open.
  readonly threadID: string;

  // How many pictures the script shows already.
  readonly count: number;
}

export interface PictureAnswer extends CallAnswer {
  readonly picture?: ShownPicture;
}

const FILE_SCHEMA = z.toJSONSchema(z.object({ file: field.file() }), { io: 'input' });
const fileInput = z.object({ file: z.string() });

// What a script hears when it asks to show the model a picture.
export async function readPictureAnswer(
  words: Pick<ModelWords, 'resolveInput' | 'resolveOutput'>,
  wired: WiredRead,
  ask: PictureAsk,
): Promise<PictureAnswer> {
  if (ask.count >= PICTURES_LIMIT) {
    return refuse(`a script shows at most ${String(PICTURES_LIMIT)} pictures`);
  }

  const translated = await words.resolveInput(FILE_SCHEMA, ask.input, { wired });

  const file = translated.kind === 'translated' ? fileInput.safeParse(translated.value).data : null;

  if (file === null || file === undefined) {
    return refuse('give the ID of a file, as nixie.scripts.show({ file })');
  }

  const shown = await words.resolveOutput(FILE_SCHEMA, file, { wired, threadID: ask.threadID });

  // A file that the thread may not open reads as its ID alone.
  const info = isRecord(shown.value) ? shown.value['file'] : null;

  if (!isRecord(info) || typeof info['mediaType'] !== 'string') {
    return refuse('this conversation has no such file that it can open');
  }

  if (!info['mediaType'].startsWith('image/')) {
    return refuse(`the file is ${info['mediaType']}, and only a picture can be shown`);
  }

  return {
    kind: 'done',
    answer: { ok: true, value: null },
    picture: { fileID: file.file },
  };
}

function refuse(reason: string): PictureAnswer {
  return { kind: 'refused', answer: { ok: false, kind: 'refused', reason } };
}
