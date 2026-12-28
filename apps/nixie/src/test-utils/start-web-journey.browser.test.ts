import { expect, test } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { startStandInGrok } from '@heynixie/speech-xai/test-utils';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildMandateTurns } from './build-mandate-turns.ts';
import { buildSearchTurn } from './build-search-turn.ts';
import { startWebJourney } from './start-web-journey.ts';
import type { WebJourneyPlan } from './start-web-journey.ts';

async function setupTest(plan: WebJourneyPlan) {
  const journey = await startWebJourney(plan);

  return {
    ...journey,

    updateWindowSize: async (width: number, height: number) => {
      await journey.view.cdp('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
    },

    // Whether a press on each corner of an element would reach it, once a card is scrolled to its button.
    readClear: (): Promise<unknown> =>
      journey.view.evaluate(`(() => {
        const isClear = (selector) => {
          const element = document.querySelector(selector);
          element.scrollIntoView({ block: 'nearest' });
          const box = element.getBoundingClientRect();
          return [box.left + 4, box.right - 4].every((x) =>
            [box.top + 4, box.bottom - 4].every((y) =>
              element.contains(document.elementFromPoint(x, y))));
        };
        return {
          approve: isClear('aside[aria-label=Approval] button[name=approve]'),
          messageBox: isClear('textarea[aria-label=Message]'),
          send: isClear('form:has(textarea[aria-label=Message]) button[type=submit]'),
        };
      })()`),
  };
}

test('it asks you as the rule that you saved says, writes the note once you approve, and shows both in the activity', async () => {
  const ctx = await setupTest({
    conversation: [
      () => ({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_note',
            name: 'notebook_write',
            input: { title: 'Sweet peas', body: 'They grow by the fence.' },
          },
        ],
        stopReason: 'tool_use',
      }),
      () => ({ blocks: [{ type: 'text', text: 'It waits for you.' }], stopReason: 'end_turn' }),
      () => ({ blocks: [{ type: 'text', text: 'It is noted.' }], stopReason: 'end_turn' }),
    ],
  });

  await ctx.openPage('Rules');
  await ctx.openPageLink('New rule');
  await ctx.writeLabelled('Name', 'ask before notes');
  await ctx.updateLabelled('What nixie does', 'ask');
  await ctx.writeLabelled('Actions', 'notebook.write');
  await ctx.clickButton('Save');

  // the page of the rule that the save made
  await ctx.waitForSelector('section[aria-label="Edit the rule"]');
  await ctx.openPage('Threads');
  await ctx.openPageLink('Conversation');

  // the rule's form has text areas too, and stays on screen until the conversation replaces it
  await ctx.waitForSelector('textarea[aria-label=Message]');
  await ctx.send('Note that the sweet peas grow by the fence.');
  await ctx.waitForText('It waits for you.');
  await ctx.openPage('Approvals');
  await ctx.openCards();
  await ctx.waitForSelector('main button[name=approve]:enabled');
  await ctx.view.click('main button[name=approve]');
  await ctx.waitForText('Approved. nixie ran it.');
  await ctx.openPage('Activity');

  const activity = await ctx.waitForText(
    'asked you: the rule ask before notes asks before notebook.write · allowed: you approved it',
  );

  expect(activity).toInclude('Add this rule: Ask before notebook.write.');
});

