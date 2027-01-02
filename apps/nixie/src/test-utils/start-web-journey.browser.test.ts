import { expect, test } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { startStandInGemini } from '@heynixie/inference-gemini/test-utils';
import { startStandInGrok } from '@heynixie/speech-xai/test-utils';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildSearchTurn } from './build-search-turn.ts';
import { connectModelAccount } from './connect-model-account.ts';
import { readModelToolResult } from './read-model-tool-result.ts';
import { startWebJourney } from './start-web-journey.ts';
import type { WebJourneyPlan } from './start-web-journey.ts';
import type { JourneyTurn } from './write-journey-model.ts';

async function setupTest(plan: WebJourneyPlan) {
  const journey = await startWebJourney(plan);

  return {
    ...journey,

    // Connects a speech account, allows it and picks its model, then opens its settings page.
    connectSpeech: async (key: string): Promise<void> => {
      const origin = await journey.view.evaluate<string>('location.origin');

      await journey.view.navigate(`${origin}/model-providers`);

      await connectModelAccount(journey, {
        provider: 'xAI',
        name: 'Sunroom',
        key,
        uses: ['live speech'],
        model: { label: 'Live speech model', value: 'grok-voice-3.0' },
      });

      await journey.openPage('Call settings');
      await journey.waitForSelector('main [role=switch][aria-label="Do not disturb"]');
    },
  };
}

test('it centres a line in the message box and keeps the thread pickers within the window', async () => {
  const ctx = await setupTest({ conversation: [] });

  await ctx.waitForSelector('textarea[aria-label="Message"]');
  await ctx.view.click('textarea[aria-label="Message"]');
  await ctx.view.type('A field guide');

  for (const width of [1280, 320]) {
    await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
      width,
      height: 760,
      mobile: width < 600,
      deviceScaleFactor: 1,
    });

    await ctx.waitForPaint();

    const offset = await ctx.view.evaluate<number>(`(async () => {
      await document.fonts.ready;
      const field = document.querySelector('textarea[aria-label="Message"]');
      const button = field.closest('form').querySelector('summary[aria-label="Attach or dictate"]');
      const face = button.getBoundingClientRect();
      const style = getComputedStyle(field);
      const row = document.createElement('span');
      row.style.font = style.font;
      row.style.position = 'absolute';
      row.style.visibility = 'hidden';
      row.textContent = field.value;
      document.body.append(row);
      const line = row.getBoundingClientRect().height;
      row.remove();
      const top = field.getBoundingClientRect().top + parseFloat(style.paddingTop) + parseFloat(style.borderTopWidth);
      return Math.abs(top + line / 2 - (face.top + face.height / 2));
    })()`);

    expect(offset).toBeLessThanOrEqual(2);
  }

  const address = await ctx.view.evaluate<string>('location.origin + "/threads/new"');

  await ctx.view.navigate(address);
  await ctx.waitForSelector('main select');
  await ctx.waitForPaint();

  const visible = await ctx.view
    .evaluate(`[...document.querySelectorAll('main select')].every(field => {
    const box = field.getBoundingClientRect();
    const menu = getComputedStyle(field, '::picker(select)');
    return box.left >= 0 && box.right <= innerWidth &&
      (!CSS.supports('appearance', 'base-select') ||
       (menu.appearance === 'base-select' && parseFloat(menu.borderTopLeftRadius) > 0));
  })`);

  expect(visible).toBe(true);
});

test('it keeps the end of Options above the menu of a short phone', async () => {
  const ctx = await setupTest({ conversation: [] });

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 667,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await ctx.waitForSelector('main textarea[aria-label="Message"]');
  await ctx.openSummary('Options');
  await ctx.waitForText('Start fresh');

  await waitFor(async () => {
    const end = await ctx.view.evaluate(`(() => {
      const panel = document.querySelector('[data-options]');
      const menu = document.querySelector('nav[aria-label="Main"]');
      panel.scrollTop = panel.scrollHeight;
      const last = [...panel.querySelectorAll('button')].at(-1);
      return {
        last: last.textContent,
        fits: panel.getBoundingClientRect().bottom <= menu.getBoundingClientRect().top,
        isInPanel: last.getBoundingClientRect().bottom <= panel.getBoundingClientRect().bottom,
      };
    })()`);

    expect(end).toStrictEqual({ last: 'Start fresh', fits: true, isInPanel: true });
  });
});

test('it keeps work and session controls beside Options on desktop and reachable on phones', async () => {
  const ctx = await setupTest({ conversation: [] });

  await ctx.waitForSelector('button[aria-label="Show what nixie is doing"]');
  await ctx.waitForSelector('main textarea[aria-label="Message"]');

  for (const width of [1280, 320]) {
    await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
      width,
      height: 800,
      deviceScaleFactor: 1,
      mobile: width < 600,
    });

    await ctx.waitForPaint();

    const tools = await ctx.view.evaluate(`(() => {
      const items = ['Show what nixie is doing', 'Session controls'].map(label =>
        document.querySelector('button[aria-label="' + label + '"]'));
      return items.map(button => {
        const box = button.getBoundingClientRect();
        return {
          inConversation: button.closest('main') !== null,
          visible: box.right <= innerWidth && box.left >= 0 && button.contains(document.elementFromPoint(
            box.left + box.width / 2, box.top + box.height / 2)),
        };
      });
    })()`);

    expect(tools).toStrictEqual([
      { inConversation: width >= 768, visible: true },
      { inConversation: width >= 768, visible: true },
    ]);

    await ctx.clickButton('Show what nixie is doing');
    await ctx.waitForText('Recent files');
    await ctx.waitForText('Upcoming');
    await ctx.waitForSelector('[aria-label="What nixie is doing"] a[href="/computer"]');
    await ctx.view.press('Escape');
    await ctx.waitForSelector('button[aria-label="Show what nixie is doing"][aria-expanded=false]');
    await ctx.clickButton('Session controls');
    await ctx.waitForSelector('dialog[open] select');
    await ctx.waitForPaint();

    const stack = await ctx.view.evaluate(`(() => {
      const dialog = document.querySelector('dialog[open][aria-label="Session controls"]');
      const picker = dialog.querySelector('select').getBoundingClientRect();
      const commands = [...dialog.querySelectorAll('button')].filter(button =>
        ['Sign out','Pause nixie','Lock now'].includes(button.getAttribute('aria-label') ?? button.textContent)).map(button => button.getBoundingClientRect());
      return picker.width > 90 && commands.length >= 2 && commands.every((box,index) =>
        box.top >= picker.bottom && box.left >= (index === 0 || box.top >= commands[index-1].bottom ? 0 : commands[index-1].right) && box.right <= innerWidth);
    })()`);

    expect(stack).toBe(true);

    await ctx.view.press('Escape');
    await ctx.waitForSelector('body:not(:has(dialog[open]))');
  }
});

