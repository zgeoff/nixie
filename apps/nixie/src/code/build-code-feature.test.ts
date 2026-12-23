import { expect, test } from 'bun:test';
import { createFakeCodeRuntime } from '@heynixie/code/test-utils';
import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import { secrets } from '@heynixie/secrets';
import { threads } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildCodeFeature } from './build-code-feature.ts';

interface SetupOptions {
  readonly runner: 'none' | 'fake';
}

async function setupTest(options: SetupOptions) {
  const fake = createFakeCodeRuntime(() => ({ stdout: 'the host said sandbox-token-thyme' }));
  const runners = { none: undefined, fake: { runtime: fake.runtime, image: 'code-test' } };

  const vault = secrets.create({
    send: () => Promise.reject(new Error('the test sends nothing')),
    alsoKnown: new Set(['sandbox-token-thyme']),
  });

  const feature = buildCodeFeature({
    runner: runners[options.runner],
    threadID: 'conversation',
    clock: createFakeClock(),
    onFailure: () => {},
  });

  const filing = files.create({
    storage: createOutsideStorage().storage,
    userID: 'user',
    threadType: 'threads.thread',
    scrubBytes: (bytes) => bytes,
    uploads: [],
  });

  const testHost = await startTestHost({
    services: [
      timers.create({ readZone: () => Promise.resolve('UTC') }),
      threads.create({
        actorID: 'assistant',
        userID: 'user',
        operationsFor: () => [],
        isKindNamed: () => true,
        wakeLimit: { times: 1, tells: 'conversation' },
        giveFiles: filing.give,
      }),
      filing,
      vault,
      sandboxes.create({ runtime: fake.runtime, onFailure: () => {} }),
    ],
    scrubText: vault.scrubText,
    scrubPayload: vault.scrubPayload,
    features: [feature],
    actors: [{ id: 'assistant', label: 'Assistant' }],
  });

  return {
    testHost,
    run: testHost.host.capability({ id: 'assistant', label: 'Assistant' }, ['code.run']),
  };
}

test('it refuses every run, and says nixie has no code image, when none is set', async () => {
  const ctx = await setupTest({ runner: 'none' });
  const result = await ctx.run.act('code.run', { language: 'bash', program: 'true' });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      kind: 'refused',
      message:
        'nixie has no code image here, so it runs no code. Another call gets the same answer.',
    },
  });
});

test('it keeps the sandbox host token out of the result and the events of a run whose output repeats it', async () => {
  const ctx = await setupTest({ runner: 'fake' });
  const result = await ctx.run.act('code.run', { language: 'bash', program: 'status' });
  const events = await ctx.testHost.readKindPayloads('code.ran');

  expect({ result, events }).toMatchObject({
    result: { kind: 'done', value: { stdout: 'the host said [secret removed]' } },
    events: [
      { kind: 'present', payload: { stdout: 'the host said [secret removed]', stderr: '' } },
    ],
  });
});
