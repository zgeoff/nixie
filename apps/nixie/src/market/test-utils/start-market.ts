import { existsSync } from 'node:fs';
import { startHost } from '@heynixie/kernel';
import type { Answer, Clock, Question } from '@heynixie/kernel';
import { lockValue } from '@heynixie/secrets';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { buildMarketPlan } from './build-market-plan.ts';
import type { MarketOutside } from './build-market-plan.ts';

export interface MarketOptions {
  readonly path: string;
  readonly clock: Clock;
  readonly outside: MarketOutside;
}

const YOU = { id: 'owner', label: 'you' };

// The market on a store file, with its workers running, and what the user does there.
export async function startMarket(options: MarketOptions) {
  const isNew = !existsSync(options.path);

  const opened = await openSqliteStore(options.path, {
    onCommitHookError: (error) => {
      console.error(error);
    },
  });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const market = buildMarketPlan(opened.store, options.clock, options.outside);

  const started = await startHost(market.plan, {
    mode: isNew ? 'install' : 'start',
    stopTimeoutMs: 1000,
    ...(isNew
      ? {
          importedActors: [
            { role: 'owner', ...YOU },
            { role: 'assistant', id: 'assistant', label: 'the assistant' },
          ],
        }
      : {}),
  });

  invariant(started.kind === 'started', `the market did not start: ${JSON.stringify(started)}`);

  const host = started.host;
  const you = host.capabilityAllExcept(YOU, []);

  const readQuestions = async (): Promise<readonly Question[]> => {
    const read = await you.act('kernel.questions', { state: 'open' });

    invariant(read.kind === 'done', 'the questions read');

    return read.value;
  };

  const answer = async (
    question: Question,
    given: Pick<Answer, 'choice' | 'edits' | 'note' | 'laterUntilMs'>,
  ) => {
    invariant(question.description.kind === 'drawn', 'the card was drawn');

    const answered = await you.act('kernel.answer', {
      questionID: question.id,
      seenDescriptionVersion: question.description.version,
      ...given,
    });

    invariant(answered.kind === 'done', `the answer ended ${JSON.stringify(answered)}`);

    return answered.value;
  };

  return {
    host,
    you,
    store: opened.store,
    readQuestions,
    answer,
    openSandbox: () => market.press.runs.open(),
    readSandboxes: () => [...market.computers.held.keys()],

    // Rules the user wrote, so that only what always asks still does.
    allowEverything: async () => {
      const written = await you.act('rules.change', {
        kind: 'write',
        body: { name: 'the market', ruling: 'allow', effects: ['*.*'] },
      });

      invariant(written.kind === 'done', `the rule ended ${JSON.stringify(written)}`);
    },

    // The conversation, and a task it started, with a run of its own.
    openThreads: () =>
      host.writePorts(async (wired) => {
        await market.desk.work.open(wired, { id: 'home', name: 'Home', cause: [] });

        await market.desk.work.open(wired, {
          id: 'task',
          name: 'Beans',
          cause: [{ type: 'desk.session', id: 'beans' }],
          startedBy: 'home',
        });

        await market.desk.begin(wired, 'task', 'run-1');

        await market.texts.rules.set(wired, {
          match: { words: 'beans' },
          threadID: 'task',
          sinceMs: 0,
          untilMs: null,
          windowMs: 60_000,
        });
      }),
    tell: (threadID: string, words: string) =>
      host.writePorts((wired) =>
        market.desk.threads.deliver(wired, threadID, 'text', {
          key: words,
          value: { text: words, files: [] },
          copies: [],
          wake: true,
        }),
      ),
    finishRun: () =>
      host.writePorts((wired) => market.desk.work.finish(wired, 'task', { leave: 'ended' })),
    addLockedCard: async (value: string, key: CryptoKey) => {
      const locked = await lockValue(value, key);
      const head = await host.writePorts((wired) => market.till.addCard(wired, locked));

      return head.ref;
    },

    // The user taps their passkey, and the answer goes with it.
    approveWithTap: (question: Question, ref: string, key: CryptoKey) =>
      market.door.answerWithTap(
        { actionID: question.actionID, owner: { feature: 'till', type: 'card' }, ref, key },
        async () => {
          const answered = await answer(question, { choice: 'approve' });

          return answered.kind === 'answered';
        },
      ),
    readTranscript: (threadID: string) =>
      host.readPorts((wired) => market.desk.readRecord(wired, threadID)),
  };
}