test('it says what a missing computer needs on a narrow phone, and offers no retry', async () => {
  const ctx = await setupTest({ conversation: [] });
  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.navigate(`${origin}/computer`);
  await ctx.waitForText('Set up a sandbox host to add one.');
  await ctx.waitForPaint();

  const shown: unknown = await ctx.view.evaluate(`(() => {
    const box = document.querySelector('main [role=status]').getBoundingClientRect();
    return {
      fits: document.documentElement.scrollWidth <= innerWidth && box.top >= 0 && box.left >= 0 &&
        box.right <= innerWidth && box.bottom <= innerHeight,
      buttons: document.querySelectorAll('main button').length,
    };
  })()`);

  expect(shown).toStrictEqual({ fits: true, buttons: 0 });
});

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

test('it tries one action from a draft on a phone without saving the rule', async () => {
  const ctx = await setupTest({ conversation: [] });
  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.navigate(`${origin}/rules/new`);
  await ctx.writeLabelled('Name', 'Ask about garden notes');
  await ctx.updateLabelled('What nixie does', 'ask');
  await ctx.writeLabelled('Actions', 'notebook.retire');
  await ctx.clickButton('Find an action');
  await ctx.waitForSelector('dialog[open] input[type=search]:focus');
  await ctx.writeField('dialog[open] input[type=search]', 'notebook.write');

  const found = 'dialog[open] fieldset:only-of-type input[type=checkbox]';

  await ctx.waitForSelector(found);
  await ctx.view.click(found);
  await ctx.clickButton('Close action list');
  await ctx.clickButton('Use notebook.write');
  await ctx.clickButton('Test');
  await ctx.waitForSelector('main [aria-label="Test result"]');
  await ctx.waitForPaint();

  const fits = await ctx.view.evaluate(`(() => {
    const element = document.querySelector('main [aria-label="Test result"]');
    const box = element.getBoundingClientRect();
    const label = [...document.querySelectorAll('main summary span')].find(part =>
      part.childElementCount === 0 && part.textContent === 'Optional'
    );
    const range = document.createRange();
    range.selectNodeContents(label);
    if (range.getClientRects().length !== 1) return false;
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
      if (ancestor.scrollWidth > ancestor.clientWidth) return false;
    }
    return box.width > 0 && box.left >= 0 && box.right <= innerWidth;
  })()`);

  expect(fits).toBe(true);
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
  await ctx.waitForText('Edit the rule');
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

  const reader = await ctx.openDevice();
  const actions = await reader.act('kernel.activity', { newestFirst: true, limit: 50 });

  invariant(actions.kind === 'done', 'the owner can read activity');

  const written = actions.value.records.find((record) => record.operation === 'notebook.write');

  invariant(written, 'the approved note has its own action');

  const origin = await ctx.view.evaluate<string>('location.origin');

  const address = new URL('/activity', origin);

  address.searchParams.set('action', written.id);

  await ctx.view.navigate(address.href);
  await ctx.waitForSelector('main input[aria-label="Search activity"]');

  const linked = await ctx.waitForText('They grow by the fence.');

  expect(linked).toInclude('Write a note → done');

  await ctx.openPageLink('Latest');
  await ctx.waitForSelector('main input[aria-label="Search activity"]');
  await ctx.clickButton('Still open');
  await ctx.clickButton('Clear filters');
  await ctx.waitForText('Write a note → done');
});

test('it offers your places to a rule, and leaves the choice to your tick', async () => {
  const ctx = await setupTest({ conversation: [] });
  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.navigate(`${origin}/places`);
  await ctx.clickButton('Add a place');
  await ctx.writeLabelled('Site, email address or phone number', 'harbour.example');
  await ctx.clickButton('Add place');
  await ctx.waitForText('Added “harbour.example” as known.');
  await ctx.view.navigate(`${origin}/rules/new`);
  await ctx.clickButton('Find a place');
  await ctx.waitForText('harbour.example');

  const ticked = await ctx.view.evaluate<number>(
    'document.querySelectorAll("dialog input[type=checkbox]:checked").length',
  );

  expect(ticked).toBe(0);
});

