import { z } from 'zod';
import type { V1Binding, V1CodingRecord } from '../types.ts';
import { V1_PAYLOADS } from './v1-payloads.ts';

// How v1 asked the service for a new session.
interface V1Start {
  readonly atMs: number;
  readonly name: string;
  readonly brief: string;
  readonly repo: { readonly url: string; readonly ref: string };
  readonly target: string;
  readonly agent: string | null;
  readonly model: string | null;
}

// null for each part whose words v1 no longer holds.
export interface BindingWords {
  readonly name: string | null;
  readonly brief: string | null;
  readonly start: V1Start | null;
}

const nameFields = z.object({ name: z.string() });
const briefFields = z.object({ body: z.string() });

// The name and the brief of a coding task, and the start it sent when it has one. records are those
// on the task's own thread.
export function pickBindingWords(
  binding: Pick<V1Binding, 'taskID'>,
  records: readonly V1CodingRecord[],
  actionID: string | null,
): BindingWords {
  const own = records.filter((record) => record.thread === binding.taskID);
  const created = own.find((record) => record.kind === 'task.created');

  const briefID =
    created === undefined ? undefined : V1_PAYLOADS.created.parse(created.payload).briefMessageID;

  const brief = own.find(
    (record) =>
      record.kind === 'task_message' &&
      V1_PAYLOADS.message.parse(record.payload).messageID === briefID,
  );

  const queued = own.find(
    (record) =>
      record.kind === 'action.queued' &&
      V1_PAYLOADS.queued.parse(record.payload).actionID === actionID,
  );

  return {
    name: nameFields.safeParse(created?.fields).data?.name ?? null,
    brief: briefFields.safeParse(brief?.fields).data?.body ?? null,
    start: queued === undefined ? null : parseStart(queued),
  };
}

const startArguments = z.object({
  name: z.string(),
  prompt: z.string(),
  repo: z.object({ url: z.string(), ref: z.string() }),
  target: z.object({ daemon: z.string(), target: z.string() }),
  agent: z.string().exactOptional(),
  model: z.string().exactOptional(),
});

const startFields = z.object({ arguments: startArguments });

function parseStart(queued: V1CodingRecord): V1Start | null {
  const asked = startFields.safeParse(queued.fields).data?.arguments;

  return asked === undefined
    ? null
    : {
        atMs: queued.atMs,
        name: asked.name,
        brief: asked.prompt,
        repo: asked.repo,
        target: `${asked.target.daemon}/${asked.target.target}`,
        agent: asked.agent ?? null,
        model: asked.model ?? null,
      };
}