// 1280 by 720 is a small laptop, and the other two are a phone on its side and a phone upright. The six
// rules make a card tall enough to reach the message box at each size.
test.each([
  [1280, 720],
  [800, 360],
  [375, 667],
])(
  'it leaves the message box and Send of a thread clear of the approval that pops up at %i by %i',
  async (width, height) => {
    const ctx = await setupTest({
      conversation: buildMandateTurns(
        [
          'notebook.write',
          'notebook.edit',
          'notebook.link',
          'notebook.retire',
          'memory.remember',
          'reminders.set',
        ],
        '2026-12-16T20:00:00Z',
      ),
    });

    await ctx.updateWindowSize(width, height);
    await ctx.openPage('Threads');
    await ctx.waitForSelector('textarea[aria-label="First message"]');
    await ctx.view.click('textarea[aria-label="First message"]');
    await ctx.view.type('May you write notes today?');
    await ctx.clickButton('Start thread');
    await ctx.waitForSelector('textarea[aria-label=Message]');
    await ctx.waitForSelector('aside[aria-label=Approval] button[name=approve]:enabled');

    const clear = await ctx.readClear();

    expect(clear).toStrictEqual({ messageBox: true, send: true, approve: true });
  },
);

test('it leaves the message box and Send of the conversation clear of the approval that pops up', async () => {
  const ctx = await setupTest({
    conversation: buildMandateTurns(
      [
        'notebook.write',
        'notebook.edit',
        'notebook.link',
        'notebook.retire',
        'memory.remember',
        'reminders.set',
      ],
      '2026-12-16T20:00:00Z',
    ),
  });

  await ctx.updateWindowSize(1280, 720);
  await ctx.send('May you write notes today?');
  await ctx.waitForSelector('aside[aria-label=Approval] button[name=approve]:enabled');

  const clear = await ctx.readClear();

  expect(clear).toStrictEqual({ messageBox: true, send: true, approve: true });
});

test('it sets the reminder that you ask for, and brings it to the conversation when it comes due', async () => {
  const ctx = await setupTest({
    conversation: [
      () => ({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_set',
            name: 'reminders_set',
            input: {
              name: 'Beans',
              note: 'Water the beans',
              when: { at: '2026-12-16T14:00:00.000Z' },
            },
          },
        ],
        stopReason: 'tool_use',
      }),
      () => ({ blocks: [{ type: 'text', text: 'I will remind you.' }], stopReason: 'end_turn' }),
      () => ({ blocks: [{ type: 'text', text: 'The beans are dry.' }], stopReason: 'end_turn' }),
    ],
  });

  await ctx.send('Remind me at two to water the beans.');
  await ctx.waitForText('I will remind you.');
  await ctx.openPage('Reminders');

  const waiting = await ctx.waitForText('Water the beans');

  ctx.clock.advance(2 * 3_600_000);

  const came = await ctx.waitForText('came at');

  await ctx.openPage('Threads');
  await ctx.openPageLink('Conversation');
  await ctx.waitForText('The beans are dry.');

  expect({
    waits: waiting.includes('next at'),
    waitsAfter: came.includes('next at'),
  }).toStrictEqual({ waits: true, waitsAfter: false });
});

test('it starts the task that you ask for, and shows you its report on the page of its past runs', async () => {
  const ctx = await setupTest({
    conversation: [
      buildSearchTurn(['tasks_create']),
      () => ({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_task',
            name: 'tasks_create',
            input: { name: 'Compare kettles', brief: 'Compare three kettles for the quietest.' },
          },
        ],
        stopReason: 'tool_use',
      }),
      () => ({ blocks: [{ type: 'text', text: 'It is on its way.' }], stopReason: 'end_turn' }),
      () => ({ blocks: [{ type: 'text', text: 'Get the copper one.' }], stopReason: 'end_turn' }),
    ],
    task: {
      name: 'Compare kettles',
      turns: [
        () => ({
          blocks: [{ type: 'text', text: 'The copper kettle is quietest.' }],
          stopReason: 'end_turn',
        }),
      ],
    },
  });

  await ctx.send('Find me the quietest kettle.');
  await ctx.waitForText('Get the copper one.');
  await ctx.openPage('Tasks');
  await ctx.openPageLink('Past runs');
  await ctx.waitForText('The copper kettle is quietest.');
  await ctx.openPageLink('Compare kettles');

  const task = await ctx.waitForText('Its last report');

  expect(task).toInclude('The copper kettle is quietest.');
});

