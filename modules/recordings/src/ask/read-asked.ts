import type { Files } from '@heynixie/files';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { MOST_RECORDING_SECONDS } from '../constants.ts';
import { findRangeRefusal } from '../range/find-range-refusal.ts';
import { parseClockTime } from '../range/parse-clock-time.ts';
import type { Listener, Listening, RecordingsScope, RecordingsSettings } from '../types.ts';
import type { AskInput } from './ask-input.ts';
import type { AskRefusal } from './ask-refusal.ts';

export interface AskDeps {
  readonly listener: Listener;
  readonly files: Files;
  readonly settings: RecordingsSettings;
}

export interface AskableQuestion {
  readonly kind: 'askable';
  readonly listening: Listening;
  readonly priceBasis: string;
  readonly model: string;

  // null for an end that the question left out.
  readonly fromMs: number | null;
  readonly toMs: number | null;

  // For the seconds of the whole file, also when the question is about a part of it.
  readonly dollars: number;
}

type AskTx = ReadTx<RecordingsScope> & { readonly action: ActionOrigin };

// Whether the question can be asked now, from the one reading of its times that is then sent.
export async function readAsked(
  tx: AskTx,
  deps: AskDeps,
  input: AskInput,
): Promise<AskableQuestion | AskRefusal> {
  const kept = await deps.settings.read(tx);
  const connection = await deps.listener.resolve(tx.wired, kept.values);

  if (connection === null) {
    return { kind: 'not-connected' };
  }

  if ('message' in connection) {
    return { kind: 'not-connected', unavailable: connection };
  }

  const file = await deps.files.readInfo(tx, input.fileID);

  if (file === null || 'kind' in file) {
    return { kind: 'no-file' };
  }

  if (file.durationMs === null) {
    return { kind: 'unreadable' };
  }

  const seconds = Math.ceil(file.durationMs / 1000);

  if (seconds > MOST_RECORDING_SECONDS) {
    return { kind: 'too-long' };
  }

  const part = {
    fromSeconds: input.from === undefined ? null : parseClockTime(input.from),
    toSeconds: input.to === undefined ? null : parseClockTime(input.to),
  };

  const refusal = findRangeRefusal(part, file.durationMs);

  if (refusal !== null) {
    return refusal;
  }

  return {
    kind: 'askable',
    listening: connection,
    priceBasis: JSON.stringify({
      seconds,
      dollarsPerSecond: kept.values.dollarsPerSecond,
      dollarsPerQuestion: kept.values.dollarsPerQuestion,
    }),
    model: kept.values.model,
    fromMs: part.fromSeconds === null ? null : part.fromSeconds * 1000,
    toMs: part.toSeconds === null ? null : part.toSeconds * 1000,
    dollars: deps.listener.quote(seconds, kept.values),
  };
}
