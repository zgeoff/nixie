import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import {
  repeatEventKinds,
  repeatSubjectType,
  timerEventKinds,
  timerSubjectType,
} from '../constants.ts';
import { buildTimerReferences } from '../timers/build-timer-references.ts';
import { readTimer } from '../timers/read-timer.ts';
import { writeTimerSet } from '../timers/write-timer-set.ts';
import type { ImportedTiming, TimersScope } from '../types.ts';

export async function writeImportedTiming(tx: WriteTx<TimersScope>, draft: ImportedTiming) {
  const timing = draft.timing;

  if (timing.kind === 'at') {
    await writePending(tx, { ...draft, dueAtMs: timing.at }, timing.nextTryAtMs);

    return;
  }

  const progress = timing.progress;
  const timerKey = rebaseKey(draft, progress.timerKey);
  const subject = { type: repeatSubjectType, id: draft.key } as const;

  await tx.append({
    kind: repeatEventKinds.set,
    subject,
    references: buildTimerReferences(draft.subjects ?? []),
    clear: { topic: draft.topic, afterMs: progress.afterMs },
    payload: { schedule: z.json().parse(timing.schedule), payload: draft.payload },
  });

  if (timerKey !== null && progress.dueAtMs !== null && progress.nextTryAtMs !== null) {
    await writePending(
      tx,
      { ...draft, key: timerKey, dueAtMs: progress.dueAtMs },
      progress.nextTryAtMs,
    );
  }

  await tx.append({
    kind: repeatEventKinds.armed,
    subject,
    clear: {
      afterMs: progress.afterMs,
      handledKey: rebaseKey(draft, progress.handledKey),
      slotMs: progress.slotMs,
      timerKey,
      zone: progress.zone,
      isPostponed: progress.isPostponed,
      reason: 'set',
    },
  });
}

async function writePending(
  tx: WriteTx<TimersScope>,
  draft: Parameters<typeof writeTimerSet>[1],
  nextTryAtMs: number,
): Promise<void> {
  const result = await writeTimerSet(tx, draft);

  const key = draft.key;

  invariant(result.kind !== 'already-fired', 'the replacement timer key is new');

  if (nextTryAtMs > draft.dueAtMs) {
    const timer = await readTimer(tx.db, key);

    invariant(timer?.state === 'pending', 'the replacement timer is pending');

    await tx.append({
      kind: timerEventKinds.deferred,
      subject: { type: timerSubjectType, id: key },
      payload: {
        key,
        setEventID: timer.setEventID,
        attempt: 0,
        reason: 'upgraded',
        retryAtMs: nextTryAtMs,
      },
    });
  }
}

function rebaseKey(draft: ImportedTiming, key: string | null): string | null {
  if (key === null) {
    return null;
  }

  invariant(key.startsWith(`${draft.previousKey}|`), 'the saved time belongs to the old repeat');

  return `${draft.key}${key.slice(draft.previousKey.length)}`;
}
