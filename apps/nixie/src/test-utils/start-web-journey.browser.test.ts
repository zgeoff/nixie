import { expect, test } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { startStandInGrok } from '@heynixie/speech-xai/test-utils';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildSearchTurn } from './build-search-turn.ts';
import { startWebJourney } from './start-web-journey.ts';
import type { WebJourneyPlan } from './start-web-journey.ts';

function setupTest(plan: WebJourneyPlan) {
  return startWebJourney(plan);
}

test('it opens a page from the menu only once the menu has given focus back to its button', async () => {
  const ctx = await setupTest({ conversation: [] });

  // The page calls this binding at its first look at whether the menu is closed while the close event
  // waits. A view runs one evaluate at a time, so the test reaches the page through raw CDP while the
  // menu opens, and never competes with the steps that open it.
  await ctx.view.cdp('Runtime.enable');
  await ctx.view.cdp('Runtime.addBinding', { name: 'tellMenuAskedByTest' });

  const asked = new Promise<string>((resolve) => {
    ctx.view.addEventListener<{ name: string }>('Runtime.bindingCalled', (event) => {
      if (event.data.name === 'tellMenuAskedByTest') {
        resolve('waits');
      }
    });
  });

  // Holds back the close event of the menu, which gives focus back to its button, until the test lets
  // it go. A look for the closed menu is one that finds nothing on the page while the event waits, but
  // matches a detached copy of the menu's button as it is once closed, however the selector is written.
  await ctx.view.evaluate(`(() => {
    const query = document.querySelector.bind(document);
    const closedMenu = query('button[aria-label="Menu"]').cloneNode();
    closedMenu.setAttribute('aria-expanded', 'false');
    globalThis.heldCloseByTest = null;
    document.querySelector = (selector) => {
      const found = query(selector);
      if (globalThis.heldCloseByTest !== null && found === null && closedMenu.matches(selector)) {
        globalThis.tellMenuAskedByTest('');
      }
      return found;
    };
    globalThis.addEventListener('close', (event) => {
      if (!event.isTrusted) return;
      event.stopImmediatePropagation();
      globalThis.heldCloseByTest = event.target;
    }, { capture: true });
  })()`);

  const opened = ctx.openPage('Tasks');

  // openPage returns while the event waits, or keeps asking whether the menu is closed.
  const before = await Promise.race([opened.then(() => 'returned'), asked]);

  // The binding fires inside an evaluate that may still be running.
  await ctx.view.cdp('Runtime.evaluate', {
    expression: `globalThis.heldCloseByTest?.dispatchEvent(new Event('close'))`,
  });

  await opened;

  const menu: unknown = await ctx.view.evaluate(`(() => {
    const button = document.querySelector('button[aria-label="Menu"]');
    return { expanded: button.getAttribute('aria-expanded'), focused: document.activeElement === button };
  })()`);

  expect({ before, menu }).toStrictEqual({
    before: 'waits',
    menu: { expanded: 'false', focused: true },
  });
});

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
              threadID: 'conversation',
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

test('it opens an ordinary thread from Threads and forgets its opening by message ID', async () => {
  const ctx = await setupTest({
    conversation: [
      () => ({
        blocks: [{ type: 'text', text: 'Use the large pot.' }],
        stopReason: 'end_turn',
      }),
    ],
  });

  await ctx.openPage('Threads');
  await ctx.openPageLink('New thread');
  await ctx.waitForText('New thread');
  await ctx.send('Repot the basil');
  await ctx.waitForText('Use the large pot.');
  await ctx.openPageLink('Threads');
  await ctx.openPageLink('Repot the basil');
  await ctx.waitForText('Use the large pot.');
  await ctx.view.click('ol[aria-label="Conversation"] li[id^="message-"]:first-of-type button');
  await ctx.clickButton('Forget for good');

  const shown = await ctx.waitForText('— forgotten');

  const messages: unknown = await ctx.view.evaluate(
    'document.querySelector(\'ol[aria-label="Conversation"]\')?.textContent',
  );

  expect(messages).not.toInclude('Repot the basil');
  expect(shown).toInclude('Use the large pot.');

  const threadID = await ctx.view.evaluate<string>(
    'decodeURIComponent(location.pathname.split("/").at(-1))',
  );

  const other = await ctx.openDevice();
  const history = await other.act('conversation.read-thread', { threadID });

  invariant(history.kind === 'done', 'the second device can read the thread');

  const reply = history.value.messages.find((message) => message.text === 'Use the large pot.');

  invariant(reply !== undefined, 'the reply was saved');

  await ctx.hide();

  const forgotten = await other.act('conversation.forget', { messageID: reply.messageID });

  invariant(forgotten.kind === 'done', 'the second device forgot the reply');

  await ctx.show();

  await waitFor(async () => {
    const historyText = await ctx.view.evaluate<string>(
      'document.querySelector(\'ol[aria-label="Conversation"]\')?.textContent',
    );

    expect({
      forgotten: historyText.match(/— forgotten/gu)?.length,
      hasReply: historyText.includes('Use the large pot.'),
    }).toStrictEqual({ forgotten: 2, hasReply: false });
  });
});

test('it shows the fresh-start marker after returning to the original conversation', async () => {
  const ctx = await setupTest({
    conversation: [
      () => ({
        blocks: [{ type: 'text', text: 'I see three seedlings.' }],
        stopReason: 'end_turn',
      }),
    ],
  });

  await ctx.send('Count the seedlings.');
  await ctx.waitForText('I see three seedlings.');
  await ctx.waitForButton('Start fresh');
  await ctx.clickButton('Start fresh');
  await ctx.waitForText('Started fresh at');
  await ctx.openPageLink('Threads');
  await ctx.waitForSelector('main ul[aria-label="Threads"] li:has(a[href="/"]) span');
  await ctx.openPageLink('Conversation');

  const shown = await ctx.waitForText('Started fresh at');

  expect(shown).toInclude('I see three seedlings.');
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

  const threadID = 'conversation';

  const history = await laptop.act('conversation.read-thread', { threadID });

  invariant(history.kind === 'done', 'the browser can read the original conversation');

  const sent = await laptop.act('conversation.send', {
    threadID,
    membershipVersion: history.value.thread.membershipVersion,
    message: 'Look at this.',
    files: [uploaded.fileID],
  });

  invariant(sent.kind === 'done', 'the picture was attached to the message');

  await ctx.waitForText('A fine marrow.');

  const openPicture = 'main button[aria-label="Open marrow.png full size"]';

  await ctx.waitForSelector(openPicture);

  await waitFor(
    async () => {
      await ctx.view.evaluate(
        `document.querySelector(${JSON.stringify(openPicture)})?.scrollIntoView({ block: 'center' })`,
      );

      await ctx.view.click(openPicture, { timeout: 1000 });
    },
    { label: 'the button that opens the picture' },
  );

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
