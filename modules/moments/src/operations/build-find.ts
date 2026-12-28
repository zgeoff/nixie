import { done, field } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import type { QueryVector } from '@heynixie/search';
import { THREAD_SUBJECT_TYPE, findAskingThread } from '@heynixie/threads';
import { z } from 'zod';
import {
  ACTION_TYPE,
  DEFAULT_FIND_LIMIT,
  MAX_FIND_LIMIT,
  MAX_QUERY_LENGTH,
  MESSAGE_TYPE,
  MIN_SIMILARITY,
  MOMENT_TYPE,
  READS_MOMENTS,
  TOOL_USE_TYPE,
} from '../constants.ts';
import { toMomentID } from '../to-moment-id.ts';
import type { MomentParts, MomentScope } from '../types.ts';
import { momentIDOutput } from './moment-id-output.ts';

const findInput = z.strictObject({
  query: z
    .string()
    .max(MAX_QUERY_LENGTH)
    .exactOptional()
    .describe(
      'What to look for, in words or by what it means, such as "trip budget". The best match comes first. Leave it out to list the newest first.',
    ),
  from: field.time().exactOptional().describe('Only moments kept from this time on.'),
  to: field.time().exactOptional().describe('Only moments kept before this time.'),
  threadID: field
    .id(THREAD_SUBJECT_TYPE)
    .exactOptional()
    .describe('Only moments of this thread. Leave it out for every thread.'),
  includeRetired: z
    .boolean()
    .exactOptional()
    .describe('true finds retired moments too. Leave it out for the active ones.'),
  after: z
    .string()
    .regex(/^\d{1,15}$/u)
    .exactOptional()
    .describe(
      'The next value of the page before, with the same other fields. It has no effect with a query, which gives one page.',
    ),
  limit: z
    .int()
    .min(1)
    .max(MAX_FIND_LIMIT)
    .exactOptional()
    .describe(
      `The most moments to return, from 1 to ${String(MAX_FIND_LIMIT)}. Leave it out for ${String(DEFAULT_FIND_LIMIT)}.`,
    ),
});

const foundMoment = z.strictObject({
  momentID: momentIDOutput,

  // null when the moment can't be read.
  title: z.string().nullable(),
  version: z.int(),
  state: z.enum(['active', 'retired']),
  keptAtMs: field.time(),

  // The thread it is from, whose model kept it, and the name of the task it works for.
  threadID: field.id(THREAD_SUBJECT_TYPE),
  taskName: z.string().nullable(),
  editedAtMs: field.time().nullable(),
  reflectionCount: z.int(),
});

const findOutput = z.strictObject({
  moments: z.array(foundMoment),
  next: z.string().nullable(),

  // false when a search went by words alone.
  isMeaningReady: z.boolean(),

  // Where the newest forget that can affect an export stands in the log. A reader of many pages starts again when
  // it moved, so it holds no forgotten words. No thread gets it.
  lastForgetSeq: z.int().exactOptional(),
});

