import { seedDamagedPayload, seedStaleProjections } from '@heynixie/events/test-utils';
import { pick } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { TestHost, TestHostOptions } from '../../test-utils/start-test-host.ts';
import { testKernelContexts } from '../../test-utils/test-kernel-contexts.ts';
import { waitForQuiet } from '../../test-utils/wait-for-quiet.ts';
import type { ActionID, Feature, OperationsOf } from '../../types.ts';
import { buildTestWire } from './build-test-wire.ts';
import type { Line } from './build-test-wire.ts';

type WireHost = TestHost<OperationsOf<readonly [ReturnType<typeof buildTestWire>]>>;

type WireHostOptions = Pick<TestHostOptions<readonly Feature[]>, 'policy' | 'whenUnknown'>;

// What a test sends a wire with: the work it is part of, and how long to wait for its answer.
interface WireOptions {
  readonly office?: string;
  readonly job?: string;
  readonly once?: string;
  readonly waitMs?: number;
}

// The telegraph on a real kernel whose workers run on the manual clock. Each call goes to the host
// that runs now, so a test goes on after a restart, a crash or a restore.
export async function startWireHost(line: Line, options: WireHostOptions = {}) {
  const running: { host: WireHost } = {
    host: await startTestHost({
      features: [buildTestWire(line)],
      workers: 'running',
      ...options,
    }),
  };

  const you = () => running.host.capability();

  const readQuestions = async () => {
    const listed = await you().act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

    return listed.value;
  };

  return {
    // Moves the clock, then lets every worker finish what fell due.
    pass: async (waitMs: number) => {
      running.host.clock.advance(waitMs);

      await waitForQuiet();
    },

    // Moves the clock alone, as time that passes inside a step of a worker.
    advance: (waitMs: number) => {
      running.host.clock.advance(waitMs);
    },
    send: async (text: string, wire: WireOptions = {}) => {
      const sender = running.host.capability(['wire.send'], {
        cause: wire.job === undefined ? [] : [{ type: 'wire.job', id: wire.job }],
      });

      const sending = sender.act(
        'wire.send',
        { text, office: wire.office ?? 'north' },
        {
          waitForOutcomeMs: wire.waitMs ?? 0,
          ...(wire.once === undefined ? {} : { once: wire.once }),
        },
      );

      const result = await sending;

      invariant(result.kind !== 'failed', JSON.stringify(result));

      await waitForQuiet();

      return result;
    },
    readQuestions,

    // Answers the one open question, as the user does on its card, with what they fill in.
    answer: async (choice: string, given: Readonly<Record<string, string>> = {}) => {
      const [question] = await readQuestions();

      invariant(question !== undefined, 'a question is open');

      const answered = await you().act('kernel.answer', {
        questionID: question.id,
        choice,
        seenDescriptionVersion:
          question.description.kind === 'drawn' ? question.description.version : null,
        edits: Object.entries(given).map(([name, value]) => ({ path: [name], value })),
      });

      await waitForQuiet();

      return answered;
    },

    // Each send as activity shows it, the oldest first, which has the lowest of the repeatable IDs.
    readSends: async () => {
      const page = await you().act('kernel.activity', {});

      invariant(page.kind === 'done', `the activity read ended ${page.kind}`);

      return page.value.records
        .flatMap((record) => record.sends)
        .toSorted((left, right) => left.sendID.localeCompare(right.sendID))
        .map((send) => pick(send, ['outcome', 'mayHaveGone', 'tooLate']));
    },
    sendFromDesk: async () => {
      const actor = running.host.capability(undefined, {
        cause: [{ type: 'desk.note', id: 'west' }],
      });

      const sent = await actor.act(
        'wire.send',
        { text: 'west 3', office: 'north' },
        { waitForOutcomeMs: 0 },
      );

      await waitForQuiet();

      return sent;
    },
    removeWire: async (actionID: ActionID) => {
      const result = await you().actByName('desk.remove', { actionID });
      const payloads = await running.host.readActionPayloads(actionID);
      const notes = await running.host.readKindPayloads('desk.noted');

      return { result, started: payloads.started.kind, notes: notes.length };
    },
    forget: async (actionID: ActionID) => {
      const result = await you().act('kernel.forget', {
        subject: { type: 'kernel.action', id: actionID },
      });

      await waitForQuiet();

      return result;
    },
    stopJob: async (job: string) => {
      await running.host.write(buildTestWire(line), (tx) =>
        tx.stopCause({ type: 'wire.job', id: job }),
      );

      await waitForQuiet();
    },
    pause: async () => {
      await you().act('kernel.pause', {});
      await waitForQuiet();
    },

    // Pauses one job alone, which a resume of all of nixie leaves paused.
    pauseJob: async (job: string) => {
      const subject = { type: 'wire.job', id: job } as const;

      // A pause takes only a job that nixie knows.
      await running.host.write(buildTestWire(line), async (tx) => {
        await tx.append({ kind: 'wire.noted', subject });
      });

      const paused = await you().act('kernel.pause', { only: subject });

      invariant(paused.kind === 'done', `the pause ended ${paused.kind}`);

      await waitForQuiet();
    },
    resumeJob: async (job: string) => {
      await you().act('kernel.resume', { only: { type: 'wire.job', id: job } });
      await waitForQuiet();
    },
    resume: async () => {
      await you().act('kernel.resume', {});
      await waitForQuiet();
    },
    restart: async (features: readonly Feature[] = [buildTestWire(line)]) => {
      running.host = await running.host.restart(features);

      await waitForQuiet();
    },

    // Starts with the telegraph here, and with no way to send a wire.
    restartWithoutWire: async () => {
      const kit = defineFeature<object>()({
        name: 'wire',
        subjects: { job: { shortIDPrefix: 'job', forget: 'plain' } },
        migrations: [],
      });

      running.host = await running.host.restart([kit.feature({ operations: {} })]);

      await waitForQuiet();
    },
    crash: async () => {
      running.host = await running.host.crash([buildTestWire(line)]);

      await waitForQuiet();
    },

    damageIntent: async () => {
      const log = await running.host.readOpenedLog();

      const queued = log.find((event) => event.envelope.kind === 'kernel.send-queued');

      invariant(queued);

      await seedDamagedPayload(running.host.store, queued.envelope.eventID);
    },

    // The later keys remove the action from the legacy copy, without its later shutdown events.
    eraseCopiedAction: async (id: ActionID) => {
      const context = testKernelContexts.get(running.host);

      invariant(context);

      await context.write((ktx) =>
        context.log.erase(
          ktx.tx,
          { subject: { type: 'kernel.action', id } },
          { actorID: context.yourActorID, atMs: ktx.nowMs },
        ),
      );
    },
    readCopiedAction: (id: ActionID) => {
      const context = testKernelContexts.get(running.host);

      invariant(context);

      return context.read(async (ktx) => {
        const row = await ktx.db
          .selectFrom('kernel_actions')
          .select(['state', 'settled_event_id'])
          .where('action_id', '=', id)
          .executeTakeFirstOrThrow();

        const result =
          row.settled_event_id === null
            ? null
            : await context.log.readPayload(ktx.tx, row.settled_event_id);

        const erased = await context.log.readIsErased(ktx.tx, { type: 'kernel.action', id });

        return { state: row.state, result: result?.kind, erased };
      });
    },
    markRestored: () => running.host.writeRestored({ copyID: 'copy-1', takenAtMs: 0 }),

    // Marks the store as a copy that was put back, as a start does before any work, and starts on it.
    restore: async () => {
      await running.host.writeRestored({ copyID: 'copy-1', takenAtMs: 0 });

      running.host = await running.host.crash([buildTestWire(line)]);

      await waitForQuiet();
    },

    // Starts with every projection to build again from its events, as after a new version of one.
    restartRebuilt: async () => {
      await seedStaleProjections(running.host.store);

      running.host = await running.host.restart([buildTestWire(line)]);

      await waitForQuiet();
    },

    // Takes the store's one turn and keeps it until released, so the work queued behind waits.
    holdStore: async () => {
      const entered = Promise.withResolvers<undefined>();
      const gate = Promise.withResolvers<undefined>();

      const held = running.host.store.withReadTransaction(async () => {
        entered.resolve(undefined);

        await gate.promise;
      });

      await entered.promise;

      return () => {
        gate.resolve(undefined);

        return held;
      };
    },
    readStatus: async () => {
      const status = await you().act('kernel.status', {});

      invariant(status.kind === 'done', `the status read ended ${status.kind}`);

      return status.value;
    },

    countNotes: async () => {
      const notes = await running.host.readKindPayloads('wire.noted');

      return notes.length;
    },

    // The words that the outcomes still hold, for a test of what a forget leaves.
    readOutcomeTexts: async () => {
      const payloads = await running.host.readKindPayloads('kernel.send-outcome');

      return payloads.flatMap((read) => (read.kind === 'present' ? [read.payload] : []));
    },
  };
}
