// The heavy test runs this as nixie's process. act lists a server's tools and asks for one, whose
// request the test holds open and kills it on. resume starts on the same file, and prints what became
// of the call once it settled or asks the user.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import { defineFeature } from '@heynixie/kernel';
import type { Clock } from '@heynixie/kernel';
import { startInstalledHost } from '@heynixie/kernel/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { runner, threads } from '@heynixie/threads';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { systemIDs } from '../../start/system-ids.ts';
import { createMcpFeature } from './create-mcp-feature.ts';

const [mode = '', dataPath = '', serverURL = '', tool = ''] = process.argv.slice(2);
const settleCheckMs = 20;
const settleChecks = 150;

// Time runs fast, so the wait before a second try fits the test's limit. Both processes count from the
// first one's start, so a kill never sets the clock back.
const speed = 40;
const clockPath = `${dataPath}.clock`;

if (!existsSync(clockPath)) {
  writeFileSync(clockPath, String(systemClock.now()));
}

const startMs = Number(readFileSync(clockPath, 'utf8'));

const clock: Clock = {
  now: () => Math.round(startMs + (systemClock.now() - startMs) * speed),
  sleep: (durationMs, signal) => systemClock.sleep(durationMs / speed, signal),
};

const mcp = createMcpFeature({
  usableBy: ['you'],
  homeThreadID: 'home',
  client: {
    callTool: async (request) => {
      const reply = await fetch(new URL(`/${request.tool}`, serverURL), { method: 'POST' });

      return { kind: 'complete', text: await reply.text() };
    },
    pollEvents: () =>
      Promise.resolve({ events: [], cursor: null, truncated: false, hasMore: false }),
  },
});

// Threads needs a kind of thread to run, and this one runs no step.
const kit = defineFeature<object>()({
  name: 'desk',
  subjects: {},
  migrations: [],
  uses: { home: runner<never>({ slots: 0, step: () => Promise.resolve() }) },
});

const opened = await openSqliteStore(dataPath, { onCommitHookError: console.error });

invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

const started = await startInstalledHost(opened.store, {
  keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 7)),
  clock,
  ids: systemIDs,
  roles: { you: 'you', assistant: 'the assistant' },
  mode: mode === 'act' ? 'install' : 'start',
  features: [mcp, kit.feature({ operations: {} })],
  services: [
    threads({
      actorID: 'assistant',
      userID: 'you',
      operationsFor: () => ['mcp.list'],
      exchange: { limit: 4, tells: 'home' },
    }),
  ],
});

invariant(started.kind === 'started', `nixie did not start: ${JSON.stringify(started)}`);

const actor = started.host.actors.get('you');

invariant(actor !== undefined, 'the installation has a you');

const you = started.host.capability(actor, [
  'mcp.list',
  'kernel.activity',
  'kernel.questions',
  'what mcp brings',
]);

if (mode === 'act') {
  await you.act('mcp.list', {
    server: 'garden',
    tools: [
      { name: 'dig', description: 'Digs.', inputSchema: { type: 'object' } },
      {
        name: 'soil',
        description: 'Reads.',
        inputSchema: { type: 'object' },
        annotations: { readOnlyHint: true },
      },
    ],
  });

  await you.actUnchecked(`garden.${tool}`, {});
}

for (let check = 0; check < settleChecks; check += 1) {
  const asked = await you.act('kernel.questions', { state: 'open' });
  const activity = await you.act('kernel.activity', {});

  invariant(asked.kind === 'done' && activity.kind === 'done', 'nixie reads what it did');

  const [question] = asked.value;
  const record = activity.value.records.find((entry) => entry.operation === `garden.${tool}`);

  if (question !== undefined || record?.result === 'done') {
    console.log(
      JSON.stringify({
        result: record?.result ?? null,
        question:
          question === undefined
            ? null
            : [
                question.operation,
                question.description.kind === 'drawn' ? question.description.value.sentence : null,
                question.choices.map((spec) => spec.choice),
              ],
        tools: you
          .list()
          .flatMap((entry) => (entry.operation.startsWith('garden.') ? [entry.operation] : [])),
      }),
    );

    break;
  }

  await Bun.sleep(settleCheckMs);
}

await started.host.stop();