export function buildFind(
  parts: MomentParts,
  rankTexts: (ids: readonly string[], query: string) => readonly string[],
) {
  return parts.kit.operation({
    description:
      'Finds kept moments, and returns each with its ID, title, state, version and when it was kept. Use it to find the conversation where a rule was set or a case was decided, then read it with moments_read. A search looks through titles, notes and reflections. While isMeaningReady is false it went by words alone, so try other words before you take a moment as missing.',
    input: findInput,
    content: ['query'],
    output: findOutput,
    impact: () => READS_MOMENTS,
    describe: () => ({ sentence: 'Find moments', fields: [] }),
    prepare: (input): Promise<QueryVector | null> => {
      const query = input.query?.trim() ?? '';

      return query === '' ? Promise.resolve(null) : parts.search.encodeQuery(query);
    },
    apply: async (tx, input, vector) => {
      const limit = input.limit ?? DEFAULT_FIND_LIMIT;

      const forgets =
        findAskingThread(tx.action.cause) === null
          ? {
              lastForgetSeq: await tx.readLastForgetSeq([
                MOMENT_TYPE,
                MESSAGE_TYPE,
                TOOL_USE_TYPE,
                ACTION_TYPE,
                ...parts.options.linksTo,
              ]),
            }
          : {};

      if (vector === null) {
        const rows = await selectStretches(tx, input)
          .$if(input.after !== undefined, (select) =>
            select.where('stretch.kept_seq', '<', Number(input.after)),
          )
          .orderBy('stretch.kept_seq', 'desc')
          .limit(limit + 1)
          .execute();

        const page = rows.slice(0, limit);
        const last = page.at(-1);

        return done({
          moments: await readFound(tx, parts, page),
          next: rows.length > limit && last !== undefined ? String(last.kept_seq) : null,
          isMeaningReady: true,
          ...forgets,
        });
      }

      const rows = await selectStretches(tx, input).orderBy('stretch.kept_seq', 'desc').execute();

      const byID = new Map(rows.map((row) => [row.moment_id, row]));

      // Keep five extra candidates on each side so a match in both can rise onto the page.
      const candidates = limit + 5;

      const found = parts.search.readHits({
        // Only ask the index for meaning. Its word tokenizer loses literal parts of words.
        text: '',
        query: vector,
        limit: candidates,
        minSimilarity: MIN_SIMILARITY,
        isVisible: (subject) => byID.has(subject.id),
      });

      const matches = rankTexts([...byID.keys()], input.query ?? '').slice(0, candidates);

      const scores = new Map<string, number>();

      // Fuse the two ranks with the same offset as search. Counts and similarities differ in scale.
      for (const ranking of [matches, found.hits.map((hit) => hit.subject.id)]) {
        for (const [rank, id] of ranking.entries()) {
          scores.set(id, (scores.get(id) ?? 0) + 1 / (61 + rank));
        }
      }

      const hits = [...scores]
        .toSorted((left, right) => right[1] - left[1])
        .flatMap(([id]) => byID.get(id) ?? []);

      // A body can become unreadable after indexing. Leave it in the unfiltered list only.
      const moments: z.infer<typeof foundMoment>[] = [];
      let offset = 0;

      while (offset < hits.length && moments.length < limit) {
        const batch = hits.slice(offset, offset + limit - moments.length);

        const opened = await readFound(tx, parts, batch);

        moments.push(...opened.filter((moment) => moment.title !== null));

        offset += batch.length;
      }

      return done({
        moments,
        next: null,
        isMeaningReady: found.mode === 'hybrid' && found.fallback === undefined,
        ...forgets,
      });
    },
  });
}

type FindInput = z.infer<typeof findInput>;

function selectStretches(tx: ReadTx<MomentScope>, input: FindInput) {
  let select = tx.db
    .selectFrom('moments_stretches as stretch')
    .innerJoin('moments_moment_items as item', 'item.item_id', 'stretch.moment_id')
    .select([
      'stretch.moment_id',
      'stretch.thread_id',
      'stretch.kept_at_ms',
      'stretch.kept_seq',
      'stretch.edited_at_ms',
      'stretch.reflection_count',
      'item.version',
      'item.is_retired',
    ])
    .where('item.is_forgotten', '=', 0);

  if (input.includeRetired !== true) {
    select = select.where('item.is_retired', '=', 0);
  }

  if (input.from !== undefined) {
    select = select.where('stretch.kept_at_ms', '>=', input.from);
  }

  if (input.to !== undefined) {
    select = select.where('stretch.kept_at_ms', '<', input.to);
  }

  if (input.threadID !== undefined) {
    select = select.where('stretch.thread_id', '=', input.threadID);
  }

  return select;
}

type StretchRow = Awaited<ReturnType<ReturnType<typeof selectStretches>['execute']>>[number];

const threadIDOutput = field.id(THREAD_SUBJECT_TYPE);

// Each moment with its title, in the order given.
async function readFound(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  rows: readonly StretchRow[],
): Promise<z.infer<typeof foundMoment>[]> {
  const reads = await parts.items.readMany(
    tx,
    rows.map((row) => ({ type: MOMENT_TYPE, id: row.moment_id })),
  );

  const threadIDs = [...new Set(rows.map((row) => row.thread_id))];

  const taskNames = new Map<string, string | null>();

  for (const threadID of threadIDs) {
    const worked = await parts.options.readTask(tx.wired, threadID);

    taskNames.set(threadID, worked?.name ?? null);
  }

  return rows.map((row, index) => {
    const read = reads[index];

    return {
      momentID: toMomentID(row.moment_id),
      title: read?.kind === 'found' ? read.item.body.title : null,
      version: row.version,
      state: row.is_retired === 1 ? 'retired' : 'active',
      keptAtMs: row.kept_at_ms,
      threadID: threadIDOutput.parse(row.thread_id),
      taskName: taskNames.get(row.thread_id) ?? null,
      editedAtMs: row.edited_at_ms,
      reflectionCount: row.reflection_count,
    };
  });
}
