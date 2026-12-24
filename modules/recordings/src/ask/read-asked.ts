import type { Files } from '@heynixie/files';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { MOST_RECORDING_SECONDS } from '../constants.ts';
import { readConnection } from '../listener/read-connection.ts';
import { findRangeRefusal } from '../range/find-range-refusal.ts';
import { parseClockTime } from '../range/parse-clock-time.ts';
import type { RecordingsScope, RecordingsSettings } from '../types.ts';
import type { AskInput } from './ask-input.ts';
import type { AskRefusal } from './ask-refusal.ts';

export interface AskDeps {
  readonly files: Files;
  readonly settings: RecordingsSettings;
}

export interface AskableQuestion {
  readonly kind: 'askable';
  readonly keyRef: string;
  readonly model: string;
  readonly fromMs: number | null;

  // The end of the part, or the length that the price counts.
  readonly toMs: number;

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
  const connection = await readConnection(tx);

  if (connection === null) {
    return { kind: 'not-connected' };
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

  const kept = await deps.settings.read(tx);

  return {
    kind: 'askable',
    keyRef: connection.keyRef,
    model: kept.values.model,
    fromMs: part.fromSeconds === null ? null : part.fromSeconds * 1000,
    toMs: part.toSeconds === null ? file.durationMs : part.toSeconds * 1000,
    dollars: kept.values.dollarsPerQuestion + seconds * kept.values.dollarsPerSecond,
  };
}
