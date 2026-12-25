import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { SendRefusedError, done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';
import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import { ASK_INPUT } from '../ask/ask-input.ts';
import type { AskInput } from '../ask/ask-input.ts';
import { ASK_REFUSAL, describeAskRefusal } from '../ask/ask-refusal.ts';
import type { AskRefusal } from '../ask/ask-refusal.ts';
import { readAsked } from '../ask/read-asked.ts';
import type { AskDeps } from '../ask/read-asked.ts';
import { ASK_TIME_LIMIT_MS, ASK_WAIT_MS } from '../constants.ts';
import { readHasKey } from '../listener/read-has-key.ts';
import type { Keys, Listener, PaidPort, RecordingsScope } from '../types.ts';

export interface AskOptions extends AskDeps {
  readonly listener: Listener;
  readonly paid: PaidPort;
  readonly keys: Keys;
}

const askIntent = z.object({
  fileID: z.string(),
  question: z.string(),
  fromMs: z.int().nullable(),
  toMs: z.int().nullable(),
  keyRef: z.string(),
  model: z.string(),

  // The action's ID, so the same action twice is one charge.
  chargeKey: z.string(),
});

type AskIntent = z.infer<typeof askIntent>;

const askOutput = z.object({
  answer: field.outsideText(),
  durationMs: z.int(),
  mediaType: z.string(),
});

type AskOutput = z.infer<typeof askOutput>;

// Asks the listener, and again only after a failure that it didn't bill, because a second answer costs
// money.
export function buildAsk(
  options: AskOptions,
): Operation<RecordingsScope, AskInput, AskOutput, AskRefusal, undefined, AskIntent, AskOutput> {
  const files = options.files;
  const keys = options.keys;
  const listener = options.listener;
  const paid = options.paid;

  return {
    description:
      'Listens to a recording, such as a song or a voice memo, and answers your question about what it says or how it sounds. Use it when {{ owner.name }} asks about a recording, or when one holds what you need. Another model does the listening. It has no memory of your earlier questions, it can miss details, and the times it gives are worth checking. It takes a recording of up to 50 MiB and 20 minutes.',
    input: ASK_INPUT,
    output: askOutput,
    refusal: ASK_REFUSAL,
    describeRefusal: describeAskRefusal,
    isOffered: readHasKey,
    check: async (input, tx) => {
      const asked = await readAsked(tx, options, input);

      if (asked.kind !== 'askable') {
        return refuse(asked);
      }

      const room = await paid.readRoom(tx.wired, asked.dollars);

      return room.kind === 'room' ? undefined : refuse(room);
    },

    // A paid read stays a read, so no starter rule has to name it.
    impact: async (input, tx) => {
      const asked = await readAsked(tx, options, input);

      return {
        changesData: false,
        undoable: true,
        widensAccess: false,
        destinations: [],
        contacts: [listener.origin],
        uses: [],
        price: asked.kind === 'askable' ? asked.dollars : null,
      };
    },
    describe: (input) => ({
      sentence: `Ask ${listener.name} about a recording`,
      fields: [
        { label: 'Question', value: input.question },
        { label: 'Recording', file: { type: FILE_SUBJECT_TYPE, id: input.fileID } },
        { label: 'Part', value: `${input.from ?? 'the start'} to ${input.to ?? 'the end'}` },
      ],
      approveLabel: 'Ask',
    }),
    apply: async (tx, input) => {
      const asked = await readAsked(tx, options, input);

      if (asked.kind !== 'askable') {
        return refuse(asked);
      }

      const chargeKey = tx.action.id;

      const room = await paid.charge(tx.wired, { key: chargeKey, dollars: asked.dollars });

      if (room.kind !== 'room') {
        return refuse(room);
      }

      return tx.send({
        fileID: input.fileID,
        question: input.question,
        fromMs: asked.fromMs,
        toMs: asked.toMs,
        keyRef: asked.keyRef,
        model: asked.model,
        chargeKey,
      });
    },
    send: {
      intent: askIntent,
      retry: { kind: 'never' },
      tries: () => 3,
      waitMs: ASK_WAIT_MS,
      timeLimitMs: ASK_TIME_LIMIT_MS,
      attempt: async (intent, context) => {
        const settled = await toSettledResult(files.readBytes(context, intent.fileID));

        // Nothing was sent, so the charge goes back.
        if (settled.status === 'rejected') {
          context.log('recordings.read_failed', { ...toErrorFields(settled.reason) }, 'error');

          throw new SendRefusedError('nixie could not read the recording', {
            changed: 'nothing',
            canClear: true,
          });
        }

        const read = settled.value;

        if (read.kind !== 'read' || read.file.durationMs === null) {
          throw new SendRefusedError('the recording is no longer here', { changed: 'nothing' });
        }

        const durationMs = read.file.durationMs;
        const mediaType = read.file.mediaType;

        const answer = await listener.ask(
          {
            model: intent.model,
            bytes: read.bytes,
            mediaType,
            question: intent.question,
            fromMs: intent.fromMs,
            toMs: intent.toMs,
          },
          {
            fetch: context.network.fetch,
            secret: keys.seal(intent.keyRef),
            signal: context.signal,
          },
        );

        return { answer, durationMs, mediaType };
      },
      record: async (tx, intent, outcome) => {
        const mayBeBilled = outcome.kind === 'done' || outcome.mayHaveGone === true;

        await paid.settle(tx.wired, intent.chargeKey, mayBeBilled);

        return outcome.kind === 'done' && outcome.sent !== null ? done(outcome.sent) : undefined;
      },
    },
  };
}
