import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isRecord } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { buildJourneyClock } from '../test-utils/build-journey-clock.ts';
import { readModelRequestTexts } from '../test-utils/read-model-request-texts.ts';
import { startServedJourney } from '../test-utils/start-served-journey.ts';
import type { ServedJourney } from '../test-utils/start-served-journey.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { writeJourneyModel } from '../test-utils/write-journey-model.ts';
import type { JourneyTurn } from '../test-utils/write-journey-model.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-start-settings-'));

  const running: ServedJourney[] = [];

  onTestFinished(async () => {
    await Promise.all(running.map((served) => served.stop()));

    await rm(folder, { recursive: true, force: true });
  });

  // 12:00 UTC is 23:00 in Sydney, so a wake in the owner's zone reads 23:xx.
  const clock = buildJourneyClock(Date.UTC(2026, 11, 16, 12));

  const store = await writeInstalledStore(folder, Date.UTC(2026, 11, 16, 12));

  return {
    clock,

    // The newest turn's texts, the system prompt and the tool names of one model request.
    readRequest: (body: string | undefined) => {
      const parsed: unknown = JSON.parse(body ?? '{"messages":[]}');
      const request = isRecord(parsed) ? parsed : {};
      const tools = Array.isArray(request['tools']) ? request['tools'] : [];

      return {
        texts: readModelRequestTexts(body ?? '{"messages":[]}'),
        system: JSON.stringify(request['system'] ?? ''),
        toolNames: tools.flatMap((tool: unknown) =>
          isRecord(tool) && typeof tool['name'] === 'string' ? [tool['name']] : [],
        ),
      };
    },

    // Runs nixie start, as an operator does, with the scripted model and the settings given.
    start: async (turns: readonly JourneyTurn[], settings: Readonly<Record<string, string>>) => {
      const model = await writeJourneyModel(folder, turns);

      const served = await startServedJourney(store, 0, {
        clock,
        model: { ...model, env: { ...model.env, ...settings } },
      });

      running.push(served);

      const device = await served.enrol('Laptop');

      return { model, you: served.client(device.token) };
    },
  };
}

test("it shows the model the owner name and wakes the idle conversation with the owner's time, once NIXIE_WAKE_AFTER has passed", async () => {
  const ctx = await setupTest();

  const started = await ctx.start(
    [
      () => ({ blocks: [{ type: 'text', text: 'Hello.' }], stopReason: 'end_turn' }),
      () => ({ blocks: [{ type: 'text', text: 'Nothing is due.' }], stopReason: 'end_turn' }),
    ],
    {
      NIXIE_OWNER_NAME: 'Robin Ashgrove',
      NIXIE_OWNER_ZONE: 'Australia/Sydney',
      NIXIE_WAKE_AFTER: '15m',
    },
  );

  await started.you.act('conversation.post', { text: 'Hi.' });

  await waitFor(async () => {
    const read = await started.you.act('conversation.read', {});

    const messages = read.kind === 'done' ? read.value : [];

    expect(messages).toHaveLength(2);
  });

  ctx.clock.advance(921_000);

  await waitFor(() => {
    expect(started.model.requests).toHaveLength(2);
  });

  const first = ctx.readRequest(started.model.requests[0]);
  const woken = ctx.readRequest(started.model.requests[1]);

  expect({
    heard: first.texts,
    namesOwner: first.system.includes('Robin Ashgrove'),
    woke: woken.texts,
    isWakeExplained: woken.system.includes(
      'The clock occasionally wakes you when nothing else has.',
    ),
    canEndSilently: woken.toolNames.includes('turn_end_silently'),
  }).toStrictEqual({
    heard: [
      expect.stringMatching(
        /^<owner-message id="\w+" from="Robin Ashgrove" sent="[^"]+" session="Laptop">\nHi\.\n<\/owner-message>$/u,
      ),
    ],
    namesOwner: true,
    woke: [expect.stringMatching(/^It's 23:1\d\.$/u)],
    isWakeExplained: true,
    canEndSilently: true,
  });
});

test('it calls the owner by the default name, and offers no silent end or wake, without NIXIE_OWNER_NAME and NIXIE_WAKE_AFTER', async () => {
  const ctx = await setupTest();

  const started = await ctx.start(
    [() => ({ blocks: [{ type: 'text', text: 'Hello.' }], stopReason: 'end_turn' })],
    {},
  );

  await started.you.act('conversation.post', { text: 'Hi.' });

  await waitFor(() => {
    expect(started.model.requests).toHaveLength(1);
  });

  const first = ctx.readRequest(started.model.requests[0]);

  expect({
    heard: first.texts,
    isWakeExplained: first.system.includes('The clock occasionally wakes you'),
    canEndSilently: first.toolNames.includes('turn_end_silently'),
  }).toStrictEqual({
    heard: [
      expect.stringMatching(
        /^<owner-message id="\w+" from="your human" sent="[^"]+" session="Laptop">/u,
      ),
    ],
    isWakeExplained: false,
    canEndSilently: false,
  });
});