test('it remembers what you tell it, and shows on the Memory page which words of yours it came from', async () => {
  const ctx = await setupTest({
    conversation: [
      (body) => {
        // the ID that the request gives your message, inside the JSON
        const messageID = /id=\\"(?<id>msg_[a-z0-9]{4})\\"/u.exec(body)?.groups?.['id'];

        invariant(messageID !== undefined, 'the request names no message');

        return {
          blocks: [
            {
              type: 'tool_use',
              id: 'toolu_memory',
              name: 'memory_remember',
              input: {
                text: 'Waters before nine',
                gist: 'morning watering',
                topic: 'Garden',
                subject: 'owner',
                sourceIDs: [messageID],
              },
            },
          ],
          stopReason: 'tool_use',
        };
      },
      () => ({ blocks: [{ type: 'text', text: 'I will keep that.' }], stopReason: 'end_turn' }),
    ],
  });

  await ctx.send('The sun is too strong after nine.');
  await ctx.waitForText('I will keep that.');
  await ctx.openPage('Memory');
  await ctx.openPageLink('morning watering');
  await ctx.waitForSelector('ul[aria-label=Sources]');

  const item = await ctx.waitForText('The sun is too strong after nine.');

  expect(item).toInclude('Waters before nine');
});

test('it shows the picture that you sent from another device, and opens it in full size', async () => {
  const ctx = await setupTest({
    conversation: [
      () => ({ blocks: [{ type: 'text', text: 'A fine marrow.' }], stopReason: 'end_turn' }),
    ],
  });

  const laptop = await ctx.openDevice();
  const encoded = await encodeTestPicture({ width: 640, height: 480 }, 'png');

  const picture = new Uint8Array(encoded);

  const uploaded = await laptop.uploadFile(
    new File([picture], 'marrow.png', { type: 'image/png' }),
  );

  invariant(uploaded.kind === 'uploaded', `the upload ended ${uploaded.kind}`);

  await laptop.act('conversation.post', { text: 'Look at this.', files: [uploaded.fileID] });
  await ctx.waitForText('A fine marrow.');
  await ctx.waitForSelector('main button[aria-label="Open marrow.png full size"]');
  await ctx.view.click('main button[aria-label="Open marrow.png full size"]');

  const width = await waitFor(
    async () => {
      const read: unknown = await ctx.view.evaluate(
        'document.querySelector(\'dialog[aria-label="marrow.png"][open] img\')?.naturalWidth',
      );

      expect(read).toBeGreaterThan(0);

      return read;
    },
    { label: 'the picture in full size' },
  );

  expect(width).toBe(640);
});

test('it takes your call once you save the key, writes the note that you ask for, and keeps the words', async () => {
  const speech = startStandInGrok({ key: 'plum-plum-plum-plum' });

  registerTestCleanup(() => speech.stop());

  speech.script(
    { use: [{ name: 'notebook_write', input: { title: 'Beds', body: 'Two beds.' } }] },
    { say: 'The beds are noted.' },
  );

  const ctx = await setupTest({
    conversation: [],
    standIns: { 'https://api.grok.com': speech.url },
  });

  await ctx.addMicrophone();
  await ctx.openPage('Calls');
  await ctx.waitForSelector('input[aria-label=Key]');
  await ctx.writeField('input[aria-label=Key]', 'plum-plum-plum-plum');
  await ctx.clickButton('Save the key');
  await ctx.clickButton('Start a call');
  await ctx.waitForText('Connected');

  speech.hear('Note the two beds.');

  await ctx.clickButton('Show the words');
  await ctx.waitForText('The beds are noted.');
  await ctx.clickButton('Hang up');
  await ctx.waitForText('You hung up.');

  const words = await ctx.waitForText('Note the two beds.');

  await ctx.openPage('Notebook');
  await ctx.waitForText('Beds');

  expect(words).toInclude('The beds are noted.');
});
