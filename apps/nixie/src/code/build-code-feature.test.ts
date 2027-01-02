import { expect, test } from 'bun:test';
import { createFakeCodeRuntime } from '@heynixie/code/test-utils';
import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { createKernelPorts } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import { secrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import { threads } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildCodeFeature } from './build-code-feature.ts';

interface SetupOptions {
  readonly runner: 'none' | 'fake';
}

async function setupTest(options: SetupOptions) {
  const kernelPorts = createKernelPorts();
  const fake = createFakeCodeRuntime(() => ({ stdout: 'the host said sandbox-token-thyme' }));
  const runners = { none: undefined, fake: { runtime: fake.runtime, image: 'code-test' } };

  const secretsService = secrets.create({
    browsers: buildTestBrowsers(),
    alsoKnown: new Set(['sandbox-token-thyme']),
  });

  const coding = buildCodeFeature({
    runner: runners[options.runner],
    readShownInboxID: () => Promise.resolve('conversation'),
    clock: createFakeClock(),
    onFailure: () => {},
  });

  const filing = files.create({
    storage: createOutsideStorage().storage,
    threadType: 'threads.thread',
    scrubBytes: (bytes) => bytes,
    uploads: [],
  });

  const testHost = await startTestHost({
    ports: kernelPorts,
    services: [
      timers.create({ readZone: () => Promise.resolve('UTC') }),
      threads.create({
        capability: kernelPorts.capability,
        worker: 'assistant',
        isUserMessage: (id) => id === 'user',
        operationsFor: () => [],
        isKindNamed: () => true,
        wakeLimit: { times: 1 },
        giveFiles: filing.give,
      }),
      filing,
      secretsService,
      sandboxes.create({ runtime: fake.runtime, onFailure: () => {} }),
    ],
    scrubText: secretsService.scrubText,
    scrubPayload: secretsService.scrubPayload,
    features: [coding.feature],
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
  const events = await ctx.testHost.readOpenedLog();

  const written = events.flatMap((event) => event.texts).join(' ');

  expect({
    result,
    keepsOutput: written.includes('the host said [secret removed]'),
    keepsToken: written.includes('sandbox-token-thyme'),
  }).toMatchObject({
    result: { kind: 'done', value: { stdout: { text: 'the host said [secret removed]' } } },
    keepsOutput: true,
    keepsToken: false,
  });
});
