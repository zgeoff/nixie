import type { ThreadToolUse } from '@heynixie/agent';
import { done, invalid, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx, SubjectRef } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { HeldQuery } from '@heynixie/versions';
import { z } from 'zod';
import { CHANGES_MOMENT, MOMENT_TYPE } from '../constants.ts';
import { buildEdgeRef } from '../inputs/build-edge-ref.ts';
import { momentTarget, titleField } from '../inputs/constants.ts';
import { readAsked } from '../reads/read-asker.ts';
import { readChangeableMoment } from '../reads/read-changeable-moment.ts';
import type { Refused } from '../reads/read-changeable-moment.ts';
import type { KeptMoment, MomentBody } from '../state/build-moment-items.ts';
import { readStretchCalls } from '../stretch/read-stretch-calls.ts';
import { countStretchMessages } from '../stretch/read-stretch-messages.ts';
import { resolveStretch } from '../stretch/resolve-stretch.ts';
import { writeToolUses } from '../stretch/write-tool-uses.ts';
import type { MomentParts, MomentScope } from '../types.ts';
import { describeMomentRefusal, momentRefusal } from './moment-refusal.ts';
import { pickTouchedMoments } from './pick-touched-moments.ts';
import { readShownTitle } from './read-shown-title.ts';
import { versionOutput } from './version-output.ts';
import { writeMomentEdit } from './write-moment-edit.ts';

export function buildEdit(parts: MomentParts) {
  return parts.kit.operation({
    description:
      'Changes the title of a moment, or where its stretch starts and ends, and returns its new version. Use it to fix either after you kept it. Only the thread that a moment is from can move its ends. To write your reading of a moment, use moments_reflect.',
    input: buildEditInput(parts.options.messageReference),
    content: ['title'],
    output: versionOutput,
    refusal: momentRefusal,
    describeRefusal: describeMomentRefusal,
    check: async (input, tx) => {
      const hasTitle = input.title !== undefined;
      const edgeCount = [input.first, input.last].filter((edge) => edge !== undefined).length;

      if (hasTitle ? edgeCount > 0 : edgeCount < 2) {
        return invalid([], 'pass title alone, or first and last together');
      }

      const asked = await readAsked(tx, parts.options, { actor: tx.action.actor, input });
      const planned = await readPlannedEdit(tx, parts, asked, tx.action.cause);

      return planned.kind === 'refused' ? planned : undefined;
    },
    impact: (input) => ({ ...CHANGES_MOMENT, uses: [{ type: MOMENT_TYPE, id: input.momentID }] }),
    describe: async (input, tx) => {
      const shown = await readShownTitle(tx, parts, input.momentID);

      return {
        sentence:
          input.title === undefined ? `Move the ends of ${shown.name}` : `Rename ${shown.name}`,
        fields:
          input.title === undefined
            ? []
            : [{ label: 'New title', value: input.title, edit: { path: ['title'], kind: 'text' } }],
        basis: shown.basis,
      };
    },
    sources: pickTouchedMoments,
    apply: async (tx, input) => {
      const asked = await readAsked(tx, parts.options, { actor: tx.action.actor, input });
      const planned = await readPlannedEdit(tx, parts, asked, tx.action.cause);

      if (planned.kind === 'refused') {
        return planned;
      }

      await writeToolUses(tx, parts.options, planned.moment.item, planned.calls);

      const version = await writeMomentEdit(tx, parts, planned.moment, planned.body);

      return done({ version });
    },
  });
}

function buildEditInput(reference: MomentParts['options']['messageReference']) {
  const edgeRef = buildEdgeRef(reference);

  return z.strictObject({
    ...momentTarget,
    title: titleField
      .exactOptional()
      .describe('A new title, up to 120 characters. Pass it alone, or pass first and last.'),
    first: edgeRef
      .exactOptional()
      .describe(
        'The new first message or tool use, on the thread of the moment. Pass it with last.',
      ),
    last: edgeRef
      .exactOptional()
      .describe('The new last message or tool use, no earlier than first. Pass it with first.'),
  });
}

type PlannedEdit =
  | {
      readonly kind: 'planned';
      readonly moment: KeptMoment;
      readonly body: MomentBody;

      // The tool uses that the moved stretch holds.
      readonly calls: readonly ThreadToolUse[];
    }
  | Refused;

type EditInput = z.infer<ReturnType<typeof buildEditInput>>;

async function readPlannedEdit(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  input: EditInput & { readonly asker: HeldQuery },
  cause: ActionOrigin['cause'],
): Promise<PlannedEdit> {
  const found = await readChangeableMoment(tx, parts, input);

  if (found.kind === 'refused') {
    return found;
  }

  const moment = found.moment;
  const askingID = findAskingThread(cause);

  if (input.first !== undefined && input.last !== undefined) {
    return readMovedStretch(tx, parts, { moment, first: input.first, last: input.last, askingID });
  }

  return input.title === undefined || input.title === moment.body.title
    ? refuse({ kind: 'unchanged' })
    : {
        kind: 'planned',
        moment,
        body: { ...moment.body, title: input.title, isTitleYours: askingID === null },
        calls: [],
      };
}

interface Move {
  readonly moment: KeptMoment;
  readonly first: SubjectRef;
  readonly last: SubjectRef;

  // The thread that asks, or null when the user does.
  readonly askingID: string | null;
}

async function readMovedStretch(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  move: Move,
): Promise<PlannedEdit> {
  const moment = move.moment;
  const threadID = moment.body.threadID;

  if (move.askingID !== null && move.askingID !== threadID) {
    return refuse({ kind: 'not-on-your-thread' });
  }

  const resolved = await resolveStretch(tx.wired, parts.options, {
    threadID,
    first: move.first,
    last: move.last,
  });

  if (resolved.kind === 'refused') {
    return resolved;
  }

  const stretch = resolved.stretch;

  if (stretch.firstSeq === moment.body.firstSeq && stretch.lastSeq === moment.body.lastSeq) {
    return refuse({ kind: 'unchanged' });
  }

  const calls = await readStretchCalls(tx.wired, parts.options, stretch);
  const messageCount = await countStretchMessages(tx.wired, parts.options, stretch);

  return {
    kind: 'planned',
    moment,
    body: { ...moment.body, ...stretch, recordCount: messageCount + calls.length },
    calls,
  };
}
