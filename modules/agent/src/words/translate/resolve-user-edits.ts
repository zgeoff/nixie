import type { ActionResult } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import type { ModelWords, UserEdits, WordsReader } from '../types.ts';
import { UnwordableError } from '../unwordable-error.ts';

type UserEdit = UserEdits[number];

// What the user changed on the card of a call, each value as a model reads the field of the input that
// it is for. A value that no words can show stays as the user gave it. A message kept before every
// edit had a value can hold one with none, which has nothing to show.
export async function resolveUserEdits(
  words: Pick<ModelWords, 'resolveOutput'>,
  inputSchema: unknown,
  result: ActionResult,
  reader: WordsReader,
): Promise<UserEdits> {
  const kept = 'edits' in result ? (result.edits ?? []) : [];
  const edits = kept.filter((edit) => 'value' in edit);
  const shown: UserEdit[] = [];

  for (const edit of edits) {
    const one = await resolveUserEdit(words, inputSchema, edit, reader);

    shown.push(one);
  }

  return shown;
}

async function resolveUserEdit(
  words: Pick<ModelWords, 'resolveOutput'>,
  inputSchema: unknown,
  edit: UserEdit,
  reader: WordsReader,
): Promise<UserEdit> {
  try {
    const input = buildInput(edit.path, edit.value);

    const shown = await words.resolveOutput(inputSchema, input, reader);

    return { ...edit, value: z.json().parse(pickOnlyValue(shown.value, edit.path)) };
  } catch (error) {
    if (error instanceof UnwordableError) {
      return edit;
    }

    throw error;
  }
}

// An input that holds the value at the path and nothing else.
function buildInput(path: UserEdit['path'], value: unknown): unknown {
  return path.reduceRight<unknown>(
    (held, step) =>
      typeof step === 'number'
        ? Array.from({ length: step + 1 }, (_, index) => (index === step ? held : null))
        : { [step]: held },
    value,
  );
}

// The value at the path, whose keys may read by other names now.
function pickOnlyValue(input: unknown, path: UserEdit['path']): unknown {
  return path.reduce<unknown>((held) => {
    if (Array.isArray(held)) {
      return held.at(-1);
    }

    return isRecord(held) ? Object.values(held)[0] : held;
  }, input);
}
