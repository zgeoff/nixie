import type { ErasableFields, Log, LogTables } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { sql } from 'kysely';
import { z } from 'zod';
import { readImageRow } from './read-image-row';

export interface ImageForgetTarget {
  readonly thread: string;
  readonly sequence: number;
}

export interface ImageForgetTargets {
  // the short ID of the image
  readonly image: string;
  readonly uuid: string;
  readonly targets: readonly ImageForgetTarget[];
}

// The records that a forget of the image takes, on whichever thread each one sits: its call and
// result, every record that names it, and the calls and results that quote its name or prompt back.
// Null when no image has the ID. Pass a log on a write transaction to read inside it.
export async function readImageForgetTargets(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  id: string,
): Promise<ImageForgetTargets | null> {
  const row = await readImageRow(log, id);

  if (row === null) {
    return null;
  }

  const db = log.writer.db.$extendTables<LogTables>();

  const result = await db
    .selectFrom('records')
    .select(['sequence', 'thread', 'parent'])
    .where('sequence', '=', row.sequence)
    .executeTakeFirst();

  const call =
    result?.parent === null || result?.parent === undefined
      ? undefined
      : await db
          .selectFrom('records')
          .select(['sequence', 'thread'])
          .where('sequence', '=', result.parent)
          .executeTakeFirst();

  const names = await db
    .selectFrom('records')
    .select(['sequence', 'thread'])
    .where('kind', '=', 'image.named')
    .where(sql`json_extract(payload, '$.image')`, '=', row.image_id)
    .execute();

  const quoting = await readQuotingRecords(log, { image: row.image_id, uuid: row.uuid });

  const bySequence = new Map<number, ImageForgetTarget>();

  for (const record of [call, result, ...names, ...quoting]) {
    if (record !== undefined && record.thread !== null) {
      bySequence.set(record.sequence, { thread: record.thread, sequence: record.sequence });
    }
  }

  return {
    image: row.image_id,
    uuid: row.uuid,
    targets: [...bySequence.values()].toSorted((left, right) => left.sequence - right.sequence),
  };
}

// the tools whose results quote the name or the prompt of an image they name
const quotingTools = ['image.name', 'image.list', 'image.read'];

interface Locatable {
  readonly sequence: number;
  readonly thread: string | null;
}

// the two IDs a call can name an image by: a session can hold the UUID from before the short ID
interface ImageIDs {
  readonly image: string;
  readonly uuid: string;
}

async function readQuotingRecords(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  ids: ImageIDs,
): Promise<Locatable[]> {
  const db = log.writer.db.$extendTables<LogTables>();

  // A rename call whose refusal is not written yet still holds the name it asked for.
  const results = await db
    .selectFrom('records as call')
    .leftJoin('records as result', (join) =>
      join.onRef('result.parent', '=', 'call.sequence').on('result.kind', '=', 'tool_result'),
    )
    .select([
      'result.sequence as result_sequence',
      'result.thread as result_thread',
      'call.sequence as call_sequence',
      'call.thread as call_thread',
      sql`json_extract(call.payload, '$.tool')`.as('tool'),
    ])
    .where('call.kind', '=', 'tool_called')
    .where(sql`json_extract(call.payload, '$.tool')`, 'in', quotingTools)
    .execute();

  if (results.length === 0) {
    return [];
  }

  const entries = await readRecords(log, {
    afterSequence: 0,
    sequences: results.flatMap((result) =>
      result.result_sequence === null
        ? [result.call_sequence]
        : [result.result_sequence, result.call_sequence],
    ),
    limit: results.length * 2,
  });

  const readable = new Map(entries.map((entry) => [entry.record.sequence, entry.record.erasable]));

  const located: Locatable[] = [];

  for (const result of results) {
    const isNaming = result.tool === 'image.name';

    const isQuotingResult =
      result.result_sequence !== null && isQuoting(readable.get(result.result_sequence), ids.image);

    const isNamingCall = isNaming && isNamedBy(readable.get(result.call_sequence), ids);

    if (result.result_sequence !== null && (isQuotingResult || isNamingCall)) {
      located.push({ sequence: result.result_sequence, thread: result.result_thread });
    }

    if (isNaming && (isQuotingResult || isNamingCall)) {
      located.push({ sequence: result.call_sequence, thread: result.call_thread });
    }
  }

  return located;
}

const listedImageSchema = z.object({ image: z.string() });

const quotedResultSchema = z.object({
  result: z.object({
    image: z.string().optional(),
    images: z.array(listedImageSchema).optional(),
  }),
});

function isQuoting(erasable: ErasableFields | undefined, image: string): boolean {
  if (erasable?.status !== 'readable') {
    return false;
  }

  const parsed = quotedResultSchema.safeParse(erasable.fields);

  if (!parsed.success) {
    return false;
  }

  const listed = parsed.data.result.images ?? [];

  return parsed.data.result.image === image || listed.some((entry) => entry.image === image);
}

const calledSchema = z.object({ input: z.object({ image: z.string() }) });

// A rename that was refused has no image in its result, so its call names the image by its input,
// with either ID.
function isNamedBy(erasable: ErasableFields | undefined, ids: ImageIDs): boolean {
  if (erasable?.status !== 'readable') {
    return false;
  }

  const parsed = calledSchema.safeParse(erasable.fields);

  return (
    parsed.success &&
    (parsed.data.input.image === ids.image || parsed.data.input.image === ids.uuid)
  );
}
