import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ApplyTx, ReadTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CHANGES_MOMENT, MOMENT_TYPE } from '../constants.ts';
import { buildEdgeRef } from '../inputs/build-edge-ref.ts';
import { titleField } from '../inputs/constants.ts';
import { MOMENT_MESSAGE_TYPES } from '../messages/moment-message-types.ts';
import { readWeekCount } from '../reads/read-week-count.ts';
import { buildMomentClear } from '../state/build-moment-clear.ts';
import { readStretchCalls } from '../stretch/read-stretch-calls.ts';
import { countStretchMessages } from '../stretch/read-stretch-messages.ts';
import { resolveStretch } from '../stretch/resolve-stretch.ts';
import type { ResolvedStretch } from '../stretch/resolve-stretch.ts';
import { writeToolUses } from '../stretch/write-tool-uses.ts';
import { toMomentID } from '../to-moment-id.ts';
import type { MomentID, MomentParts, MomentScope } from '../types.ts';
import { momentIDOutput } from './moment-id-output.ts';
import { describeMomentRefusal, momentRefusal } from './moment-refusal.ts';

export function buildKeep(parts: MomentParts) {
  return parts.kit.operation({
    description:
      'Keeps a stretch of this conversation as a moment, so you or another model can read its exact words again long after the tool results in it are gone, and returns its ID. Use it where a rule was set or a hard case was decided, so the reason behind a fact stays. Write no reflection now: on a later turn, read the moment with moments_read, then add your reading with moments_reflect.',
    input: buildKeepInput(parts.options.messageReference),
    content: ['title'],
    output: z.strictObject({
      momentID: momentIDOutput,
      version: z.int(),
      keptThisWeek: z.int(),
    }),
    refusal: momentRefusal,
    describeRefusal: describeMomentRefusal,
    check: async (input, tx) => {
      const found = await readKeepable(tx, parts, input, tx.action.cause);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: () => CHANGES_MOMENT,
    describe: (input) => ({
      sentence: 'Keep a stretch of the conversation as a moment',
      fields: [{ label: 'Title', value: input.title, edit: { path: ['title'], kind: 'text' } }],
      approveLabel: 'Keep',
    }),

    // The answer holds none of the words that the stretch was read for.
    sources: (output) => [{ type: MOMENT_TYPE, id: output.momentID }],
    apply: async (tx, input) => {
      const found = await readKeepable(tx, parts, input, tx.action.cause);

      if (found.kind === 'refused') {
        return found;
      }

      const kept = await writeMoment(tx, parts, found.stretch, input.title);

      return done(kept);
    },
  });
}

function buildKeepInput(reference: MomentParts['options']['messageReference']) {
  const edge = buildEdgeRef(reference);

  return z.strictObject({
    first: edge.describe(
      'The first message or tool use of the stretch, by the ID you see on it, such as a message of this conversation.',
    ),
    last: edge.describe(
      'The last message or tool use of the stretch, by its ID. It is the first one again, or comes after it.',
    ),
    title: titleField,
  });
}

type KeepInput = z.infer<ReturnType<typeof buildKeepInput>>;

function readKeepable(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  input: KeepInput,
  cause: ActionOrigin['cause'],
): Promise<ResolvedStretch> {
  const threadID = findAskingThread(cause);

  return threadID === null
    ? Promise.resolve(refuse({ kind: 'not-on-your-thread' }))
    : resolveStretch(tx.wired, parts.options, { threadID, first: input.first, last: input.last });
}

async function writeMoment(
  tx: ApplyTx<MomentScope, never>,
  parts: MomentParts,
  stretch: Extract<ResolvedStretch, { kind: 'stretch' }>['stretch'],
  title: string,
) {
  const calls = await readStretchCalls(tx.wired, parts.options, stretch);
  const messageCount = await countStretchMessages(tx.wired, parts.options, stretch);

  const body = {
    title,
    isTitleYours: false,
    note: null,
    reflections: [],
    ...stretch,
    recordCount: messageCount + calls.length,
  };

  const written = await parts.items.write(tx, body, buildMomentClear(body));

  invariant(written.kind === 'applied', `the write of a moment ended ${written.kind}`);

  const momentID = toMomentID(written.item.item.id);

  await writeToolUses(tx, parts.options, written.item.item, calls);

  const week = await readWeekCount(tx, parts.options.conversationThreadID);

  await tellConversation(tx, parts, {
    momentID,
    title,
    threadID: stretch.threadID,
    keptThisWeek: week.total,
  });

  return { momentID, version: written.item.version, keptThisWeek: week.total };
}

interface KeptByTask {
  readonly momentID: MomentID;
  readonly title: string;
  readonly threadID: string;
  readonly keptThisWeek: number;
}

// The conversation reads its own keeps in its own results, so it hears only of another thread's.
async function tellConversation(
  tx: ApplyTx<MomentScope, never>,
  parts: MomentParts,
  kept: KeptByTask,
): Promise<void> {
  const options = parts.options;

  if (kept.threadID === options.conversationThreadID) {
    return;
  }

  const worked = await options.readTask(tx.wired, kept.threadID);

  await parts.messages.deliver(tx.wired, options.conversationThreadID, 'kept', {
    key: `kept/${kept.momentID}`,
    value: MOMENT_MESSAGE_TYPES.kept.value.parse({
      momentID: kept.momentID,
      title: kept.title.replaceAll(/\s+/gu, ' ').trim(),
      taskName: worked?.name ?? 'unnamed',
      keptThisWeek: kept.keptThisWeek,
    }),

    wake: false,
  });
}
