import { expect, test } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { startStandInGrok } from '@heynixie/speech-xai/test-utils';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildSearchTurn } from './build-search-turn.ts';
import { readModelToolResult } from './read-model-tool-result.ts';
import { startWebJourney } from './start-web-journey.ts';
import type { WebJourneyPlan } from './start-web-journey.ts';
import type { JourneyTurn } from './write-journey-model.ts';

function setupTest(plan: WebJourneyPlan) {
  return startWebJourney(plan);
}

test('it keeps keyboard navigation in the main sections without opening another menu', async () => {
  const ctx = await setupTest({ conversation: [] });

  await ctx.openPage('Approvals');
  await ctx.waitForSelector('aside nav a[href="/approvals"][aria-current="page"]');
  await ctx.openPage('Threads');
  await ctx.waitForSelector('main ul[aria-label="Threads"] a[href="/"]');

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
  await ctx.clickButton('Write a note → done');

  const activity = await ctx.waitForText(
    'asked you: the rule ask before notes asks before notebook.write · allowed: you approved it',
  );

  expect(activity).toInclude('Add this rule: Ask before notebook.write.');
});

test('it sets the trigger that you ask for, and brings its note to the conversation when it fires', async () => {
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
  await ctx.openPageLink('Conversation');

  const chat = await ctx.waitForText('The beans are dry.');

  expect(chat).not.toInclude('The note on this trigger');

  await ctx.openSummary('Options');
  await ctx.view.click('input[aria-label="Show transcript records"]');

  const transcript = await ctx.waitForText('The note on this trigger');

  expect(transcript).toInclude('Water the beans');
  expect(waiting).toInclude('next at');
});

test('it sets and clears a thread heartbeat from Options on a narrow phone', async () => {
  const ctx = await setupTest({
    conversation: [
      () => ({ blocks: [{ type: 'text', text: 'Set out two mugs.' }], stopReason: 'end_turn' }),
    ],
  });

  await ctx.openPage('Threads');
  await ctx.openPageLink('New thread');
  await ctx.waitForText('New thread');
  await ctx.send('Make a packing list for the picnic');
  await ctx.waitForText('Set out two mugs.');

  const threadID = await ctx.view.evaluate<string>(
    'decodeURIComponent(location.pathname.split("/").at(-1))',
  );

  const reader = await ctx.openDevice();

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 700,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await ctx.openSummary('Options');

  const label = 'Minutes between heartbeats';

  await ctx.waitForText('Heartbeat');
  await ctx.writeLabelled(label, '1.5');
  await ctx.waitForText('Write a whole number of minutes');
  await ctx.waitForPaint();

  const aligned = await ctx.view.evaluate(`(() => {
    const field = document.querySelector('details[open] input[aria-invalid=true]');
    const save = field.form.querySelector('button[type=submit]');
    const box = field.getBoundingClientRect();
    const row = save.getBoundingClientRect();
    return row.top < box.bottom && row.bottom > box.top;
  })()`);

  expect(aligned).toBe(true);

  const fits = await ctx.view
    .evaluate(`[...document.querySelectorAll('details[open] form :is(input,button)')].every(control => {
    const box = control.getBoundingClientRect();
    return box.left >= 0 && box.right <= innerWidth;
  })`);

  expect(fits).toBe(true);

  await ctx.writeLabelled(label, '15');
  await ctx.view.press('Enter');
  await ctx.waitForText('Saved.');

  const set = await reader.act('conversation.read-thread', { threadID });

  invariant(set.kind === 'done', 'the thread can be read after saving');

  expect(set.value.thread.heartbeatMinutes).toBe(15);

  await ctx.writeLabelled(label, '0');
  await ctx.view.press('Backspace');
  await ctx.view.press('Enter');
  await ctx.waitForText('Saved.');

  const cleared = await reader.act('conversation.read-thread', { threadID });

  invariant(cleared.kind === 'done', 'the thread can be read after clearing');

  expect(cleared.value.thread.heartbeatMinutes).toBeNull();
});

