import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { startComputerJourney } from './test-utils/start-computer-journey.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-computer-'));

  // the store closes before its folder goes
  const opened: { stop: (() => Promise<void>) | null } = { stop: null };

  onTestFinished(async () => {
    await opened.stop?.();

    await rm(folder, { recursive: true, force: true });
  });

  const started = await startComputerJourney({
    store: await writeInstalledStore(folder),
    clock: systemClock,
    webDir: null,
    replies: [],
  });

  opened.stop = started.stop;

  return {
    ...started,
    readView: async () => {
      const shot = await started.assistant.act('computer.screenshot', {});

      invariant(shot.kind === 'done', () => `no picture came: ${JSON.stringify(shot)}`);

      return shot.value.viewID;
    },
  };
}

test('it starts a turn when nobody takes over the computer within the hour', async () => {
  const testHost = await startAssistantTestHost([{ text: 'I will try again tomorrow.' }]);

  const nixie = testHost.nixie;

  const assistant = nixie.host.capability(nixie.actors.assistant, ['computer.hand-over'], {
    cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
  });

  await assistant.act('computer.hand-over', { reason: 'The shop asks for a code' });

  testHost.advanceClock(3_600_000);

  await waitFor(() => {
    expect(testHost.scripted.requests).toHaveLength(1);
  });

  expect(JSON.stringify(testHost.scripted.requests[0]?.messages)).toContain(
    'Nobody took over the computer in the 60 min since you asked, so the ask is gone.',
  );
});

test.each([
  ['a click', 'computer.screen-click', { x: 640, y: 400 }],
  ['a right click', 'computer.screen-click', { x: 640, y: 400, button: 'right' }],
  ['typing', 'computer.screen-type', { text: 'spring' }],
  ['a key press', 'computer.screen-type', { keys: 'Enter' }],
])(
  'it offers for %s a rule that holds for every click and all typing on that site',
  async (_act, operation, input) => {
    const ctx = await setupTest();

    ctx.desktop.web.set('https://tide.example/', {});

    await ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

    const viewID = await ctx.readView();
    const asked = await ctx.assistant.actByName(operation, { viewID, ...input });

    expect(asked).toHaveProperty('reason.detail.always', {
      name: `always ${operation}`,
      ruling: 'allow',
      effects: ['computer.screen-act'],
      actors: [ctx.nixie.actors.assistant.id],
      uses: [{ type: 'computer.desktop', in: [expect.stringMatching(/^dsk_/u)] }],
      impact: {
        price: { atMost: 0 },
        destinations: [{ kind: 'host', in: ['tide.example'] }],
      },
    });
  },
);
