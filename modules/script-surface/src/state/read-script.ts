import type { ReadTx } from '@heynixie/kernel';
import type { Answer } from '@heynixie/script-replay';
import { z } from 'zod';
import type { HeardCall, ScriptsScope, ScriptsTables } from '../types.ts';
import { subjectList } from './subject-list.ts';

type ScriptRow = ScriptsTables['scripts_scripts'];

export interface StoredScript {
  readonly row: ScriptRow;

  // Null once it was forgotten.
  readonly code: string | null;

  // In the order it heard them, without those that were forgotten or have expired.
  readonly heard: readonly HeardCall[];

  // Whether an answer that it relies on is gone.
  readonly isMissingAnswer: boolean;
}

const startedPayload = z.object({ code: z.string() });

const answer: z.ZodType<Answer> = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), value: z.json() }),
  z.object({
    ok: z.literal(false),
    kind: z.string(),
    reason: z.string(),
    refusal: z.json().exactOptional(),
  }),
]);

const heardPayload = z.object({
  answer,
  changed: z.string().exactOptional(),
  picture: z.object({ fileID: z.string() }).exactOptional(),
});

// A script with everything it heard, or null for an ID that names none.
export async function readScript(
  tx: ReadTx<ScriptsScope>,
  scriptID: string,
): Promise<StoredScript | null> {
  const row = await tx.db
    .selectFrom('scripts_scripts')
    .selectAll()
    .where('script_id', '=', scriptID)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const heardRows = await tx.db
    .selectFrom('scripts_heard')
    .selectAll()
    .where('script_id', '=', scriptID)
    .orderBy('place')
    .execute();

  const payloads = await tx.readPayloads([
    row.started_event_id,
    ...heardRows.map((one) => one.event_id),
  ]);

  const started = payloads.get(row.started_event_id);

  const heard = heardRows.flatMap((one) => {
    const read = payloads.get(one.event_id);

    if (read?.kind !== 'present') {
      return [];
    }

    return [
      {
        operation: one.operation,
        count: one.count,
        kind: one.kind,
        actionID: one.action_id,
        sources: subjectList.parse(JSON.parse(one.sources)),
        isPrivate: one.is_private === 1,
        ...heardPayload.parse(read.payload),
      },
    ];
  });

  return {
    row,
    code: started?.kind === 'present' ? startedPayload.parse(started.payload).code : null,
    heard,
    isMissingAnswer: heard.length < heardRows.length,
  };
}