test('it switches message actions with one press in a short conversation', async () => {
  const ctx = await setupTest({
    conversation: [
      () => ({ blocks: [{ type: 'text', text: 'Three pots.' }], stopReason: 'end_turn' }),
      () => ({ blocks: [{ type: 'text', text: 'Four bags.' }], stopReason: 'end_turn' }),
    ],
  });

  await ctx.send('How many pots?');
  await ctx.waitForText('Three pots.');
  await ctx.send('How much soil?');
  await ctx.waitForText('Four bags.');

  const action = 'button[aria-label="Message actions"]';
  const recent = `ol[aria-label="Conversation"] li:nth-child(3 of [id^="message-"]) ${action}`;
  const first = `ol[aria-label="Conversation"] li:nth-child(1 of [id^="message-"]) ${action}`;

  await ctx.view.click(recent);
  await ctx.waitForSelector(`${recent}[aria-expanded="true"]`);
  await ctx.waitForPaint();

  // Hold the pointer still while the previous menu closes.
  const point = await ctx.view.evaluate<{ x: number; y: number }>(`(() => {
    const box = document.querySelector('${first}').getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  })()`);

  await ctx.view.cdp('Input.dispatchMouseEvent', {
    ...point,
    type: 'mousePressed',
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });

  await ctx.waitForPaint();

  await ctx.view.cdp('Input.dispatchMouseEvent', {
    ...point,
    type: 'mouseReleased',
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });

  await ctx.waitForPaint();

  const states = await ctx.view.evaluate(
    `[...document.querySelectorAll('${action}')].map(button => button.getAttribute('aria-expanded'))`,
  );

  expect(states).toStrictEqual(['true', 'false', 'false', 'false']);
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
  await ctx.openSummary('Attach or dictate');

  const canPick = await ctx.view.evaluate<boolean>(`(() => {
    const photos = document.querySelector('details[open] label:has(input[type=file])');
    const box = photos.getBoundingClientRect();
    return photos.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
  })()`);

  expect(canPick).toBe(true);

  await ctx.view.press('Escape');
  await ctx.send('Repot the basil');
  await ctx.waitForText('Use the large pot.');
  await ctx.openPage('Threads');
  await ctx.openPageLink('Repot the basil');
  await ctx.waitForText('Use the large pot.');
  await ctx.view.click('summary[aria-label^="Participants:"]');
  await ctx.waitForText('Add agent');
  await ctx.view.press('Escape');

  await ctx.view.click(
    'ol[aria-label="Conversation"] li[id^="message-"]:first-of-type button[aria-label="Message actions"]',
  );

  await ctx.clickButton('Forget');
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
  await ctx.waitForSelector('summary[aria-label^="Participants:"]');
  await ctx.view.click('summary[aria-label^="Participants:"]');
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

  await observer.waitForSelector('summary[aria-label^="Participants:"]');
  await observer.view.click('summary[aria-label^="Participants:"]');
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

      await tab.waitForSelector('summary[aria-label^="Participants:"]');
      await tab.view.click('summary[aria-label^="Participants:"]');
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

  await ctx.waitForSelector('summary[aria-label^="Participants:"]');
  await ctx.view.click('summary[aria-label^="Participants:"]');
  await ctx.clickButton('Add agent');
  await ctx.updateLabelled('Agent', agentID);
  await ctx.clickButton('Add Alder');
  await writer.waitForSelector('summary[aria-label^="Participants:"][aria-label*="Alder"]');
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
  await ctx.openSummary('Options');
  await ctx.clickButton('Start fresh');
  await ctx.waitForText('Started fresh at');
  await ctx.openPage('Threads');
  await ctx.waitForSelector('main ul[aria-label="Threads"] li:has(a[href="/"]) span');
  await ctx.openPageLink('Conversation');

  const shown = await ctx.waitForText('Started fresh at');

  expect(shown).toInclude('I see three seedlings.');
});

