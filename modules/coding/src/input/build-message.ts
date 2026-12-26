import { SendRefusedError, done, field, refuse } from '@heynixie/kernel';
import type { Operation, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { pickTries } from '../call/pick-tries.ts';
import { runServiceCall } from '../call/run-service-call.ts';
import { CODING_KINDS, INPUT_CHARS, KEY_WINDOW_MS, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { writeUnanswered } from '../record/write-unanswered.ts';
import { codingRefusal } from '../refusals/coding-refusal.ts';
import type { CodingRefusal } from '../refusals/coding-refusal.ts';
import { describeCodingRefusal } from '../refusals/describe-coding-refusal.ts';
import { codingIDField } from '../sessions/coding-id-field.ts';
import { readSession } from '../state/read-session.ts';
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

  // The service's own ID.
  messageID: field.outsideText(),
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

      const wordsID = await writeCodingEvent(tx, {
        kind: CODING_KINDS.wordsKept,
        sessionID: input.codingID,
        clear: {},
        payload: { text: input.text },
      });

      await writeCodingEvent(tx, {
        kind: CODING_KINDS.answerDue,
        sessionID: plan.intent.codingID,
        clear: { actionID: tx.action.id, threadID: plan.intent.threadID, wordsID },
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
        const messageRef = outcome.kind === 'done' ? (outcome.sent?.messageRef ?? null) : null;

        if (messageRef === null) {
          await writeCodingEvent(tx, {
            kind: CODING_KINDS.messageFailed,
            sessionID: intent.codingID,
            clear: { actionID: intent.actionID, state: toMessageState(outcome) },
          });
        } else {
          await writeMessageSent(tx, intent, messageRef);
        }

        return messageRef === null
          ? undefined
          : done({ codingID: toCodingID(intent.codingID), messageID: messageRef });
      },
    },
  };
}

type MessageOutcome =
  | { readonly kind: 'done' }
  | { readonly kind: 'failed' | 'abandoned'; readonly mayHaveGone?: true };

// How far a message got that the service gave no ID for.
function toMessageState(outcome: MessageOutcome): 'sent' | 'failed' | 'unsure' {
  if (outcome.kind === 'done') {
    return 'sent';
  }

  return outcome.mayHaveGone === true ? 'unsure' : 'failed';
}

async function writeMessageSent(
  tx: WriteTx<CodingScope>,
  intent: MessageIntent,
  messageRef: string,
): Promise<void> {
  const sessionID = intent.codingID;

  await writeCodingEvent(tx, {
    kind: CODING_KINDS.messageSent,
    sessionID,
    clear: { actionID: intent.actionID, threadID: intent.threadID, messageRef },
  });

  const session = await readSession(tx, sessionID);

  const end = await tx.db
    .selectFrom('coding_history')
    .select('seq')
    .where('session_id', '=', sessionID)
    .where('kind', '=', 'ended')
    .orderBy('seq', 'desc')
    .executeTakeFirst();

  // The session ended while the message was out, so its end could not name this one. It may run again
  // by now.
  if (session !== null && end !== undefined) {
    await writeUnanswered(tx, session, tx.nowMs, end.seq);
  }
}
