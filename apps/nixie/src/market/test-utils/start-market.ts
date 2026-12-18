import { existsSync } from 'node:fs';
import { startHost } from '@heynixie/kernel';
import type { Answer, Clock, Question } from '@heynixie/kernel';
import { lockValue } from '@heynixie/secrets';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { createMarketPlan } from './create-market-plan.ts';
import type { MarketOutside } from './create-market-plan.ts';

export interface MarketOptions {
  readonly path: string;
  readonly clock: Clock;
  readonly outside: MarketOutside;
}

// The market on a store file, with its workers running, and what the user does there.
export async function startMarket(options: MarketOptions) {
  const isNew = !existsSync(options.path);

  const opened = await openSqliteStore(options.path, {
    onCommitHookError: (error) => {
      console.error(error);
    },
  });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const market = await createMarketPlan(
    { store: opened.store, clock: options.clock, mode: isNew ? 'install' : 'start' },
    options.outside,
  );

  // Always a start: the installation is there by now.
  const started = await startHost(market.plan, {
    stopTimeoutMs: 1000,
    beforeUpgrade: market.beforeUpgrade,
  });

  invariant(started.kind === 'started', `the market did not start: ${JSON.stringify(started)}`);

  const host = started.host;
  const phone = [{ type: 'shed.sitting', id: 'phone' }];
  const you = host.capability(market.you, market.reach, { cause: phone });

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

    // The user sends a picture with their words, as the web surface does.
    tellWithPicture: async (threadID: string, words: string, bytes: Uint8Array) => {
      const upload = await you.act('files.upload', {
        name: 'leaf.png',
        mediaType: 'image/png',
        bytes: bytes.byteLength,
      });

      invariant(upload.kind === 'done', `the upload ended ${JSON.stringify(upload)}`);

      const file = upload.value.file;

      await market.files.web.writeUpload(file, bytes);

      const delivered = await host.writePorts((wired) =>
        market.desk.threads.deliver(wired, threadID, 'text', {
          key: words,
          value: { text: words, files: [file] },
          copies: [],
          wake: true,
          from: { action: { id: `post-${words}`, actor: market.you, cause: phone } },
        }),
      );

      invariant(delivered.kind === 'accepted', `the message was ${delivered.kind}`);

      return file;
    },
    readPicture: market.files.ofThread.readBytes,
    finishRun: () =>
      host.writePorts((wired) => market.desk.work.finish(wired, 'task', { leave: 'ended' })),
    addLockedCard: async (value: string, key: CryptoKey) => {
      const locked = await lockValue(value, key);
      const added = await you.act('purse.add', { value: locked, label: 'the card' });

      invariant(added.kind === 'done', `the card ended ${JSON.stringify(added)}`);

      return added.value.card;
    },

    // The user taps their passkey, and the answer goes with it.
    approveWithTap: (question: Question, ref: string, key: CryptoKey) =>
      market.vault.answerWithTap({ actionID: question.actionID, ref, key }, async () => {
        const answered = await answer(question, { choice: 'approve' });

        return answered.kind === 'answered';
      }),
    readTranscript: (threadID: string) =>
      host.readPorts((wired) => market.desk.readRecord(wired, threadID)),
  };
}
