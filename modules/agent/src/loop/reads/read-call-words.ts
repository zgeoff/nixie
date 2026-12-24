import type { PayloadOpened, ReadTx } from '@heynixie/kernel';
import { scrubJSON } from '@heynixie/kernel';
import { FORGOTTEN_RESULT_TEXT } from '../constants.ts';
import { isJsonObject } from '../turn/to-json-object.ts';
import type { LoopScope } from '../types.ts';
import type { CallRecords } from './collect-calls.ts';

export interface CallWords {
  readonly input: string | null;
  readonly result: string | null;
}

export interface CallWordsOptions {
  // The events whose words only the assistant may read.
  readonly hidden: ReadonlySet<string>;
  readonly scrubText: (text: string) => string;
}

// Opens the words of each call, in the order given, with every known secret cut out while they are
// still whole.
export async function readCallWords(
  tx: ReadTx<LoopScope>,
  calls: readonly CallRecords[],
  options: CallWordsOptions,
): Promise<readonly CallWords[]> {
  // A forget of the action erases the result alone, and the input is part of the same call.
  const records = calls
    .filter((call) => call.ended?.erased !== true)
    .flatMap((call) => (call.ended === null ? [call.input] : [call.input, call.ended]));

  const opened = await tx.readPayloads(
    records
      .filter((record) => !record.erased && !options.hidden.has(record.eventID))
      .map((record) => record.eventID),
  );

  return calls.map((call) => ({
    input: pickInput(opened.get(call.input.eventID), options.scrubText),
    result:
      call.ended === null ? null : pickResult(opened.get(call.ended.eventID), options.scrubText),
  }));
}

function pickInput(
  opened: PayloadOpened | undefined,
  scrubText: CallWordsOptions['scrubText'],
): string | null {
  const input = opened?.kind === 'present' ? opened.payload['input'] : undefined;

  return isJsonObject(input) ? JSON.stringify(scrubJSON(input, scrubText)) : null;
}

function pickResult(
  opened: PayloadOpened | undefined,
  scrubText: CallWordsOptions['scrubText'],
): string | null {
  const text = opened?.kind === 'present' ? opened.payload['text'] : undefined;

  return typeof text === 'string' && text !== FORGOTTEN_RESULT_TEXT ? scrubText(text) : null;
}
