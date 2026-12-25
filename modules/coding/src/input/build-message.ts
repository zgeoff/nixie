import { SendRefusedError, done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { pickTries } from '../call/pick-tries.ts';
import { runServiceCall } from '../call/run-service-call.ts';
import { CODING_KINDS, INPUT_CHARS, KEY_WINDOW_MS, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { codingRefusal } from '../refusals/coding-refusal.ts';
import type { CodingRefusal } from '../refusals/coding-refusal.ts';
import { describeCodingRefusal } from '../refusals/describe-coding-refusal.ts';
import { codingIDField } from '../sessions/coding-id-field.ts';
import { toCodingID } from '../to-coding-id.ts';
import type { CodingParts, CodingScope } from '../types.ts';
import { inputIntent } from './input-intent.ts';
import { readInputImpact } from './read-input-impact.ts';
import { readInputPlan } from './read-input-plan.ts';
import { readInputText } from './read-input-text.ts';
import { readSessionName } from './read-session-name.ts';

const messageIntent = inputIntent.extend({ actionID: z.string() });

type MessageIntent = z.infer<typeof messageIntent>;

const messageInput = z.strictObject({
  codingID: codingIDField,
  text: z
    .string()
    .min(1)
    .max(INPUT_CHARS)
    .describe('The question, word for word, such as "Which files have you changed?".'),
});

const messageOutput = z.object({
  codingID: field.id(SESSION_SUBJECT_TYPE),
  messageID: z.string(),
});

const DESCRIPTION = [
  'Asks a coding session a side question, without changing what it works on.',
  'Use it to learn how far it got, or why it chose something.',
  'The answer comes later, as a message that wakes you, and never in the result.',
].join(' ');

// Sends the text beside the session's input. Whoever sent it hears the answer.
export function buildMessage(
  parts: CodingParts,
): Operation<
  CodingScope,
  z.output<typeof messageInput>,
  z.output<typeof messageOutput>,
  CodingRefusal,
  undefined,
  MessageIntent,
  { readonly messageRef: string }
> {
  return {
    description: DESCRIPTION,
    input: messageInput,
    content: ['text'],
    output: messageOutput,
    refusal: codingRefusal,
    describeRefusal: describeCodingRefusal,
    check: async (input, tx) => {
      const plan = await readInputPlan(tx, input.codingID);

      return plan.kind === 'refused' ? refuse(plan.refusal) : undefined;
    },
    impact: (input, tx) => readInputImpact(tx, input.codingID),
    describe: async (input, tx) => {
      const name = await readSessionName(tx, input.codingID);

      return {
        sentence: `Ask the coding session ${name} something`,
        fields: [{ label: 'Text', value: input.text }],
      };
    },
    apply: async (tx, input) => {
      const plan = await readInputPlan(tx, input.codingID);

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      await writeCodingEvent(tx, {
        kind: CODING_KINDS.answerDue,
        sessionID: plan.intent.codingID,
        clear: { actionID: tx.action.id, threadID: plan.intent.threadID },
      });

      const wordsID = await writeCodingEvent(tx, {
        kind: CODING_KINDS.wordsKept,
        sessionID: input.codingID,
        clear: {},
        payload: { text: input.text },
      });

      return tx.send({ ...plan.intent, wordsID, actionID: tx.action.id });
    },
    send: {
      intent: messageIntent,
      retry: { kind: 'with-key', windowMs: KEY_WINDOW_MS },
      waitMs: parts.settings.toolWaitMs,
      tries: pickTries,
      attempt: async (intent, context) => {
        const text = await readInputText(context, intent);

        const sent = await runServiceCall(context, parts, (called) =>
          called.service.message(called.line, intent.externalID, text, context.key),
        );

        if (sent.kind === 'missing') {
          throw new SendRefusedError('The coding session has ended.', { changed: 'nothing' });
        }

        return { messageRef: sent.value.messageRef };
      },
      record: async (tx, intent, outcome) => {
        const sessionID = intent.codingID;
        const messageRef = outcome.kind === 'done' ? (outcome.sent?.messageRef ?? null) : null;

        if (messageRef === null) {
          await writeCodingEvent(tx, {
            kind: CODING_KINDS.messageFailed,
            sessionID,
            clear: { actionID: intent.actionID },
          });

          return;
        }

        await writeCodingEvent(tx, {
          kind: CODING_KINDS.messageSent,
          sessionID,
          clear: { actionID: intent.actionID, threadID: intent.threadID, messageRef },
        });

        return done({ codingID: toCodingID(sessionID), messageID: messageRef });
      },
    },
  };
}
