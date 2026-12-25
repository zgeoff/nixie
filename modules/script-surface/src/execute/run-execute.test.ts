import { expect, test } from 'bun:test';
import type { SurfaceStep, ToolOutcome, ToolUse } from '@heynixie/agent';
import { createSurfaceHost } from '@heynixie/agent/test-utils';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { UsedFunctions } from '@heynixie/script-replay';
import { createScriptWatch } from '../watch/create-script-watch.ts';
import { runExecute } from './run-execute.ts';

async function setupTest() {
  const testHost = await startTestHost({ features: [] });

  const watch = createScriptWatch();
  const host = createSurfaceHost({ host: testHost.host, nowMs: 5 });
  const claims: boolean[] = [];

  // Another script of the same thread, which the user approved a moment ago, ends now.
  const claimOther = () => {
    claims.push(watch.claim({ scriptID: 'other', starterID: 'home', startedAtMs: 6 }));
  };

  const ran: ToolOutcome = {
    kind: 'done',
    text: 'It ran.',
    isError: false,
    sources: [],
    isPrivate: false,
  };

  const step: SurfaceStep = {
    thread: { id: 'home', run: null, openedAtMs: 0 },
    stopped: new AbortController().signal,
    listOperations: () => Promise.resolve([]),
    readOffered: () => Promise.resolve([]),
    findListing: () => null,
    readInstructions: () => Promise.resolve(null),
    runToolUse: async (_use, options) => {
      const refused = await options?.check?.();

      claimOther();

      return refused ?? ran;
    },
  };

  const use: ToolUse = {
    threadID: 'home',
    toolUseID: 'use-1',
    name: 'execute',
    input: { code: 'return 1' },
    seen: [],
    seenItems: [],
    loaded: null,
    signal: new AbortController().signal,
  };

  return {
    claims,
    run: (used: UsedFunctions) =>
      runExecute(
        {
          host: {
            ...host,
            ownerName: 'Robin',
            buildSpecs: () => [],
            renderForm: () => '',
          },
          watch,
          pickOffered: () => ({ functions: new Map(), clashes: [] }),
          abilities: {},
          example: null,
          readOutcome: () => Promise.reject(new Error('no script ran')),
          clock: { sleep: () => Promise.resolve() },
          readFunctions: () => {
            claimOther();

            return Promise.resolve(used);
          },
        },
        step,
        use,
      ),
  };
}

test('it leaves the end of another script to a message while it checks a script', async () => {
  const ctx = await setupTest();

  await ctx.run({ kind: 'refused', message: 'has no end' });

  expect(ctx.claims).toStrictEqual([false, false]);
});

test('it tells of a script that ends before its ID is known', async () => {
  const ctx = await setupTest();

  await ctx.run({ kind: 'found', functions: [] });

  expect(ctx.claims).toStrictEqual([false, true]);
});
