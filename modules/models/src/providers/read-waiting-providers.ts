import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { readChoices } from '../choices/read-choices.ts';
import { PROVIDER_SUBJECT_TYPE } from '../constants.ts';
import type { Choices, ModelsDeps, ModelsScope } from '../types.ts';
import { findCap } from './find-cap.ts';
import { pickProviderWait } from './pick-provider-wait.ts';
import type { ProviderWait } from './pick-provider-wait.ts';
import { readConnection } from './read-connection.ts';

interface WaitingItem {
  readonly subject: SubjectRef;
  readonly sinceMs: number;
  readonly level: ProviderWait['level'];
}

export interface WaitingProviders {
  readonly items: readonly WaitingItem[];
  readonly nextAtMs: number | null;
}

// The providers in use that need the user.
export async function readWaitingProviders<Profile>(
  tx: ReadTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
): Promise<WaitingProviders> {
  const read = await readChoices(tx, deps);

  const used = collectUsedProviders(read.choices);
  const items: WaitingItem[] = [];
  const times: number[] = [];

  for (const provider of deps.providers.filter((candidate) => used.has(candidate.id))) {
    const connection = await readConnection(tx, provider, deps.credentials);

    const row = connection.row;

    if (row === null) {
      continue;
    }

    const wait = pickProviderWait(
      {
        state: connection.state,
        connectedAtMs: row.connected_at_ms ?? 0,
        refusedAtMs: row.refused_at_ms ?? 0,
        cappedAtMs: findCap(row, read.choices)?.atMs ?? null,
        lastDay: row.last_day,
        warnDays: deps.warnDays,
      },
      tx.nowMs,
    );

    if (wait.sinceMs !== null) {
      items.push({
        subject: { type: PROVIDER_SUBJECT_TYPE, id: row.subject_id },
        sinceMs: wait.sinceMs,
        level: wait.level,
      });
    }

    if (wait.nextAtMs !== null) {
      times.push(wait.nextAtMs);
    }
  }

  return { items, nextAtMs: times.length === 0 ? null : Math.min(...times) };
}

function collectUsedProviders(choices: Choices): ReadonlySet<string> {
  const chosen = [
    choices.conversation,
    choices.task,
    choices.small,
    ...Object.values(choices.taskModels).map((model) => model.choice),
  ];

  return new Set(chosen.flatMap((choice) => (choice === null ? [] : [choice.provider])));
}
