import { expect, test } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { startStandInGemini } from '@heynixie/inference-gemini/test-utils';
import { startStandInGrok } from '@heynixie/speech-xai/test-utils';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildSearchTurn } from './build-search-turn.ts';
import { openTestThread } from './open-test-thread.ts';
import { readModelToolResult } from './read-model-tool-result.ts';
import { readTestMessages } from './read-test-messages.ts';
import { startWebJourney } from './start-web-journey.ts';
import type { WebJourneyPlan } from './start-web-journey.ts';
import type { JourneyTurn } from './write-journey-model.ts';

async function setupTest(plan: WebJourneyPlan) {
  const journey = await startWebJourney(plan);

  return {
    ...journey,

    // Opens a thread called "Good morning." from another device, and waits for the model's first answer.
    openAnsweredThread: async () => {
      const laptop = await journey.openDevice();
      const thread = await openTestThread(laptop);

      await waitFor(async () => {
        const read = await readTestMessages(laptop);

        expect(read.value).toHaveLength(2);
      });

      return { laptop, thread };
    },
  };
}

test('it keeps keyboard navigation in the main sections without opening another menu', async () => {
  const ctx = await setupTest({
    conversation: [
      () => ({ blocks: [{ type: 'text', text: 'Morning.' }], stopReason: 'end_turn' }),
    ],
  });

  const opened = await ctx.openAnsweredThread();

  await ctx.openPage('Approvals');
  await ctx.waitForSelector('aside nav a[href="/approvals"][aria-current="page"]');
  await ctx.openPage('Threads');

  await ctx.waitForSelector(
    `main ul[aria-label="Threads"] a[href="/threads/${opened.thread.threadID}"]`,
  );

  const navigation: unknown = await ctx.view.evaluate(`(() => ({
    active: document.querySelector('nav[aria-label="Main"] [data-selected]')?.textContent,
    menus: document.querySelectorAll('button[aria-label="Menu"], dialog[open]').length,
  }))()`);

  expect(navigation).toStrictEqual({ active: 'Yap', menus: 0 });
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
  await ctx.openPageLink('New thread');

  // the rule's form has text areas too, and stays on screen until the new thread's page replaces it
  await ctx.waitForSelector('textarea[aria-label=Message]');
  await ctx.send('Note that the sweet peas grow by the fence.');
  await ctx.waitForText('It waits for you.');
  await ctx.openPage('Approvals');
  await ctx.openCards();
  await ctx.waitForSelector('main button[name=approve]:enabled');
  await ctx.view.click('main button[name=approve]');
  await ctx.waitForText('Approved. nixie ran it.');
  await ctx.openPage('Activity');
  await ctx.clickButton('Write a note → done');

  const activity = await ctx.waitForText(
    'asked you: the rule ask before notes asks before notebook.write · allowed: you approved it',
  );

  expect(activity).toInclude('Add this rule: Ask before notebook.write.');
});

test('it sets the trigger that you ask for, and brings its note to the thread when it fires', async () => {
  const ctx = await setupTest({
    conversation: [
      buildSearchTurn(['triggers_set']),
      () => ({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_set',
            name: 'triggers_set',
            input: {
              note: 'Water the beans',
              when: { on: 'time.at', match: { at: '2026-12-16T14:00:00.000Z' } },
            },
          },
        ],
        stopReason: 'tool_use',
      }),
      () => ({
        blocks: [{ type: 'text', text: 'I will come back to it.' }],
        stopReason: 'end_turn',
      }),
      () => ({ blocks: [{ type: 'text', text: 'The beans are dry.' }], stopReason: 'end_turn' }),
    ],
  });

  await ctx.send('Tell me at two to water the beans.');
  await ctx.waitForText('I will come back to it.');
  await ctx.openPage('Triggers');

  const waiting = await ctx.waitForText('Water the beans');

  ctx.clock.advance(2 * 3_600_000);

  await ctx.waitForText('No trigger is set.');
  await ctx.openPage('Threads');
  await ctx.openPageLink('Tell me at two to water the beans.');

  const chat = await ctx.waitForText('The beans are dry.');

  expect(chat).not.toInclude('The note on this trigger');

  await ctx.openSummary('Options');
  await ctx.view.click('input[aria-label="Show transcript records"]');

  const transcript = await ctx.waitForText('The note on this trigger');

  expect(transcript).toInclude('Water the beans');
  expect(waiting).toInclude('next at');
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
  await ctx.openPage('Threads');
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