test('it keeps wide tables and code inside both sides of a conversation on a phone', async () => {
  const text = [
    '## Print run',
    '',
    'Use **matte** for `proof.ts`.',
    'Allow two days.',
    '',
    '> Check the trim first.',
    '',
    '```typescript',
    'const counts = [4, 6, 8];',
    'return counts.reduce((total, count) => total + count, 0);',
    '```',
    '',
    '| Edition | Paper stock | Copies | Destination | Binding |',
    '| --- | --- | ---: | --- | --- |',
    '| Proof | Cotton | 4 | Bindery | Thread |',
    '| Studio | Vellum | 6 | Workshop | Staple |',
  ].join('\n');

  const ctx = await setupTest({
    conversation: [() => ({ blocks: [{ type: 'text', text }], stopReason: 'end_turn' })],
  });

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.waitForSelector('form:has(textarea[aria-label="Message"]) button[type=submit]:enabled');
  await ctx.view.click('textarea[aria-label="Message"]');
  await ctx.view.cdp('Input.insertText', { text });
  await ctx.view.press('Enter');
  await ctx.waitForSelector('ol[aria-label="Conversation"] li:has(table) ~ li:has(table)');
  await ctx.waitForPaint();

  const layout: unknown = await ctx.view.evaluate(`(() => {
    const thread = document.querySelector('ol[aria-label="Conversation"]').parentElement;
    const tables = [...thread.querySelectorAll('table')];
    const own = tables[0].closest('li');
    const text = own.querySelector('[data-lines]');
    const outline = text.parentElement.parentElement;
    const fill = outline.previousElementSibling;
    const above = text.getBoundingClientRect().top - fill.getBoundingClientRect().top;
    const below = outline.getBoundingClientRect().bottom - text.getBoundingClientRect().bottom;
    return {
      count: tables.length,
      balanced: above > 0 && Math.abs(above - below) <= 3,
      lines: own.querySelector('p').innerText,
      scrolls: tables.every(table => {
        const wrapper = table.parentElement;
        wrapper.scrollLeft = wrapper.scrollWidth;
        return wrapper.scrollLeft > 0;
      }),
      fits: thread.scrollWidth <= thread.clientWidth && [...thread.querySelectorAll('pre')].every(
        code => code.getBoundingClientRect().right <= innerWidth
      ),
      readable: [...thread.querySelectorAll('th')].every(cell =>
        cell.scrollWidth <= cell.clientWidth && cell.getBoundingClientRect().height < 48
      ),
    };
  })()`);

  expect(layout).toStrictEqual({
    count: 2,
    balanced: true,
    lines: 'Use matte for proof.ts.\nAllow two days.',
    scrolls: true,
    fits: true,
    readable: true,
  });

  await ctx.view.evaluate(
    `document.querySelector('ol[aria-label="Conversation"]').parentElement.scrollTop = 0`,
  );

  await ctx.waitForText('Back to latest');
  await ctx.view.click('li:has(table) button[aria-label="Message actions"]');
  await ctx.clickButton('Show original');
  await ctx.waitForText('Show formatted');
  await ctx.waitForPaint();

  const reachable = await ctx.view.evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find(item => item.textContent === 'Show formatted');
    const box = button.getBoundingClientRect();
    return [box.left + 8, box.right - 8].every(x =>
      button.contains(document.elementFromPoint(x, box.top + box.height / 2))
    );
  })()`);

  expect(reachable).toBe(true);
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
  await ctx.openPage('Call settings');
  await ctx.waitForSelector('main form input[type=password]');
  await ctx.writeField('main form input[type=password]', 'plum-plum-plum-plum');
  await ctx.clickButton('Save the key');
  await ctx.waitForText('Dollars a minute');
  await ctx.openPage('Threads');
  await ctx.openPageLink('Conversation');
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
  const ctx = await setupTest({ conversation: [] });

  await ctx.openPage('Threads');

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

  await ctx.openPageLink('Conversation');
  await ctx.waitForSelector('textarea[aria-label=Message]');

  const shown: unknown = await ctx.view.evaluate(
    '[globalThis.isFocusTakenByTest, location.pathname]',
  );

  expect(shown).toStrictEqual([true, '/']);
});
