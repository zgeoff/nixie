import { done, field, invalid, refuse } from '@heynixie/kernel';
import type { FeatureKit, ReadTx } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import { z } from 'zod';
import { readResultPage } from '../reads/read-result-page.ts';
import { readWholeResult } from '../reads/read-whole-result.ts';
import type { LoopScope } from '../types.ts';
import { readResultsInput } from './read-results-input.ts';
import type { ReadResultsInput } from './read-results-input.ts';

const ACTION_TYPE = 'kernel.action';
const DEFAULT_LIMIT = 20;

const RESULT = z.strictObject({
  actionID: field.id(ACTION_TYPE),
  name: z.string(),
  atMs: field.time(),
  text: field.outsideText().nullable(),
  isCut: z.boolean(),
});

const OUTPUT = z.strictObject({ results: z.array(RESULT), next: z.string().nullable() });

const REFUSAL = z.strictObject({
  kind: z.enum(['no-thread', 'unknown-result', 'inside-character', 'past-end']),
});

const REFUSALS = {
  'no-thread': 'Only a thread has results of its own to read.',
  'unknown-result': 'No result of this thread has that actionID. List the results to find it.',
  'inside-character': 'after is inside a character; pass a next value as given.',
  'past-end': 'after is past the end of the result; pass a next value as given.',
} as const;

const DESCRIPTION = [
  'Lists what your own tools returned earlier on this thread, newest first, each with its actionID, the tool and the time.',
  'Use it when you need a result that a summary left out, such as a total you read last week.',
  'To find what was said, use log_read. To see what nixie did outside this thread, use kernel_activity.',
  'It shows the first 2,000 characters of each result.',
  'When isCut is true, pass its actionID as action to read it whole, a page at a time.',
  'Pass next back as after to read the next page.',
  'A forgotten or private result has a null text, and no search finds it.',
].join(' ');

// The assistant reads back the results of its own thread, past every summary. The thread comes from
// the action's cause and never from the input, so no thread reads another's.
export function buildReadResults(kit: FeatureKit<LoopScope>, scrubText: (text: string) => string) {
  return kit.operation({
    description: DESCRIPTION,
    toolName: 'results_read',
    input: readResultsInput,
    output: OUTPUT,
    refusal: REFUSAL,
    content: ['query'],
    describeRefusal: (refused) => REFUSALS[refused.kind],
    check: (request) => findInputIssue(request),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: "Read the results of this thread's own tools", fields: [] }),
    apply: async (tx, request) => {
      const threadID = tx.action.cause.findLast(
        (subject) => subject.type === THREAD_SUBJECT_TYPE,
      )?.id;

      if (threadID === undefined) {
        return refuse({ kind: 'no-thread' as const });
      }

      const reading: ReadTx<LoopScope> = tx;
      const after = pickAfter(request.after);

      if (request.action !== undefined) {
        const read = await readWholeResult(reading, {
          threadID,
          actionID: request.action,
          start: after ?? 0,
          scrubText,
        });

        return read.kind === 'page' ? done(read.page) : refuse({ kind: read.kind });
      }

      const page = await readResultPage(reading, {
        threadID,
        query: request.query ?? null,
        beforeSeq: after,
        limit: request.limit ?? DEFAULT_LIMIT,
        scrubText,
      });

      return done(page);
    },
  });
}

// A cursor from the other kind of read would start the page at a place that means nothing here.
function findInputIssue(request: ReadResultsInput) {
  const isWhole = request.action !== undefined;

  if (isWhole && (request.query !== undefined || request.limit !== undefined)) {
    return invalid(['action'], 'pass action alone, or with after to read its next page');
  }

  return request.after === undefined || request.after.startsWith('m') === isWhole
    ? undefined
    : invalid(
        ['after'],
        'after comes from another kind of read, so start this read again without it',
      );
}

function pickAfter(after: string | undefined): number | null {
  return after === undefined ? null : Number(after.replace(/^m/u, ''));
}
