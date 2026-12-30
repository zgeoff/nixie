import { SendRefusedError, done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { pickTries } from '../call/pick-tries.ts';
import { runServiceCall } from '../call/run-service-call.ts';
import { probeIsConnected } from '../connection/probe-is-connected.ts';
import { CODING_KINDS, INPUT_CHARS, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { codingRefusal } from '../refusals/coding-refusal.ts';
import type { CodingRefusal } from '../refusals/coding-refusal.ts';
import { describeCodingRefusal } from '../refusals/describe-coding-refusal.ts';
import { codingIDField } from '../sessions/coding-id-field.ts';
import { toCodingID } from '../to-coding-id.ts';
import type { CodingParts, CodingScope } from '../types.ts';
import { inputIntent } from './input-intent.ts';
import type { InputIntent } from './input-intent.ts';
import { readInputImpact } from './read-input-impact.ts';
import { readInputPlan } from './read-input-plan.ts';
import { readInputText } from './read-input-text.ts';
import { readSessionName } from './read-session-name.ts';

const steerInput = z.strictObject({
  codingID: codingIDField,
  text: z
    .string()
    .min(1)
    .max(INPUT_CHARS)
    .describe('What to work on next, word for word, such as "Add a test for an empty tray".'),
});

const steerOutput = z.object({ codingID: field.id(SESSION_SUBJECT_TYPE) });

const DESCRIPTION = [
  'Tells a coding session what to work on next.',
  'Use it to answer a plain question, change its course, add a step or let an idle session go on.',
  'To ask something without changing its work, use coding_message.',
  'When a session shows a menu, use coding_choose.',
].join(' ');

type SteerOutput = z.output<typeof steerOutput>;

// Types the text into the session. The service takes no key for it, so nixie never repeats one.
export function buildSteer(
  parts: CodingParts,
): Operation<
  CodingScope,
  z.output<typeof steerInput>,
  SteerOutput,
  CodingRefusal,
  undefined,
  InputIntent
> {
  return {
    description: DESCRIPTION,
    input: steerInput,
    content: ['text'],
    output: steerOutput,
    refusal: codingRefusal,
    describeRefusal: describeCodingRefusal,
    isOffered: probeIsConnected,
    check: async (input, tx) => {
      const plan = await readInputPlan(tx, input.codingID);

      return plan.kind === 'refused' ? refuse(plan.refusal) : undefined;
    },
    impact: (input, tx) => readInputImpact(tx, input.codingID),
    describe: async (input, tx) => {
      const name = await readSessionName(tx, input.codingID);

      return {
        sentence: `Tell the coding session ${name} what to work on`,
        fields: [{ label: 'Text', value: input.text }],
      };
    },
    apply: async (tx, input) => {
      const plan = await readInputPlan(tx, input.codingID);

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      const wordsID = await writeCodingEvent(tx, {
        kind: CODING_KINDS.wordsKept,
        sessionID: input.codingID,
        clear: {},
        payload: { text: input.text },
      });

      // Written before the text goes out, so what the session says at once counts as a round.
      await writeCodingEvent(tx, {
        kind: CODING_KINDS.steered,
        sessionID: input.codingID,
        clear: { threadID: plan.intent.threadID },
      });

      return tx.send({ ...plan.intent, wordsID });
    },
    send: {
      intent: inputIntent,
      retry: { kind: 'never' },
      whenUnknown: 'ask',
      waitMs: parts.settings.toolWaitMs,
      tries: pickTries,
      attempt: async (intent, context) => {
        const text = await readInputText(context, intent);

        // The state nixie has can be a minute old.
        const live = await runServiceCall(context, parts, (called) =>
          called.service.read(called.line, intent.externalID, { prompt: false, turns: 0 }),
        );

        if (live.kind === 'missing' || live.value.state === 'ended') {
          throw new SendRefusedError('The coding session has ended.', { changed: 'nothing' });
        }

        const typed = await runServiceCall(context, parts, (called) =>
          called.service.steer(called.line, intent.externalID, text),
        );

        if (typed.kind === 'missing') {
          throw new SendRefusedError('The coding session has ended.', { changed: 'nothing' });
        }

        return null;
      },
      record: (_tx, intent, outcome) => {
        const steered =
          outcome.kind === 'done' ? done({ codingID: toCodingID(intent.codingID) }) : undefined;

        return Promise.resolve(steered);
      },
    },
  };
}
