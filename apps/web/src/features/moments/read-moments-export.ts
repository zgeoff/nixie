import type { InputOf, OperationName, OutputOf } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import type { NixieClient } from '../../system/types.ts';
import { readListedMoments } from './read-listed-moments.ts';
import type { MomentMessage, MomentRead, MomentSummary, MomentToolUse } from './types.ts';

type Rulings = OutputOf<'kernel.activity'>['records'][number]['rulings'];

// A tool use, with what your rules decided on it. null when nixie has no record of the action any
// more, or the tool use had none.
type ExportedToolUse = MomentToolUse & { readonly rulings: Rulings | null };

type ExportedMoment =
  | (Omit<MomentRead, 'entries' | 'next'> & {
      readonly entries: readonly (MomentMessage | ExportedToolUse)[];
    })

  // one that nixie cannot read, whose words are lost
  | (MomentSummary & { readonly isDamaged: true });

export interface MomentsExport {
  readonly exportedAtMs: number;
  readonly moments: readonly ExportedMoment[];
}

// Every moment, the retired ones too, with the whole stretch of each. It rejects once the signal
// aborts, so nothing half read comes back.
export async function readMomentsExport(
  nixie: NixieClient,
  signal: AbortSignal,
): Promise<MomentsExport> {
  const read = async <Name extends OperationName>(
    name: Name,
    input: InputOf<Name>,
  ): Promise<OutputOf<Name>> => {
    signal.throwIfAborted();

    const value = await runRead(nixie, name, input);

    signal.throwIfAborted();

    return value;
  };

  const forgetSeq = await readForgetSeq(read);
  const moments = await readEveryMoment(read, signal);
  const newestForgetSeq = await readForgetSeq(read);

  // something forgotten since may be among the words read before it
  if (newestForgetSeq !== forgetSeq) {
    return readMomentsExport(nixie, signal);
  }

  return { exportedAtMs: nixie.now(), moments };
}

// Where the newest forget that can affect an export stands in nixie's log.
async function readForgetSeq(read: ReadAct): Promise<number | null> {
  const found = await read('moments.find', { includeRetired: true, limit: 1 });

  return found.lastForgetSeq ?? null;
}

async function readEveryMoment(
  read: ReadAct,
  signal: AbortSignal,
): Promise<readonly ExportedMoment[]> {
  const moments: ExportedMoment[] = [];

  for (const listed of await readListedMoments(read)) {
    const moment = await toSettledResult(readWholeMoment(listed.momentID, read));

    signal.throwIfAborted();

    if (moment.status === 'fulfilled') {
      moments.push(moment.value);
      continue;
    }

    const refusal = readRefusalKind(moment.reason);

    if (refusal === 'damaged') {
      moments.push({ ...listed, isDamaged: true });
    } else if (refusal !== 'not-found') {
      // one forgotten since the list was read leaves nothing behind
      throw moment.reason;
    }
  }

  return moments;
}

async function readWholeMoment(momentID: string, read: ReadAct): Promise<ExportedMoment> {
  const input = { momentID, include: 'all' } as const;

  let page = await read('moments.read', input);

  const { entries: _entries, next: _next, ...head } = page;
  const reflections = [...page.reflections];
  const entries = [...page.entries];

  while (page.next !== null) {
    page = await read('moments.read', { ...input, after: page.next });

    // a change since the first page would mix two versions
    if (page.version !== head.version) {
      return readWholeMoment(momentID, read);
    }

    reflections.push(...page.reflections);
    entries.push(...page.entries);
  }

  const exported: (MomentMessage | ExportedToolUse)[] = [];

  for (const entry of entries) {
    if ('messageID' in entry) {
      exported.push(entry);
    } else {
      const rulings = await readRulings(entry, read);

      exported.push({ ...entry, rulings });
    }
  }

  return { ...head, reflections, entries: exported };
}

async function readRulings(entry: MomentToolUse, read: ReadAct): Promise<Rulings | null> {
  if (entry.actionID === null) {
    return null;
  }

  const found = await read('kernel.activity', { actionID: entry.actionID });

  return found.records[0]?.rulings ?? null;
}