test('it keeps the places form and filtered results on a narrow phone', async () => {
  const ctx = await setupTest({ conversation: [] });
  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.navigate(`${origin}/places`);
  await ctx.clickButton('Add a place');
  await ctx.writeLabelled('Site, email address or phone number', 'seed-shop.example');
  await ctx.writeLabelled('Name (optional)', 'Nursery');
  await ctx.waitForPaint();

  const fits = (selector: string): Promise<unknown> =>
    ctx.view.evaluate(`(() => {
      const element = document.querySelector('${selector}');
      for (const control of [element, ...element.querySelectorAll('button, input')]) {
        const box = control.getBoundingClientRect();
        if (box.width === 0 || box.left < 0 || box.right > innerWidth) return false;
      }
      for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
        if (getComputedStyle(ancestor).overflowX !== 'visible' &&
            ancestor.scrollWidth > ancestor.clientWidth) return false;
      }
      return document.documentElement.scrollWidth <= innerWidth;
    })()`);

  const formFits = await fits('form[aria-label="Add a place"]');

  expect(formFits).toBe(true);

  await ctx.clickButton('Add place');

  const row = 'li[aria-label="seed-shop.example"]';

  await ctx.waitForText('Added “seed-shop.example” as known.');
  await ctx.clickButton('Close');
  await ctx.waitForSelector(row);
  await ctx.clickButton('Known');

  const search = 'main input[type=search]';

  await ctx.writeField(search, 'harbour');
  await ctx.waitForText('No places match.');
  await ctx.view.press('Escape');
  await ctx.waitForSelector(row);
  await ctx.waitForPaint();

  const level = await ctx.view.evaluate(
    "document.querySelector('main button[aria-pressed=true]')?.textContent",
  );

  const rowFits = await fits(row);

  expect({ level, rowFits }).toStrictEqual({ level: 'Known', rowFits: true });

  await ctx.view.scrollTo('button[aria-label="Actions for seed-shop.example"]');
  await ctx.view.click('button[aria-label="Actions for seed-shop.example"]');
  await ctx.waitForSelector('button[role=menuitem]:focus');
  await ctx.view.press('Enter');
  await ctx.waitForSelector('dialog[aria-label="Remove this place?"]');
  await ctx.view.press('Escape');
  await ctx.waitForSelector('button[aria-label="Actions for seed-shop.example"]:focus');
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

  await ctx.waitForSelector('main li[aria-label="Water the beans"] time');

  ctx.clock.advance(2 * 3_600_000);

  await ctx.waitForText('No trigger is set.');
  await ctx.openPage('Threads');
  await ctx.openPageLink('Conversation');

  const chat = await ctx.waitForText('The beans are dry.');

  expect(chat).not.toInclude('The note on this trigger');

  await ctx.openSummary('Options');
  await ctx.clickTickBox('Transcript records');

  const transcript = await ctx.waitForText('The note on this trigger');

  expect(transcript).toInclude('Water the beans');
  expect(waiting).toInclude('Next');
  expect(waiting).toInclude('main conversation');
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

  const label = 'Heartbeat';

  await ctx.waitForText('Pause thread');

  const position = await ctx.view.evaluate(`(() => {
    const field = document.querySelector('input[aria-label="Minutes between heartbeats"]');
    const pause = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Pause thread');
    const top = () => pause.getBoundingClientRect().top - field.getBoundingClientRect().top;
    const before = top();
    field.focus();
    const during = top();
    field.blur();
    return [during - before, top() - before];
  })()`);

  expect(position).toStrictEqual([0, 0]);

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

test('it renames a thread, follows another device and restores the opening line', async () => {
  const ctx = await setupTest({
    conversation: [
      () => ({
        blocks: [{ type: 'text', text: 'A shaded corner will work.' }],
        stopReason: 'end_turn',
      }),
    ],
  });

  await ctx.openPage('Threads');
  await ctx.openPageLink('New thread');
  await ctx.waitForText('New thread');
  await ctx.send('Choose a spot for mint');
  await ctx.waitForText('A shaded corner will work.');

  const rename = 'button[aria-label="Rename thread"]';

  await ctx.view.click(rename);
  await ctx.writeLabelled('Thread title', 'Kitchen herbs');
  await ctx.clickButton('Save');
  await ctx.openPage('Threads');
  await ctx.openPageLink('Kitchen herbs');
  await ctx.waitForText('A shaded corner will work.');

  const threadID = await ctx.view.evaluate<string>(
    'decodeURIComponent(location.pathname.split("/").at(-1))',
  );

  const other = await ctx.openDevice();
  const changed = await other.act('conversation.rename-thread', { threadID, title: 'Herb pots' });

  invariant(changed.kind === 'done', 'the other device can rename the thread');

  await waitFor(async () => {
    const title = await ctx.view.evaluate<string>('document.querySelector("main h1")?.textContent');

    expect(title).toBe('Herb pots');
  });

  await ctx.view.click(rename);

  const form = await ctx.waitForText('Thread title');

  expect(form).not.toInclude('Reset to automatic');

  await ctx.clickButton('Cancel');

  const restored = await other.act('conversation.rename-thread', { threadID, title: null });

  invariant(restored.kind === 'done', 'a cleared title follows the first message');

  await waitFor(async () => {
    const title = await ctx.view.evaluate<string>('document.querySelector("main h1")?.textContent');

    expect(title).toBe('Choose a spot for mint');
  });
});

test('it keeps the first message and attachments in reach on a narrow phone', async () => {
  const ctx = await setupTest({ conversation: [] });
  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.navigate(`${origin}/threads/new`);
  await ctx.waitForText('Start thread');
  await ctx.waitForSelector('main select option:not([value=""])');
  await ctx.writeField('textarea[aria-label=Message]', 'Where do garden snails sleep?');

  const canWrite = await ctx.view.evaluate(`(() => {
    const field = document.querySelector('textarea[aria-label=Message]');
    return field.clientWidth > field.form.clientWidth * 2 / 3;
  })()`);

  expect(canWrite).toBe(true);

  await ctx.view.click('summary[aria-label="Attach or dictate"]');
  await ctx.waitForSelector('main form details[open] input[type=file]');
  await ctx.waitForPaint();

  const visible = await ctx.view
    .evaluate(`[...document.querySelectorAll("main form details[open] label")].filter((label) => {
    const rect = label.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth && label.contains(document.elementFromPoint(rect.x + rect.width / 2,rect.y + rect.height / 2));
  }).map(label => label.textContent.trim())`);

  expect(visible).toStrictEqual(['Photos', 'Camera', 'Recording', 'File']);

  await ctx.view.click('summary[aria-label="Attach or dictate"]');
  await ctx.waitForSelector('main form details:not([open])');
  await ctx.waitForPaint();

  const fits = await ctx.view.evaluate(`(() => {
    const controls = [...document.querySelectorAll('main, main form, main textarea, main select, main form button, main summary')].filter((node) => node.checkVisibility());
    return controls.length > 0 && document.documentElement.scrollWidth <= innerWidth && controls.every((node) => {
      const box = node.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && node.scrollWidth <= node.clientWidth + 1;
    });
  })()`);

  expect(fits).toBe(true);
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

test('it opens the provider price table on a narrow phone', async () => {
  const ctx = await setupTest({ conversation: [] });
  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.navigate(`${origin}/model-providers`);

  const provider = 'main ul[aria-label="Providers"] a';

  await ctx.waitForSelector(provider);
  await ctx.view.click(provider);
  await ctx.waitForText('Add a model');
  await ctx.waitForPaint();

  const fits = await ctx.view.evaluate(`(() => {
    const element = document.querySelector('main ul');
    const box = element.getBoundingClientRect();
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
      if (ancestor.scrollWidth > ancestor.clientWidth) return false;
    }
    return box.width > 0 && box.left >= 0 && box.right <= innerWidth;
  })()`);

  expect(fits).toBe(true);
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

test('it opens a full agent form without moving the roster on a desktop', async () => {
  const ctx = await setupTest({ conversation: [] });

  await ctx.openPage('Agents');
  await ctx.waitForButton('Add an agent');

  const readButton = () =>
    ctx.view.evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find(node => node.textContent === 'Add an agent');
    return button?.getBoundingClientRect().toJSON();
  })()`);

  const before = await readButton();

  await ctx.clickButton('Add an agent');
  await ctx.waitForSelector('form[aria-label="Add an agent"]');
  await ctx.waitForPaint();

  const visible = await ctx.view.evaluate(`(() => {
    const form = document.querySelector('form[aria-label="Add an agent"]');
    const panel = form.closest('dialog[open]');
    const bounds = panel?.getBoundingClientRect();
    return !!bounds && bounds.width >= 560 && bounds.width <= innerWidth &&
      bounds.bottom <= innerHeight && bounds.top >= 0 && panel.scrollWidth <= panel.clientWidth;
  })()`);

  expect(visible).toBe(true);

  await ctx.updateLabelled('Tools access', 'choose');

  const search = 'dialog input[type=search]';
  const picker = 'dialog fieldset fieldset input[type=checkbox]';

  await ctx.waitForPaint();

  const tool = await ctx.view.evaluate<string>(
    `document.querySelector('${picker}')?.labels[0].textContent.trim()`,
  );

  expect(tool).toBeTruthy();

  await ctx.writeField(search, tool);
  await ctx.waitForPaint();
  await ctx.view.evaluate(`document.querySelector('${picker}').focus()`);
  await ctx.view.press(' ');
  await ctx.waitForPaint();

  const selected = await ctx.view.evaluate(`(() => {
    const picked = document.querySelector('${picker}');
    return { name: picked.labels[0].textContent.trim(), checked: picked.checked };
  })()`);

  expect(selected).toStrictEqual({ name: tool, checked: true });

  await ctx.view.evaluate(`document.querySelector('${search}').focus()`);
  await ctx.view.press('Escape');
  await ctx.waitForPaint();

  const cleared = await ctx.view.evaluate(`document.querySelector('${search}').value`);

  expect(cleared).toBe('');

  const during = await readButton();

  expect(during).toStrictEqual(before);

  await ctx.view.press('Escape');
  await ctx.waitForSelector('body:not(:has(dialog[open]))');
  await ctx.waitForPaint();

  const after = await readButton();

  expect(after).toStrictEqual(before);
});

test('it gives the name field focus on a phone and returns to Add an agent on cancel', async () => {
  const ctx = await setupTest({ conversation: [] });

  await ctx.openPage('Agents');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.clickButton('Add an agent');
  await ctx.waitForSelector('form[aria-label="Add an agent"] input:focus');
  await ctx.waitForPaint();

  const form = await ctx.view.evaluate(`(() => {
    const field = document.activeElement;
    const box = field.getBoundingClientRect();
    const modal = field.closest('dialog');
    const save = modal.querySelector('button[type="submit"]');
    const visible = () => {
      const rect = save.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= innerHeight;
    };
    const before = visible();
    modal.scrollTop = modal.scrollHeight;
    return {
      label: field.labels[0].textContent.trim(),
      visible: box.top >= 0 && box.bottom <= innerHeight,
      actions: before && visible(),
      fits: modal.scrollWidth <= modal.clientWidth && document.documentElement.scrollWidth <= innerWidth,
    };
  })()`);

  await ctx.clickButton('Cancel');
  await ctx.waitForSelector('main button:focus');

  const focused = await ctx.view.evaluate('document.activeElement.textContent.trim()');

  expect({ form, focused }).toStrictEqual({
    form: { label: 'Name', visible: true, actions: true, fits: true },
    focused: 'Add an agent',
  });
});

test('it returns from the phone preview to the agent instructions you were editing', async () => {
  const ctx = await setupTest({ conversation: [] });

  await ctx.openPage('Agents');
  await ctx.waitForSelector('main a[href^="/instructions?"]');
  await ctx.openPageLink('Instructions');
  await ctx.waitForSelector('main select');

  const agent = await ctx.view.evaluate(`(() => {
    const chosen = document.querySelector('main select').value;
    return chosen !== '' && chosen === new URL(location.href).searchParams.get('agentID');
  })()`);

  expect(agent).toBe(true);

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    mobile: true,
    deviceScaleFactor: 1,
  });

  const edit = 'button[aria-label="Edit Agent instructions"]';
  const field = 'textarea[aria-label="New text of Agent instructions"]';

  await ctx.waitForSelector(edit);
  await ctx.view.evaluate(`document.querySelector('${edit}').focus()`);
  await ctx.view.press('Enter');
  await ctx.waitForSelector(field);
  await ctx.writeField(field, 'Prefer a short shopping list.');
  await ctx.clickButton('Preview edit');
  await ctx.waitForSelector('pre[aria-label="Full system prompt"]');
  await ctx.clickButton('Back to edit');
  await ctx.waitForSelector(`${field}:focus`);
  await ctx.waitForPaint();

  const editor: unknown = await ctx.view.evaluate(`(() => {
    const active = document.activeElement;
    const box = active.getBoundingClientRect();
    return {
      words: active.value,
      visible: box.bottom > 0 && box.top < innerHeight,
      fits: document.documentElement.scrollWidth <= innerWidth,
    };
  })()`);

  expect(editor).toStrictEqual({
    words: 'Prefer a short shopping list.',
    visible: true,
    fits: true,
  });
});

test('it focuses the new file path and fits both skill files on a phone', async () => {
  const ctx = await setupTest({ conversation: [] });
  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.navigate(`${origin}/skills`);

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.clickButton('Add a skill');
  await ctx.writeField('dialog[aria-label="Add a skill"] textarea', 'Sort the shopping list.');
  await ctx.clickButton('Import folder');
  await ctx.waitForButton('Choose folder');
  await ctx.waitForSelector('dialog[aria-label="Add a skill"]:not(:has(textarea))');
  await ctx.clickButton('Write a skill');
  await ctx.clickButton('Add a file');
  await ctx.waitForSelector('dialog[aria-label="Add a skill"] input:focus');
  await ctx.waitForPaint();

  const added: unknown = await ctx.view.evaluate(`(() => {
    const path = document.activeElement;
    return {
      field: path.labels[0].textContent.trim(),
      visible: path.getBoundingClientRect().bottom <= innerHeight,
      fits: document.documentElement.scrollWidth <= innerWidth,
    };
  })()`);

  await ctx.updateLabelled('File', '0');
  await ctx.waitForSelector('dialog[aria-label="Add a skill"] textarea');

  const words = await ctx.view.evaluate<string>(
    'document.querySelector(\'dialog[aria-label="Add a skill"] textarea\').value',
  );

  expect({ added, words }).toStrictEqual({
    added: { field: 'Path of file 2', visible: true, fits: true },
    words: 'Sort the shopping list.',
  });
});

test('it suggests a model name without moving the list or overwriting a name on a phone', async () => {
  const ctx = await setupTest({ conversation: [] });
  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.navigate(`${origin}/models`);
  await ctx.waitForText('Working updates');
  await ctx.clickButton('Add a model for agents');

  const choice = 'dialog[aria-label="Add a model for agents"] select';
  const name = 'dialog input[placeholder="deep-work"]';

  await ctx.waitForSelector(`${choice}:focus`);

  const options = await ctx.view.evaluate<string[]>(`Array.from(
    document.querySelector('${choice}').querySelectorAll('option:enabled'),
    option => option.value,
  ).filter(Boolean)`);

  const [first, second] = options;

  invariant(first !== undefined && second !== undefined, 'the build offers more than one model');

  await ctx.updateOption(choice, first);
  await ctx.waitForPaint();

  const added = await ctx.view.evaluate(`(() => {
    const input = document.querySelector('${name}');
    const panel = input.closest('dialog');
    return { suggested: !!input.value, fits: panel.scrollWidth <= panel.clientWidth };
  })()`);

  expect(added).toStrictEqual({ suggested: true, fits: true });

  await ctx.writeField(name, 'tideline');
  await ctx.updateOption(choice, second);

  const kept = await ctx.view.evaluate(`document.querySelector('${name}').value`);

  expect(kept).toBe('tideline');

  await ctx.view.press('Escape');
  await ctx.waitForSelector('main button:focus');

  const focused = await ctx.view.evaluate('document.activeElement.textContent.trim()');

  expect(focused).toBe('Add a model for agents');
});

test('it checks weekly tool charges on a phone without using the tool', async () => {
  const ctx = await setupTest({ conversation: [] });
  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.navigate(`${origin}/spending`);

  const weekly = 'main a[aria-label^="Web search, This week,"]';

  await ctx.waitForSelector(weekly);
  await ctx.view.scrollTo(weekly);
  await ctx.view.click(weekly);
  await ctx.waitForText('Charges for Web search');
  await ctx.waitForText('No charges.');
  await ctx.waitForPaint();

  const fits = await ctx.view.evaluate(`(() => {
    const charges = document.querySelector('main [aria-label="Charge period"]').parentElement;
    const period = charges.querySelector('button[aria-pressed=true]');
    if (period?.textContent !== 'This week') return false;
    for (let ancestor = charges; ancestor; ancestor = ancestor.parentElement) {
      if (getComputedStyle(ancestor).overflowX !== 'visible' &&
          ancestor.scrollWidth > ancestor.clientWidth) return false;
    }
    const box = charges.getBoundingClientRect();
    return box.width > 0 && box.left >= 0 && box.right <= innerWidth &&
      document.documentElement.scrollWidth <= innerWidth;
  })()`);

  expect(fits).toBe(true);

  await ctx.clickButton('Today');

  await ctx.waitForSelector(
    'main [aria-label="Charge period"] button[aria-pressed=true]:first-child',
  );

  await ctx.view.scrollTo('main a[href="/spending"]');
  await ctx.view.click('main a[href="/spending"]');
  await ctx.waitForSelector(`${weekly}:focus`);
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

  await ctx.waitForSelector('button[aria-label="Remove Willow"]');

  const joined = await other.act('conversation.read-thread', { threadID });

  invariant(joined.kind === 'done', 'the second device can read the joined thread');

  const member = joined.value.thread.participants.find(
    (participant) => participant.agentID === willow.agentID,
  );

  invariant(member !== undefined, 'Willow takes part after the browser adds them');

  await ctx.view.press('Escape');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 700,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await ctx.view.click('button[aria-label="Rename thread"]');

  const project = 'Planning the early spring border from the patio all the way to the back fence';

  await ctx.writeLabelled('Thread title', project);
  await ctx.view.press('Enter');
  await ctx.waitForSelector('body:not(:has(dialog[open]))');
  await ctx.waitForText(project);
  await ctx.waitForPaint();

  const clipped = await ctx.view
    .evaluate(`[...document.querySelectorAll('main h1, button[aria-label="Rename thread"], main summary')].filter(element => {
    const box = element.getBoundingClientRect();
    return box.width && (box.left<0 || box.right > innerWidth);
  }).map(element=>element.getAttribute('aria-label') ?? element.textContent)`);

  expect(clipped).toStrictEqual([]);

  await ctx.openSummary('Options');
  await ctx.waitForText('Heartbeat');
  await ctx.view.press('Escape');
  await ctx.view.click('summary[aria-label^="Participants:"]');
  await ctx.waitForSelector('button[aria-label="Remove Willow"]');
  await ctx.view.cdp('Emulation.clearDeviceMetricsOverride');
  await ctx.waitForPaint();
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
  await ctx.waitForSelector('button[aria-label="Remove Willow"]');
  await observer.waitForSelector('button[aria-label="Remove Willow"]');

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

test('it searches the drawing catalogue on a narrow phone', async () => {
  const ctx = await setupTest({ conversation: [] });
  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.navigate(`${origin}/drawing-settings`);
  await ctx.clickButton('Add model');

  const search = 'dialog[open] input[type=search]';

  await ctx.waitForSelector(search);
  await ctx.writeField(search, 'watercolour');
  await ctx.waitForPaint();

  const fits = await ctx.view.evaluate(`(() => {
    const element = document.querySelector('dialog[open] input[type=search]');
    const box = element.getBoundingClientRect();
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
      if (getComputedStyle(ancestor).overflowX !== 'visible' &&
          ancestor.scrollWidth > ancestor.clientWidth) return false;
    }
    return box.width > 0 && box.left >= 0 && box.right <= innerWidth;
  })()`);

  await ctx.view.press('Escape');
  await ctx.waitForSelector('body:not(:has(dialog[open]))');

  expect(fits).toBe(true);
});

test('it saves the thread wake limit from the keyboard on a narrow phone', async () => {
  const ctx = await setupTest({ conversation: [] });
  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.navigate(`${origin}/thread-settings`);

  const label = 'Wake limit';

  await ctx.waitForText(label);
  await ctx.waitForText('Quiet hours');
  await ctx.waitForText('General');

  const path = await ctx.view.evaluate('location.pathname');

  expect(path).toBe('/general');

  await ctx.writeLabelled(label, '2.5');
  await ctx.waitForText('Write a whole number');
  await ctx.writeLabelled(label, '3');
  await ctx.view.press('Enter');
  await ctx.waitForText('up to 3 times in a row');
  await ctx.waitForText('Saved.');

  const other = await ctx.openDevice();
  const changed = await other.act('conversation.set-wake-limit', { times: 4 });

  invariant(changed.kind === 'done', 'the other browser changed the limit');

  await ctx.waitForText('up to 4 times in a row');

  const refreshed = await ctx.waitForText('The limit changed again.');

  expect(refreshed).not.toInclude('Saved.');

  await ctx.writeLabelled(label, '0');
  await ctx.view.press('Enter');
  await ctx.waitForText('without a limit');
  await ctx.view.navigate(`${origin}/thread-settings`);
  await ctx.waitForText('without a limit');
  await ctx.waitForPaint();

  const fits = await ctx.view.evaluate(`(() => {
    const controls = [...document.querySelectorAll('main, main input, main form, main button, main a, main label')].filter((node) => node.checkVisibility());
    return controls.length > 0 && document.documentElement.scrollWidth <= innerWidth && controls.every((node) => {
      const box = node.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && node.scrollWidth <= node.clientWidth + 1;
    });
  })()`);

  expect(fits).toBe(true);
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

  const actions = 'li:has(table) button[aria-label="Message actions"]';

  await ctx.view.click(actions);
  await ctx.clickButton('Show original');
  await ctx.waitForSelector('li[id^="message-"] button[aria-label="Message actions"]:focus');
  await ctx.view.click('li[id^="message-"] button[aria-label="Message actions"]:focus');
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
  await ctx.waitForText('Edit the rule');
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

test('it fits coding search and the service form on a phone', async () => {
  const ctx = await setupTest({ conversation: [] });
  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.navigate(`${origin}/coding`);

  const search = 'main input[type=search]';

  await ctx.waitForSelector(search);
  await ctx.writeField(search, 'inventory');
  await ctx.view.press('Escape');
  await ctx.waitForPaint();

  const list: unknown = await ctx.view.evaluate(`({
    words: document.querySelector('main input[type=search]').value,
    fits: document.documentElement.scrollWidth <= innerWidth,
  })`);

  await ctx.openPageLink('Coding service');
  await ctx.waitForSelector('form[aria-label="Connect the coding service"]');
  await ctx.waitForPaint();

  const fits = await ctx.view.evaluate('document.documentElement.scrollWidth <= innerWidth');

  expect({ list, fits }).toStrictEqual({ list: { words: '', fits: true }, fits: true });
});

test('it lists the health checks on a narrow phone without opening details', async () => {
  const ctx = await setupTest({ conversation: [] });
  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.navigate(`${origin}/health`);
  await ctx.waitForSelector('main ul[aria-label="Health checks"] li');

  const collapsed = await ctx.view.evaluate(
    'document.querySelectorAll("main details:not([open]) li").length',
  );

  expect(collapsed).toBe(0);

  await ctx.waitForPaint();

  const fits = await ctx.view.evaluate(`(() => {
    const controls = [...document.querySelectorAll('main, main button, main summary, main li, main dd, main dt')].filter((node) => node.checkVisibility());
    return controls.length > 0 && document.documentElement.scrollWidth <= innerWidth && controls.every((node) => {
      const box = node.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && node.scrollWidth <= node.clientWidth + 1;
    });
  })()`);

  expect(fits).toBe(true);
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

  const reply = 'ol[aria-label="Conversation"] button[aria-label^="How "][aria-label*="1 tool"]';

  await ctx.waitForSelector(reply);
  await ctx.view.click(reply);
  await ctx.clickButton('1 tool call');
  await ctx.clickButton('Remembered 1 fact');
  await ctx.waitForSelector('ul[aria-label="Memory changes"] a[href^="/memory"]');

  const remembered = await ctx.waitForText('Waters before nine');

  expect(remembered).toInclude('Open in memory');

  await ctx.clickButton('Close reply details');
  await ctx.waitForSelector(reply);
  await ctx.openPage('Memory');
  await ctx.openPageLink('morning watering');
  await ctx.waitForSelector('ul[aria-label=Sources]');
  await ctx.waitForText('The sun is too strong after nine.');

  const memory = await ctx.view.evaluate(
    'document.querySelector(\'form[aria-label="Edit memory"] textarea\').value',
  );

  expect(memory).toBe('Waters before nine');

  await ctx.openPageLink('Back to memory');
  await ctx.waitForSelector('a[data-memory-item]:focus');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.writeField('main input[type=search]', 'morning');

  await waitFor(async () => {
    const query = await ctx.view.evaluate('new URL(location.href).searchParams.get("query")');

    expect(query).toBe('morning');
  });

  await ctx.waitForText('Items that match “morning”');

  const search: unknown = await ctx.view.evaluate(`(() => ({
    focus: document.activeElement === document.querySelector('main input[type=search]'),
    fits: document.documentElement.scrollWidth <= innerWidth,
  }))()`);

  expect(search).toStrictEqual({ focus: true, fits: true });

  await ctx.openPageLink('morning watering');
  await ctx.waitForSelector('form[aria-label="Edit memory"]');
  await ctx.clickButton('History');
  await ctx.waitForSelector('dialog[aria-label="History"] button[aria-current=true]:focus');
  await ctx.view.press('Escape');
  await ctx.waitForSelector('body:not(:has(dialog[open]))');
  await ctx.writeField('form[aria-label="Edit memory"] textarea', 'Waters before eight');
  await ctx.clickButton('Discard changes');
  await ctx.waitForPaint();

  const unchanged = await ctx.view.evaluate(
    `document.querySelector('form[aria-label="Edit memory"] textarea').value`,
  );

  expect(unchanged).toBe('Waters before nine');

  await ctx.openPageLink('Back to memory');
  await ctx.waitForSelector('a[data-memory-item]:focus');

  const restoredSearch = await ctx.view.evaluate(
    `document.querySelector('main input[type=search]').value`,
  );

  expect(restoredSearch).toBe('morning');
});

test('it keeps the phone search when you open a moment and return', async () => {
  const ctx = await setupTest({
    conversation: [
      buildSearchTurn(['moments_keep']),
      (body) => {
        const messageID = /id=\\"(?<id>msg_[a-z0-9]{4})\\"/u.exec(body)?.groups?.['id'];

        invariant(messageID !== undefined, 'the request names no message');

        return {
          blocks: [
            {
              type: 'tool_use',
              id: 'toolu_moment',
              name: 'moments_keep',
              input: { first: messageID, last: messageID, title: 'Painted pebbles' },
            },
          ],
          stopReason: 'tool_use',
        };
      },
      () => ({ blocks: [{ type: 'text', text: 'Saved the moment.' }], stopReason: 'end_turn' }),
    ],
  });

  await ctx.send('Keep the story about the painted pebbles.');
  await ctx.waitForText('Saved the moment.');

  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.navigate(`${origin}/moments`);

  const search = 'main input[type=search]';

  await ctx.waitForSelector(search);
  await ctx.writeField(search, 'pebble');
  await ctx.waitForSelector('main a[href*="query=pebble"]');
  await ctx.waitForText('Painted pebbles');

  await ctx.view.evaluate(`(() => {
    const row = () => [...document.querySelectorAll('main a')].some(
      link => link.textContent.includes('Painted pebbles') && link.checkVisibility()
    );
    const observer = new MutationObserver(() => {
      if (!row()) document.body.dataset.missedMoment = 'true';
    });
    observer.observe(document.body, { childList: true, subtree: true });
    globalThis.stopWatchingMoments = () => observer.disconnect();
  })()`);

  await ctx.view.press('s');
  await ctx.waitForSelector('main a[href*="query=pebbles"]');
  await ctx.waitForPaint();

  const missed = await ctx.view.evaluate(`(() => {
    globalThis.stopWatchingMoments();
    return document.body.dataset.missedMoment === 'true';
  })()`);

  expect(missed).toBe(false);

  await ctx.openPageLink('Painted pebbles');
  await ctx.clickButton('Edit message range');
  await ctx.waitForSelector('dialog[aria-label="Edit message range"] input[name="first"]:checked');
  await ctx.waitForSelector('dialog input[name="last"]:checked');
  await ctx.clickButton('Cancel');
  await ctx.waitForSelector('body:not(:has(dialog[open]))');
  await ctx.waitForSelector('ol[aria-label="Conversation"] button[aria-label="Message actions"]');
  await ctx.clickButton('Message actions');
  await ctx.waitForSelector('[role="menuitem"]');
  await ctx.clickButton('Forget');
  await ctx.waitForText('original conversation');
  await ctx.clickButton('Keep');
  await ctx.waitForSelector('body:not(:has(dialog[open]))');
  await ctx.waitForSelector('main a[href^="/moments?"]');
  await ctx.view.scrollTo('main a[href^="/moments?"]');
  await ctx.view.click('main a[href^="/moments?"]');
  await ctx.waitForSelector(search);
  await ctx.waitForText('Painted pebbles');

  const returned: unknown = await ctx.view.evaluate(
    "({ query: document.querySelector('main input[type=search]').value, fits: document.documentElement.scrollWidth <= innerWidth })",
  );

  expect(returned).toStrictEqual({ query: 'pebbles', fits: true });
});

test('it keeps the place and the changed skill in the conversation on a narrow phone', async () => {
  const place = 'catalogue-of-wildflowers-for-the-school-garden.example';

  const ctx = await setupTest({
    conversation: [
      () => ({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_find_skill',
            name: 'tool_search',
            input: { query: 'skills_write' },
          },
          {
            type: 'tool_use',
            id: 'toolu_find_place',
            name: 'tool_search',
            input: { query: 'places_block' },
          },
        ],
        stopReason: 'tool_use',
      }),
      () => ({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_skill',
            name: 'skills_write',
            input: {
              name: 'seed-sorting',
              files: [
                {
                  path: 'SKILL.md',
                  text: '---\nname: seed-sorting\ndescription: Sorts seeds.\n---\nSort by sowing month.',
                },
              ],
            },
          },
          { type: 'tool_use', id: 'toolu_place', name: 'places_block', input: { place } },
        ],
        stopReason: 'tool_use',
      }),
      () => ({ blocks: [{ type: 'text', text: 'Both changes are in.' }], stopReason: 'end_turn' }),
    ],
  });

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 700,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await ctx.send('Save how to sort the seeds and block the old catalogue.');
  await ctx.waitForText('Both changes are in.');

  const reply = 'ol[aria-label="Conversation"] button[aria-label^="How "][aria-label*="4 tools"]';

  await ctx.waitForSelector(reply);
  await ctx.view.click(reply);
  await ctx.clickButton('4 tool calls');
  await ctx.waitForText(`Blocked ${place}`);
  await ctx.clickButton('Added skill “seed-sorting”');
  await ctx.waitForText('Sort by sowing month.');
  await ctx.waitForPaint();

  const layout = await ctx.view.evaluate(`(() => {
    const list = document.querySelector('ol[aria-label="Tools"]');
    const toggle = list.querySelector('li:nth-child(3) > button[aria-expanded=true]');
    return {
      fits: list.scrollWidth <= list.clientWidth && document.documentElement.scrollWidth <= innerWidth,
      named: toggle.textContent.includes('seed-sorting'),
      target: toggle.getBoundingClientRect().height >= 44,
    };
  })()`);

  expect(layout).toStrictEqual({ fits: true, named: true, target: true });

  await ctx.view.press('Enter');
  await ctx.waitForSelector('ol[aria-label="Tools"] li:nth-child(3) > button[aria-expanded=false]');
  await ctx.view.click('ol[aria-label="Tools"] > li:first-child > button');
  await ctx.waitForText('skills_write');
  await ctx.clickButton('Close reply details');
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

  await ctx.clickButton('Actual size');
  await ctx.waitForSelector('dialog[open] [aria-label="Image at actual size"]');
  await ctx.clickButton('Fit image');
  await ctx.waitForSelector('dialog[open] [aria-label="Fitted image"]');
  await ctx.view.press('Escape');
  await ctx.waitForSelector(`${openPicture}:focus`);

  const closed = await ctx.view.evaluate("document.querySelector('dialog[open]') === null");

  expect(closed).toBe(true);
});

test('it keeps mailbox filters and settings within reach on a phone', async () => {
  const ctx = await setupTest({ conversation: [] });
  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.navigate(`${origin}/mailbox`);
  await ctx.waitForText('No mail yet.');

  const input = 'main input[type=search]';

  await ctx.writeField(input, 'fern');
  await ctx.clickButton('Sent');
  await ctx.waitForText('No matches in sent mail.');

  const filtered: unknown = await ctx.view.evaluate(`({
    fits: document.documentElement.scrollWidth <= innerWidth,
    words: document.querySelector('main input[type=search]').value,
  })`);

  await ctx.openPageLink('Mailbox settings');
  await ctx.waitForSelector('form[aria-label="Connect a mailbox"]');
  await ctx.waitForPaint();

  const fits = await ctx.view.evaluate('document.documentElement.scrollWidth <= innerWidth');

  expect({ filtered, fits }).toStrictEqual({ filtered: { fits: true, words: 'fern' }, fits: true });
});

test('it switches connection methods on a narrow phone', async () => {
  const ctx = await setupTest({ conversation: [] });
  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 720,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.navigate(`${origin}/servers`);
  await ctx.waitForText('No server is connected.');
  await ctx.clickButton('Connect a server');

  const opening = 'main form[aria-label="Connect a server"]';

  await ctx.waitForSelector(opening);
  await ctx.waitForText('Client ID');
  await ctx.clickButton('Use a key');
  await ctx.waitForSelector(`${opening} input[type="password"]`);

  const keyFields = await ctx.view.evaluate(
    `[...document.querySelectorAll('main form label')].map(label => label.textContent.trim())`,
  );

  expect(keyFields).toContain('Key');
  expect(keyFields).not.toContain('Client ID');

  await ctx.clickButton('Sign in with OAuth');
  await ctx.waitForText('Client ID');

  const hasKeyField = await ctx.view.evaluate<boolean>(
    "document.querySelector('main form input[type=password]') !== null",
  );

  expect(hasKeyField).toBe(false);

  await ctx.waitForPaint();

  const fits = await ctx.view.evaluate(`(() => {
    const controls = [...document.querySelectorAll('main, main button, main form, main form label, main input, main fieldset')].filter((node) => node.checkVisibility());
    return controls.length > 0 && document.documentElement.scrollWidth <= innerWidth && controls.every((node) => {
      const box = node.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && node.scrollWidth <= node.clientWidth + 1;
    });
  })()`);

  expect(fits).toBe(true);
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

  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.navigate(`${origin}/model-providers`);

  await connectModelAccount(ctx, {
    provider: 'Google Gemini',
    name: 'Fern studio',
    key: 'garden-morning',
    uses: ['pictures'],
    model: { label: 'Recordings model', value: 'gemini-3.8-flash' },
  });

  await ctx.openPage('Recordings');

  const other = await ctx.openDevice();
  const before = await other.act('recordings.read', {});

  invariant(before.kind === 'done');

  const listens = 'main [role=switch]';

  await ctx.waitForSelector(listens);
  await ctx.view.scrollTo(listens);
  await ctx.view.click(listens);
  await ctx.waitForSelector(`${listens}[aria-checked=true]`);

  const during = await other.act('recordings.read', {});

  invariant(during.kind === 'done');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.view.reload();
  await ctx.waitForText('Recordings for Fern studio');
  await ctx.waitForSelector(`${listens}[aria-checked=true]`);

  const layout: unknown = await ctx.view.evaluate(`(() => {
    const main = document.querySelector('main');
    const box = main.querySelector('[role=switch]').getBoundingClientRect();

    return {
      fits: main.scrollWidth <= main.clientWidth && document.documentElement.scrollWidth <= innerWidth,
      reachable: box.left >= 0 && box.right <= innerWidth,
    };
  })()`);

  expect(layout).toStrictEqual({ fits: true, reachable: true });

  await ctx.view.scrollTo(listens);
  await ctx.view.click(listens);
  await ctx.waitForSelector(`${listens}[aria-checked=false]`);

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

  await ctx.openPage('Model providers');
  await ctx.waitForText('OpenRouter');
  await ctx.view.evaluate(`document.querySelector('${panel}').scrollTo(0, 100_000)`);
  await ctx.view.click('nav[aria-label="Main"] a[href="/tinker"]');
  await ctx.waitForSelector('main a[href="/model-providers"]');

  const shown: unknown = await ctx.view.evaluate(`(() => {
    const page = document.querySelector('${panel}');
    return { isTall: page.scrollHeight > page.clientHeight, scrollTop: page.scrollTop };
  })()`);

  expect(shown).toStrictEqual({ isTall: true, scrollTop: 0 });
});

test('it brings you back to where you had scrolled Model providers when you go back from Tinker', async () => {
  const ctx = await setupTest({ conversation: [] });

  const panel = '[data-scroll-restoration-id="page"]';

  await ctx.openPage('Model providers');
  await ctx.waitForText('OpenRouter');
  await ctx.view.evaluate(`document.querySelector('${panel}').scrollTo(0, 300)`);
  await ctx.view.click('nav[aria-label="Main"] a[href="/tinker"]');
  await ctx.waitForSelector('main a[href="/model-providers"]');
  await ctx.view.evaluate('history.back()');
  await ctx.waitForText('OpenRouter');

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
    conversation: [],
    standIns: { 'https://api.grok.com': speech.url },
  });

  await ctx.connectSpeech('plum-plum-plum-plum');
  await ctx.addMicrophone();
  await ctx.openPage('Threads');
  await ctx.openPageLink('Conversation');
  await ctx.clickButton('Call');
  await ctx.waitForText('Connected');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 640,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await ctx.view.click('button[aria-label="Session controls"]');
  await ctx.clickButton('Lock now');
  await ctx.waitForText('Locking this browser will end your call.');
  await ctx.waitForPaint();

  const choice = await ctx.view.evaluate('document.activeElement?.textContent');

  expect(choice).toBe('Keep it open');

  await ctx.view.press('Escape');
  await ctx.waitForSelector('body:not(:has(dialog[open][aria-label="Lock this browser"]))');
  await ctx.waitForSelector('dialog[open][aria-label="Session controls"]');
  await ctx.view.press('Escape');
  await ctx.waitForSelector('body:not(:has(dialog[open]))');
  await ctx.view.cdp('Emulation.clearDeviceMetricsOverride');
  await ctx.waitForPaint();

  speech.hear('Note the two beds.');

  await ctx.openPageLink('Transcript');
  await ctx.waitForText('The beds are noted.');
  await ctx.view.click('[aria-label="Call in progress"] a');
  await ctx.waitForSelector('section[aria-label="Call"]');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 740,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.clickButton('Call log actions');
  await ctx.clickButton('Mark interruption');
  await ctx.waitForText('1 interruption marked');
  await ctx.waitForPaint();

  const markerVisible = await ctx.view.evaluate(`(() => {
    const message = [...document.querySelectorAll('section[aria-label=Call] [role=status]')]
      .find(node => node.textContent.includes('interruption marked'));
    const rect = message.getBoundingClientRect();
    return message.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.bottom - 1));
  })()`);

  expect(markerVisible).toBe(true);

  await ctx.clickButton('Mute');
  await ctx.waitForButton('Unmute');
  await ctx.view.click('nav[aria-label="Main"] a[href="/tinker"]');

  const bar = '[aria-label="Call in progress"]';

  await ctx.waitForSelector(`${bar} a`);
  await ctx.waitForPaint();

  const controls = await ctx.view
    .evaluate(`[...document.querySelectorAll('${bar} :is(button,a)')].filter(el=>{
    const rect=el.getBoundingClientRect();
    return rect.left>=0 && rect.right<=innerWidth && el.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2));
  }).map(el => el.getAttribute('aria-label') ?? el.textContent.trim())`);

  expect(controls).toStrictEqual(['Back to the call', 'Unmute', 'Hang up']);

  await ctx.clickButton('Unmute');
  await ctx.view.click(`${bar} a`);
  await ctx.waitForSelector('section[aria-label="Call"]');
  await ctx.clickButton('Call log actions');
  await ctx.clickButton('Mark interruption');
  await ctx.waitForText('2 interruptions marked');
  await ctx.clickButton('Hang up');
  await ctx.waitForText('You hung up.');

  // The report in the thread leads to the words of the call, also after a reload.
  await ctx.waitForSelector('main ol[aria-label="Conversation"] a[href^="/call-transcript/"]');
  await ctx.view.reload();
  await ctx.openPageLink('Transcript');

  const words = await ctx.waitForText('Note the two beds.');

  await ctx.waitForText('Back to the thread');
  await ctx.waitForPaint();

  const transcriptFits = await ctx.view.evaluate(
    "document.querySelector('main').scrollWidth <= innerWidth",
  );

  expect(transcriptFits).toBe(true);

  await ctx.clickButton('Line actions');
  await ctx.clickButton('Forget');
  await ctx.clickButton('Forget for good');
  await ctx.waitForText('— forgotten');
  await ctx.view.reload();

  const kept = await ctx.waitForText('— forgotten');

  await ctx.view.cdp('Emulation.clearDeviceMetricsOverride', {});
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

test('it keeps a typed price through do not disturb and a reload, and fits the call settings on a phone', async () => {
  const speech = startStandInGrok({ key: 'plum-plum-plum-plum' });

  registerTestCleanup(() => speech.stop());

  const ctx = await setupTest({
    conversation: [],
    standIns: { 'https://api.grok.com': speech.url },
  });

  await ctx.connectSpeech('plum-plum-plum-plum');

  await ctx.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 740,
    mobile: true,
    deviceScaleFactor: 1,
  });

  await ctx.writeLabelled('Dollars a minute', '-1');
  await ctx.waitForText('Enter a price of 0 or more');
  await ctx.writeLabelled('Dollars a minute', '0.08');
  await ctx.clickButton('Session controls');

  const quiet = 'dialog[open] [role=switch][aria-label="Do not disturb"]';

  await ctx.waitForSelector(quiet);
  await ctx.view.click(quiet);
  await ctx.waitForSelector('main [aria-label="Do not disturb"][aria-checked=true]');
  await ctx.view.press('Escape');

  const price = await ctx.view.evaluate(
    "document.querySelector('input[placeholder=Unknown]').value",
  );

  expect(price).toBe('0.08');

  await ctx.view.scrollTo('main [role=switch][aria-label="Do not disturb"]');
  await ctx.view.click('main [role=switch][aria-label="Do not disturb"]');
  await ctx.waitForSelector('main [aria-label="Do not disturb"][aria-checked=false]');
  await ctx.clickButton('Save');

  await ctx.waitForSelector(
    'main form[aria-label="Call settings"] button[type=submit][aria-disabled=true]',
  );

  await ctx.view.reload();
  await ctx.waitForSelector('main input[placeholder=Unknown]');

  const savedPrice = await ctx.view.evaluate(
    "document.querySelector('main input[placeholder=Unknown]').value",
  );

  expect(savedPrice).toBe('0.08');

  await ctx.waitForPaint();

  const settingsFit = await ctx.view
    .evaluate(`[...document.querySelectorAll('main,main form,main button,main select,main label')].filter(node=>node.checkVisibility()).every(node=>{
    const box=node.getBoundingClientRect();
    return box.left >= 0 && box.right<=innerWidth && node.scrollWidth<=node.clientWidth+1;
  })`);

  expect(settingsFit).toBe(true);

  const origin = await ctx.view.evaluate<string>('location.origin');

  await ctx.view.navigate(`${origin}/model-providers`);
  await ctx.waitForSelector('main ul[aria-label="Accounts"] a');
  await ctx.view.click('main ul[aria-label="Accounts"] a');
  await ctx.clickButton('Disconnect');
  await ctx.waitForButton('Keep');
  await ctx.view.press('Escape');
  await ctx.waitForSelector('body:not(:has(dialog[open]))');

  const accountSwitch = await ctx.view.evaluate(
    "document.querySelector('main [role=switch]').getAttribute('aria-checked')",
  );

  expect(accountSwitch).toBe('true');
});