test('it goes idle when a send receipt arrives after two devices have each started a silent turn', async () => {
  const ctx = await setupTest({
    conversation: ['opening', 'first-device', 'second-device'].map((id) => () => ({
      blocks: [{ type: 'tool_use', id, name: 'turn_end_silently', input: {} }],
      stopReason: 'tool_use',
    })),
  });

  const other = await ctx.openDevice();
  const created = await other.act('conversation.create-thread', { message: 'Seed inventory' });

  invariant(created.kind === 'done', 'the thread opened');

  const threadID = created.value.threadID;

  const history = await other.act('conversation.read-thread', { threadID });

  invariant(history.kind === 'done', 'the thread can be read');

  const [participant] = history.value.thread.participants;

  invariant(participant !== undefined, 'the thread has an agent');

  const inboxID = participant.inboxID;

  await waitFor(async () => {
    const turns = await other.act('agent.turns', { threadID: inboxID, sinceMs: 0 });

    invariant(turns.kind === 'done', 'the agent turns can be read');

    expect(turns.value.map((turn) => turn.outcome)).toStrictEqual(['finished']);
  });

  await ctx.openPage('Threads');
  await ctx.openPageLink('Seed inventory');
  await ctx.waitForText('Seed inventory');

  await ctx.view.cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
    const send = globalThis.fetch;
    const receipt = Promise.withResolvers();
    const observed = { opened: false, held: false, silentEnds: [] };
    globalThis.heldSendByTest = { observed, release: receipt.resolve };
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      if (path === '/rpc/operations/act') {
        const body = await request.clone().json();
        const response = await send(request);
        if (body.json?.operation === 'conversation.send') {
          observed.held = true;
          await receipt.promise;
        }
        return response;
      }
      if (path !== '/rpc/live/follow') return send(request);
      const body = await request.clone().json();
      delete body.json.previews;
      const response = await send(new Request(request, { body: JSON.stringify(body) }));
      const decode = new TextDecoder();
      let partial = '';
      const stream = response.body.pipeThrough(new TransformStream({
        transform(chunk, controller) {
          const lines = (partial + decode.decode(chunk, { stream: true })).split(String.fromCharCode(10));
          partial = lines.pop();
          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            const frame = JSON.parse(line.slice(6)).json;
            if (frame?.kind === 'opened') observed.opened = true;
            const event = frame?.event;
            if (event?.eventKind === 'agent.turn-ended' &&
                event.subject.id === ${JSON.stringify(inboxID)} && event.clear.silent === true) {
              observed.silentEnds.push(event.seq);
            }
          }
          controller.enqueue(chunk);
        },
      }));
      return new Response(stream, { status: response.status, headers: response.headers });
    };
  })()`,
  });

  await ctx.view.cdp('Page.reload');

  await waitFor(async () => {
    const opened = await ctx.view.evaluate('globalThis.heldSendByTest?.observed.opened');

    expect(opened).toBeTrue();
  });

  const waitForSilentEnds = (count: number) =>
    waitFor(async () => {
      const ends = await ctx.view.evaluate('globalThis.heldSendByTest.observed.silentEnds');

      expect(ends).toHaveLength(count);
    });

  try {
    await ctx.send('Count the spare labels.');

    await waitForSilentEnds(1);

    const sent = await other.act('conversation.send', {
      threadID,
      membershipVersion: history.value.thread.membershipVersion,
      message: 'Check the shelf by the window.',
    });

    invariant(sent.kind === 'done' && sent.value.wakes, 'the second device woke the same inbox');

    await waitForSilentEnds(2);

    await waitFor(async () => {
      const held = await ctx.view.evaluate('globalThis.heldSendByTest.observed.held');

      expect(held).toBeTrue();
    });

    await ctx.waitForText('Sending…');
    await ctx.waitForText('Check the shelf by the window.');
    await ctx.waitForSelector('main [role="progressbar"]');
  } finally {
    await ctx.view.evaluate('globalThis.heldSendByTest.release()');
  }

  await waitFor(async () => {
    const shown = await ctx.view.evaluate(`({
      sending: document.querySelector('main')?.textContent.includes('Sending…'),
      status: document.querySelector('main [role="progressbar"]')?.getAttribute('aria-label') ?? null,
    })`);

    expect(shown).toStrictEqual({ sending: false, status: null });
  });
});

test('it adds and removes an agent in an ordinary thread and refreshes another tab when they rejoin', async () => {
  const ctx = await setupTest({
    conversation: [
      () => ({
        blocks: [{ type: 'text', text: 'Plant the bulbs along the wall.' }],
        stopReason: 'end_turn',
      }),
    ],
  });

  const other = await ctx.openDevice();

  await ctx.openPage('Agents');
  await ctx.clickButton('Add an agent');
  await ctx.writeLabelled('Name', 'Willow');
  await ctx.clickButton('Add agent');
  await ctx.waitForText('Willow');

  const agents = await other.act('agents.list', {});

  invariant(agents.kind === 'done', 'the second device can list agents');

  const willow = agents.value.agents.find((agent) => agent.name === 'Willow');

  invariant(willow !== undefined, 'Willow appears after the browser creates the agent');

  await ctx.openPage('Threads');
  await ctx.openPageLink('New thread');
  await ctx.waitForText('New thread');
  await ctx.send('Plan the spring border');
  await ctx.waitForText('Plant the bulbs along the wall.');
  await ctx.openSummary('Options');
  await ctx.clickButton('Add agent');
  await ctx.updateLabelled('Agent', willow.agentID);
  await ctx.view.click('form[aria-label="Add agent"] summary');
  await ctx.view.click('form[aria-label="Add agent"] input[type="checkbox"]');
  await ctx.clickButton('Add Willow');

  const threadID = await ctx.view.evaluate<string>(
    'decodeURIComponent(location.pathname.split("/").at(-1))',
  );

  await ctx.waitForText('Remove Willow');

  const joined = await other.act('conversation.read-thread', { threadID });

  invariant(joined.kind === 'done', 'the second device can read the joined thread');

  const member = joined.value.thread.participants.find(
    (participant) => participant.agentID === willow.agentID,
  );

  invariant(member !== undefined, 'Willow takes part after the browser adds them');

  await ctx.clickButton('Remove Willow');
  await ctx.waitForText('0 pending actions');
  await ctx.clickButton('Remove Willow');
  await ctx.waitForText('Add agent');

  const observer = await ctx.openThreadInAnotherTab(threadID);

  await observer.openSummary('Options');
  await observer.waitForText('Add agent');
  await ctx.clickButton('Add agent');
  await ctx.updateLabelled('Agent', willow.agentID);
  await ctx.clickButton('Add Willow');
  await ctx.waitForText('Remove Willow');
  await observer.waitForText('Remove Willow');

  const history = await other.act('conversation.read-thread', { threadID });

  invariant(history.kind === 'done', 'the second device can read the final thread');

  const rejoined = history.value.thread.participants.find(
    (participant) => participant.agentID === willow.agentID,
  );

  invariant(rejoined !== undefined, 'Willow takes part after the browser adds them back');

  expect({
    newMembership: rejoined.membershipID !== member.membershipID,
    participants: history.value.thread.participants.length,
    reply: history.value.messages.find((message) => message.sourceMessageID !== null)?.text,
  }).toStrictEqual({
    newMembership: true,
    participants: 2,
    reply: 'Plant the bulbs along the wall.',
  });
});

test('it keeps a draft unsent when an agent joins from another tab until you send it again', async () => {
  const ctx = await setupTest({
    conversation: [
      () => ({
        blocks: [{ type: 'text', text: 'Use the north wall.' }],
        stopReason: 'end_turn',
      }),
    ],
  });

  const other = await ctx.openDevice();
  const opened = await other.act('conversation.create-thread', { message: 'Hang the map.' });

  invariant(opened.kind === 'done', 'the second device can open a thread');

  const threadID = opened.value.threadID;
  const draft = 'Leave room for the scale.';

  const [writer, agentID] = await Promise.all([
    (async () => {
      const tab = await ctx.openThreadInAnotherTab(threadID);

      await tab.openSummary('Options');
      await tab.waitForText('Add agent');
      await tab.writeField('main textarea', draft);

      return tab;
    })(),
    (async () => {
      await ctx.openPage('Agents');
      await ctx.clickButton('Add an agent');
      await ctx.writeLabelled('Name', 'Alder');
      await ctx.clickButton('Add agent');
      await ctx.waitForText('Alder');

      const agents = await other.act('agents.list', {});

      invariant(agents.kind === 'done', 'the second device can list agents');

      const alder = agents.value.agents.find((agent) => agent.name === 'Alder');

      invariant(alder !== undefined, 'Alder appears after the browser creates the agent');

      const origin = await ctx.view.evaluate<string>('location.origin');

      await ctx.view.navigate(`${origin}/threads/${encodeURIComponent(threadID)}`);

      return alder.agentID;
    })(),
  ]);

  await ctx.openSummary('Options');
  await ctx.clickButton('Add agent');
  await ctx.updateLabelled('Agent', agentID);
  await ctx.clickButton('Add Alder');
  await writer.waitForText('Remove Alder');
  await writer.view.press('Enter');

  const refusal = await writer.waitForText(
    'Reload the participants and send the same draft again.',
  );

  expect(refusal).toInclude(draft);

  const beforeConfirmation = await other.act('conversation.read-thread', { threadID });

  invariant(beforeConfirmation.kind === 'done', 'the second device can read before confirmation');

  expect(beforeConfirmation.value.messages.some((message) => message.text === draft)).toBe(false);

  await writer.clickButton('Send');

  await waitFor(async () => {
    const posted = await other.act('conversation.read-thread', { threadID });

    invariant(posted.kind === 'done', 'the second device can read after confirmation');

    const recipients = posted.value.messages
      .filter((message) => message.text === draft)
      .map((message) => message.recipientMembershipIDs.toSorted());

    expect(recipients).toStrictEqual([
      posted.value.thread.participants.map((participant) => participant.membershipID).toSorted(),
    ]);
  });
});

test('it shows the fresh-start marker after returning to the thread', async () => {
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
  await ctx.openSummary('Options');
  await ctx.clickButton('Start fresh');
  await ctx.waitForText('Started fresh at');
  await ctx.openPage('Threads');
  await ctx.waitForSelector('main ul[aria-label="Threads"] li:has(a[href^="/threads/"]) span');
  await ctx.openPageLink('Count the seedlings.');

  const shown = await ctx.waitForText('Started fresh at');

  expect(shown).toInclude('I see three seedlings.');
});

test('it keeps the reply in the thread the agent opens when you ask', async () => {
  const answer = 'The copper kettle is quietest.';
  const subject = 'Compare kettles';
  const acknowledgement = 'I opened a thread for the comparison.';

  const reply: JourneyTurn = (body) => ({
    blocks: [
      {
        type: 'text',
        text: readModelToolResult(body, 'toolu_open') === null ? answer : acknowledgement,
      },
    ],
    stopReason: 'end_turn',
  });

  const ctx = await setupTest({
    conversation: [
      buildSearchTurn(['threads_create']),
      () => ({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_open',
            name: 'threads_create',
            input: { message: `${subject}\nCompare three kettles for the quietest.` },
          },
        ],
        stopReason: 'tool_use',
      }),
      reply,
      reply,
    ],
  });

  await ctx.openPage('Rules');
  await ctx.openPageLink('New rule');
  await ctx.writeLabelled('Name', 'allow thread openings');
  await ctx.updateLabelled('What nixie does', 'allow');
  await ctx.writeLabelled('Actions', 'conversation.create');
  await ctx.clickButton('Save');
  await ctx.waitForSelector('section[aria-label="Edit the rule"]');
  await ctx.openPage('Threads');
  await ctx.openPageLink('New thread');

  await ctx.writeField(
    'textarea[aria-label=Message]',
    'Kettle notes\nOpen a separate thread and compare kettles there.',
  );

  await ctx.clickButton('Start thread');

  const source = await ctx.waitForText(acknowledgement);

  await ctx.openPage('Threads');
  await ctx.openPageLink(subject);

  const thread = await ctx.waitForText(answer);

  expect({
    answerInSource: source.includes(answer),
    openingInDestination: thread.includes('Compare three kettles for the quietest.'),
  }).toStrictEqual({ answerInSource: false, openingInDestination: true });
});

test('it remembers what you tell it, and shows on the Memory page which words of yours it came from', async () => {
  const ctx = await setupTest({
    conversation: [
      (body) => {
        // the ID that the request gives your message, inside the JSON
        const messageID = /id=\\"(?<id>cvm_[a-z0-9]{4})\\"/u.exec(body)?.groups?.['id'];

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
      () => ({ blocks: [{ type: 'text', text: 'Morning.' }], stopReason: 'end_turn' }),
      () => ({ blocks: [{ type: 'text', text: 'A fine marrow.' }], stopReason: 'end_turn' }),
    ],
  });

  const opened = await ctx.openAnsweredThread();

  const laptop = opened.laptop;

  await ctx.openPage('Threads');
  await ctx.openPageLink('Good morning.');
  await ctx.waitForText('Morning.');

  const encoded = await encodeTestPicture({ width: 640, height: 480 }, 'png');

  const picture = new Uint8Array(encoded);

  const uploaded = await laptop.uploadFile(
    new File([picture], 'marrow.png', { type: 'image/png' }),
  );

  invariant(uploaded.kind === 'uploaded', `the upload ended ${uploaded.kind}`);

  const sent = await laptop.act('conversation.send', {
    threadID: opened.thread.threadID,
    membershipVersion: opened.thread.membershipVersion,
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

test('it shares a model account between pictures and recordings and stops just one after reload', async () => {
  const gemini = startStandInGemini();

  registerTestCleanup(gemini.stop);

  gemini.replyTo('GET /v1beta/models', () =>
    Response.json({ models: [{ name: 'models/gemini-3.1-flash-image' }] }),
  );

  const ctx = await setupTest({
    conversation: [],
    standIns: { 'https://generativelanguage.googleapis.com': new URL(gemini.url).origin },
  });

  await ctx.openPage('Recordings');
  await ctx.openSummary('Connect an account');
  await ctx.clickButton('Connect');
  await ctx.writeLabelled('Account name', 'Fern studio');
  await ctx.writeField('main form input[type=password]', 'garden-morning');
  await ctx.view.scrollTo('input[aria-label="Allow pictures"]');
  await ctx.view.click('input[aria-label="Allow pictures"]');
  await ctx.updateLabelled('Recordings model', 'gemini-3.8-flash');
  await ctx.clickButton('Save the key');
  await ctx.waitForText('Setup complete.');

  const other = await ctx.openDevice();
  const before = await other.act('recordings.read', {});

  invariant(before.kind === 'done');

  await ctx.clickButton('Allow recordings');
  await ctx.waitForText('Stop recordings');

  const during = await other.act('recordings.read', {});

  invariant(during.kind === 'done');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.reload();

  const reloaded = await ctx.waitForText('Stop recordings');

  expect(reloaded).toContain('Fern studio');

  const layout: unknown = await ctx.view.evaluate(`(() => {
    const main = document.querySelector('main');
    const button = Array.from(main.querySelectorAll('button')).find(item => item.textContent.trim() === 'Stop recordings');
    const box = button.getBoundingClientRect();

    return {
      fits: main.scrollWidth <= main.clientWidth && document.documentElement.scrollWidth <= innerWidth,
      reachable: box.left >= 0 && box.right <= innerWidth,
    };
  })()`);

  expect(layout).toStrictEqual({ fits: true, reachable: true });

  await ctx.clickButton('Stop recordings');
  await ctx.waitForText('Allow recordings for this account');

  const after = await other.act('recordings.read', {});
  const accounts = await other.act('models.read', {});

  invariant(after.kind === 'done' && accounts.kind === 'done');

  expect([
    before.value.isConnected,
    during.value.isConnected,
    after.value.isConnected,
  ]).toStrictEqual([false, true, false]);

  expect(accounts.value.connections).toMatchObject([
    { label: 'Fern studio', connectionID: after.value.connectionID, permissions: ['pictures'] },
  ]);
});

test('it opens Tinker at its top from a page that you scrolled to its end', async () => {
  const ctx = await setupTest({ conversation: [] });

  const panel = '[data-scroll-restoration-id="page"]';

  await ctx.openPage('Call settings');
  await ctx.waitForText('Connect an account');
  await ctx.view.evaluate(`document.querySelector('${panel}').scrollTo(0, 100_000)`);
  await ctx.view.click('nav[aria-label="Main"] a[href="/tinker"]');
  await ctx.waitForSelector('main a[href="/call-settings"]');

  const shown: unknown = await ctx.view.evaluate(`(() => {
    const page = document.querySelector('${panel}');
    return { isTall: page.scrollHeight > page.clientHeight, scrollTop: page.scrollTop };
  })()`);

  expect(shown).toStrictEqual({ isTall: true, scrollTop: 0 });
});

test('it brings you back to where you had scrolled Call settings when you go back from Tinker', async () => {
  const ctx = await setupTest({ conversation: [] });

  const panel = '[data-scroll-restoration-id="page"]';

  await ctx.openPage('Call settings');
  await ctx.waitForText('Connect an account');
  await ctx.view.evaluate(`document.querySelector('${panel}').scrollTo(0, 300)`);
  await ctx.view.click('nav[aria-label="Main"] a[href="/tinker"]');
  await ctx.waitForSelector('main a[href="/call-settings"]');
  await ctx.view.evaluate('history.back()');
  await ctx.waitForText('Connect an account');

  const scrolled: unknown = await ctx.view.evaluate(`document.querySelector('${panel}').scrollTop`);

  expect(scrolled).toStrictEqual(300);
});

test('it keeps your place on a page when a link changes only what the page shows of it', async () => {
  const ctx = await setupTest({ conversation: [] });

  const panel = '[data-scroll-restoration-id="page"]';

  await ctx.openPage('Memory');
  await ctx.waitForSelector('nav[aria-label="Lists"] a');

  // The page is short with no memories, so room below it lets the panel scroll.
  await ctx.view.evaluate(`(() => {
    const page = document.querySelector('${panel}');
    const room = document.createElement('div');
    room.setAttribute('style', 'height: 3000px');
    page.append(room);
    page.scrollTo(0, 300);
    document.querySelectorAll('nav[aria-label="Lists"] a')[1].focus({ preventScroll: true });
  })()`);

  await ctx.view.press('Enter');
  await ctx.waitForSelector('nav[aria-label="Lists"] a[aria-current="page"]:not(:first-child)');

  // The list above can change its height a little, so the place moves with it, but never to the top.
  const shown: unknown = await ctx.view.evaluate(
    `[location.search.includes('view='), document.querySelector('${panel}').scrollTop > 200]`,
  );

  expect(shown).toStrictEqual([true, true]);
});

test('it takes your call once you save the key, writes the note that you ask for, and keeps the words', async () => {
  const speech = startStandInGrok({ key: 'plum-plum-plum-plum' });

  registerTestCleanup(() => speech.stop());

  speech.script(
    { use: [{ name: 'notebook_write', input: { title: 'Beds', body: 'Two beds.' } }] },
    { say: 'The beds are noted.' },
  );

  const ctx = await setupTest({
    conversation: [
      () => ({ blocks: [{ type: 'text', text: 'Morning.' }], stopReason: 'end_turn' }),
    ],
    standIns: { 'https://api.grok.com': speech.url },
  });

  await ctx.openAnsweredThread();
  await ctx.addMicrophone();
  await ctx.openPage('Call settings');
  await ctx.openSummary('Connect an account');

  const speaker = 'li[aria-label="xAI"] button';

  await ctx.waitForSelector(speaker);
  await ctx.view.scrollTo(speaker);
  await ctx.view.click(speaker);
  await ctx.writeLabelled('Account name', 'Sunroom');
  await ctx.writeField('main form input[type=password]', 'plum-plum-plum-plum');
  await ctx.view.scrollTo('input[aria-label="Allow live speech"]');
  await ctx.view.click('input[aria-label="Allow live speech"]');
  await ctx.updateLabelled('Live speech model', 'grok-voice-3.0');
  await ctx.clickButton('Save the key');
  await ctx.waitForText('Setup complete.');
  await ctx.waitForText('Next call');
  await ctx.openPage('Threads');
  await ctx.openPageLink('Good morning.');
  await ctx.clickButton('Call');
  await ctx.waitForText('Connected');

  speech.hear('Note the two beds.');

  await ctx.clickButton('Show the words');
  await ctx.waitForText('The beds are noted.');
  await ctx.clickButton('Hang up');
  await ctx.waitForText('You hung up.');

  // The report in the thread leads to the words of the call, also after a reload.
  await ctx.waitForSelector('main ol[aria-label="Conversation"] a[href^="/call-transcript/"]');
  await ctx.view.reload();
  await ctx.openPageLink('Transcript');

  const words = await ctx.waitForText('Note the two beds.');

  await ctx.clickButton('Forget');
  await ctx.clickButton('Forget for good');
  await ctx.waitForText('— forgotten');
  await ctx.view.reload();

  const kept = await ctx.waitForText('— forgotten');

  await ctx.openPage('Notebook');
  await ctx.waitForText('Beds');

  expect(words).toInclude('The beds are noted.');

  expect({
    isSaidKept: kept.includes('Note the two beds.'),
    isReplyKept: kept.includes('The beds are noted.'),
  }).toStrictEqual({ isSaidKept: false, isReplyKept: true });
});

test.each([
  { takenTo: 'nothing', takeFocus: 'link.blur()' },
  { takenTo: 'a button that does nothing', takeFocus: 'button.focus()' },
])('it follows a link whose focus the page moves to $takenTo before the press', async (row) => {
  const ctx = await setupTest({
    conversation: [
      () => ({ blocks: [{ type: 'text', text: 'Morning.' }], stopReason: 'end_turn' }),
    ],
  });

  const opened = await ctx.openAnsweredThread();

  await ctx.openPage('Threads');
  await ctx.waitForSelector('main ul[aria-label="Threads"] a');

  // The page takes the focus off the first link in the list that gets it, once, as a page that draws
  // the list again does, after the step has seen the link focused and before its press.
  await ctx.view.evaluate(`(() => {
    const button = document.createElement('button');
    button.textContent = 'Nothing';
    document.body.append(button);
    document.addEventListener('focusin', (event) => {
      const link = event.target;
      if (!(link instanceof HTMLAnchorElement) || !link.closest('main') || globalThis.isFocusTakenByTest) return;
      globalThis.isFocusTakenByTest = true;
      queueMicrotask(() => { ${row.takeFocus}; });
    }, true);
  })()`);

  await ctx.openPageLink('Good morning.');
  await ctx.waitForSelector('textarea[aria-label=Message]');

  const shown: unknown = await ctx.view.evaluate(
    '[globalThis.isFocusTakenByTest, location.pathname]',
  );

  expect(shown).toStrictEqual([true, `/threads/${opened.thread.threadID}`]);
});
