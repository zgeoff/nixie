import { done, field } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import type { QueryVector } from '@heynixie/search';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import { heldItemFields, whoseInput } from '@heynixie/versions';
import type { HeldItem } from '@heynixie/versions';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import {
  DEFAULT_FIND_LIMIT,
  MAX_FIND_LIMIT,
  MAX_QUERY_LENGTH,
  MIN_SIMILARITY,
  MOMENT_TYPE,
  READS_MOMENTS,
} from '../constants.ts';
import { readAsker } from '../reads/read-asker.ts';
import { readHeldMoments } from '../reads/read-held-moments.ts';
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
  whose: whoseInput.exactOptional(),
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
  ...heldItemFields,
  momentID: momentIDOutput,

  // null when the moment can't be read.
  title: z.string().nullable(),
  version: z.int(),
  state: z.enum(['active', 'retired']),
  keptAtMs: field.time(),

  // The thread it is from, whose model kept it, and the name of the task it works for.
  threadID: field.id(THREAD_SUBJECT_TYPE),
  editedAtMs: field.time().nullable(),
  reflectionCount: z.int(),
});

const findOutput = z.strictObject({
  moments: z.array(foundMoment),
  next: z.string().nullable(),

  // false when a search went by words alone.
  isMeaningReady: z.boolean(),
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

      const reader = await readAsker(tx, parts.options, tx.action.actor);

      const asker = { ...reader, whose: input.whose };

      const held = await readHeldMoments(tx, parts, asker);

      if (vector === null) {
        const all = await selectStretches(tx, input)
          .$if(input.after !== undefined, (select) =>
            select.where('stretch.kept_seq', '<', Number(input.after)),
          )
          .orderBy('stretch.kept_seq', 'desc')
          .execute();

        // the limit counts only the moments within reach
        const rows = all.filter((row) => held.has(row.moment_id)).slice(0, limit + 1);
        const page = rows.slice(0, limit);
        const last = page.at(-1);

        return done({
          moments: await readFound(tx, parts, { rows: page, held }),
          next: rows.length > limit && last !== undefined ? String(last.kept_seq) : null,
          isMeaningReady: true,
        });
      }

      const all = await selectStretches(tx, input).orderBy('stretch.kept_seq', 'desc').execute();

      const rows = all.filter((row) => held.has(row.moment_id));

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

        const opened = await readFound(tx, parts, { rows: batch, held });

        moments.push(...opened.filter((moment) => moment.title !== null));

        offset += batch.length;
      }

      return done({
        moments,
        next: null,
        isMeaningReady: found.mode === 'hybrid' && found.fallback === undefined,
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

interface Found {
  readonly rows: readonly StretchRow[];

  // whose each of the rows is
  readonly held: ReadonlyMap<string, HeldItem>;
}

// Each moment with its title, in the order given.
async function readFound(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  found: Found,
): Promise<z.infer<typeof foundMoment>[]> {
  const rows = found.rows;

  const reads = await parts.items.readMany(
    tx,
    rows.map((row) => ({ type: MOMENT_TYPE, id: row.moment_id })),
  );

  return rows.map((row, index) => {
    const read = reads[index];
    const item = found.held.get(row.moment_id);

    invariant(item !== undefined, 'each row found is within reach');

    return {
      agentID: item.agentID,
      isSystem: item.isSystem,
      momentID: toMomentID(row.moment_id),
      title: read?.kind === 'found' ? read.item.body.title : null,
      version: row.version,
      state: row.is_retired === 1 ? 'retired' : 'active',
      keptAtMs: row.kept_at_ms,
      threadID: threadIDOutput.parse(row.thread_id),
      editedAtMs: row.edited_at_ms,
      reflectionCount: row.reflection_count,
    };
  });
}
