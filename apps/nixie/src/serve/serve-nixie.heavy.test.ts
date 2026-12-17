import { expect, onTestFinished, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildSyntheticModel } from '../test-utils/build-synthetic-model.ts';
import { openBrowserPage } from '../test-utils/open-browser-page.ts';
import { readWebClientBuild } from '../test-utils/read-web-client-build.ts';
import { startWebProofHost } from '../test-utils/start-web-proof-host.ts';

test('it streams nixie reply under the owner message', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.signIn();
  await page.send('Which bed gets the tomatoes?');

  const shown = await page.waitForText('only reads your words back');

  expect(shown).toInclude('You wrote: Which bed gets the tomatoes?');
});

test('it enrols with a code and leaves the session where no script can read it', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.signIn();

  const readable: unknown = await page.view.evaluate(
    'JSON.stringify([document.cookie, sessionStorage.length, localStorage.length])',
  );

  const jar: unknown = await page.view.cdp('Network.getCookies', { urls: [ctx.host.url] });

  expect({ readable, jar }).toMatchObject({
    readable: '["",0,0]',
    jar: { cookies: [{ name: 'nixie_session', httpOnly: true, secure: true }] },
  });
});

test('it says to ask for a new code when nixie refuses one', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.view.navigate(`${ctx.host.url}/`);
  await page.waitForSelector('input[autocomplete=one-time-code]');
  await page.enrol('ABCDE-FGHJK');

  const shown = await page.waitForText('That code is unknown, used or lapsed');

  expect(shown).toInclude('Run nixie enrol-code on the host for a new one.');
});

test('it ends the session on nixie when the owner signs out', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.signIn();
  await page.clickButton('Sign out');
  await page.waitForText('Enrol this browser');
  await page.view.navigate(`${ctx.host.url}/activity`);

  const shown = await page.waitForText('Enrol this browser');

  expect(shown).not.toInclude('Activity');
});

test('it shows the enrol form with a notice once nixie refuses the session', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.signIn();
  await ctx.signOutEveryDevice();
  await page.view.click('a[href="/activity"]');

  const shown = await page.waitForText('Your session ended.');

  expect(shown).toInclude('Enrol this browser');
});

test('it runs a held call with no card once the owner approves it in Approvals', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.signIn();
  await page.send('remember: compost rota for approval');
  await page.waitForText('1 call waits for your approval.');
  await page.view.click('a[href="/approvals"]');
  await page.waitForText('a memory with this word waits for the owner');
  await page.view.click('button[name=approve]');

  const shown = await page.waitForText('Approved. nixie ran it.');

  expect(shown).toInclude('memory.remember');
});

test('it shows the card a held note write draws, and approves with its label', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.host.assistant().call('notebook.write', {
    title: 'Seed swap approval',
    body: 'Trade the spare chard seed at the May swap.',
    tags: ['garden'],
    isPrivate: false,
  });

  await page.signIn();
  await page.view.navigate(`${ctx.host.url}/approvals`);
  await page.waitForText('Write a note');
  await page.clickButton('Write note');

  const shown = await page.waitForText('Approved. nixie ran it.');

  expect(shown).toInclude('Trade the spare chard seed at the May swap.');
});

test('it warns and shows the new card when the held call changed before the owner approved', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  const assistant = ctx.host.assistant();

  const noteID = await ctx.writeNote('Bean poles');

  await assistant.call('notebook.forget', { noteID, version: 1 });
  await page.signIn();
  await page.view.navigate(`${ctx.host.url}/approvals`);
  await page.waitForText('Forget the note “Bean poles” and every version of it');
  await page.blockLiveUpdates();
  await assistant.call('notebook.edit', { noteID, body: 'Hazel poles, eight feet.' });
  await page.clickButton('Forget note');

  const shown = await page.waitForText('This changed after you opened it.');

  expect(shown).toInclude('which changed after it was read; approving changes nothing');
});

test('it turns approve off on a card that went stale while the owner was away, and rejects it', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  const assistant = ctx.host.assistant();

  const noteID = await ctx.writeNote('Cold frame');

  await assistant.call('notebook.forget', { noteID, version: 1 });
  await page.signIn();
  await page.view.navigate(`${ctx.host.url}/approvals`);
  await page.waitForText('Forget the note “Cold frame” and every version of it');

  await assistant.call('notebook.edit', {
    noteID,
    body: 'Glass lid cracked; use the plastic one.',
  });

  await page.refocus();
  await page.clickButton('Forget note');
  await page.waitForText('Approving this changes nothing, so approve is off.');

  const isApproveOff: unknown = await page.view.evaluate(
    "document.querySelector('button[name=approve]')?.disabled === true",
  );

  await page.clickButton('Reject');
  await page.waitForText('Rejected. nixie did not run it.');

  const kept = await ctx.host.owner().call('notebook.read', { noteID });

  expect({
    isApproveOff,
    kept: kept.kind === 'done' && kept.value.kind === 'found' ? kept.value.note.version : null,
  }).toStrictEqual({ isApproveOff: true, kept: 2 });
});

test('it keeps a card that says how the call ended when another tab answered it first', async () => {
  const ctx = await setupTest();
  const stale = await ctx.openPage();
  const other = await ctx.openPage();

  await stale.signIn();
  await stale.send('remember: seed swap for approval');
  await stale.waitForText('1 call waits for your approval.');
  await stale.view.click('a[href="/approvals"]');
  await stale.waitForText('memory.remember');
  await stale.setOffline(true);
  await stale.view.click('button[name=approve]');
  await other.signIn();
  await other.view.navigate(`${ctx.host.url}/approvals`);
  await other.waitForText('memory.remember');
  await other.view.click('button[name=reject]');
  await other.waitForText('Rejected. nixie did not run it.');
  await stale.setOffline(false);

  const shown = await stale.waitForText('It was already answered: rejected.', 30_000);

  expect(shown).toInclude('memory.remember');
});

test('it reads a note with its history and forgets it at the version shown', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.writeNote('Frost dates');
  await page.signIn();
  await page.view.click('a[href="/notebook"]');
  await page.view.click('a[href^="/notebook/"]');
  await page.waitForText('Version 1 by assistant');
  await page.clickButton('Forget this note');
  await page.clickButton('Forget for good');

  const shown = await page.waitForText('The note is forgotten.');

  expect(shown).not.toInclude('Frost dates');
});

test('it forgets a note only at the version shown when the confirmation opened', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();
  const noteID = await ctx.writeNote('Frost dates');

  await page.signIn();
  await page.view.navigate(`${ctx.host.url}/notebook/${noteID}`);
  await page.waitForText('Version 1 by assistant');
  await page.clickButton('Forget this note');
  await ctx.host.assistant().call('notebook.edit', { noteID, body: 'Last frost late April.' });
  await page.refocus();
  await page.waitForText('Version 2 by assistant');
  await page.clickButton('Forget for good');

  const shown = await page.waitForText('It changed after you opened it, so nothing changed.');

  expect(shown).toInclude('Forget this note for good at version 1?');
});

test('it forgets a memory only at the version shown when the confirmation opened', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();
  const itemID = await ctx.rememberFact('Cycles to the allotment on Saturdays');

  await page.signIn();
  await page.view.navigate(`${ctx.host.url}/memory?query=allotment&item=${itemID}`);
  await page.waitForText('Cycles to the allotment on Saturdays');
  await page.clickButton('Forget');

  await ctx.host
    .assistant()
    .call('memory.edit', { item: itemID, version: 1, text: 'Cycles to the allotment on Sundays' });

  await page.refocus();
  await page.waitForText('Cycles to the allotment on Sundays');
  await page.clickButton('Forget for good');

  const shown = await page.waitForText('It changed after you opened it, so nothing changed.');

  expect(shown).toInclude('It applies to version 1.');
});

test('it reads the next memory item afresh after the owner forgot the one before', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();
  const first = await ctx.rememberFact('Cycles to the allotment on Saturdays');
  const second = await ctx.rememberFact('The allotment plot is number 14');

  await page.signIn();
  await page.view.navigate(`${ctx.host.url}/memory?query=allotment&item=${first}`);
  await page.clickButton('Forget');
  await page.clickButton('Forget for good');
  await page.waitForText('The item is forgotten.');
  await page.view.click(`a[href*="item=${second}"]`);

  const shown = await page.waitForText('The allotment plot is number 14\n');

  expect(shown).not.toInclude('The item is forgotten.');
});

test('it closes an open confirmation when the owner opens another memory item', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();
  const first = await ctx.rememberFact('Cycles to the allotment on Saturdays');
  const second = await ctx.rememberFact('The allotment plot is number 14');

  await page.signIn();
  await page.view.navigate(`${ctx.host.url}/memory?query=allotment&item=${first}`);
  await page.waitForText('Cycles to the allotment on Saturdays\n');
  await page.view.click(`a[href*="item=${second}"]`);
  await page.waitForText('The allotment plot is number 14\n');
  await page.clickButton('Forget');
  await page.waitForText('Forget this item for good?');
  await page.view.click(`a[href*="item=${first}"]`);
  await page.waitForText('Cycles to the allotment on Saturdays\n');

  const shown: unknown = await page.view.evaluate(
    'document.querySelector(\'[aria-label="Opened item"]\').innerText',
  );

  expect(shown).not.toInclude('Forget this item for good?');
});

test("it names the task on its held call's card, and lists the task with its state in Tasks", async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.host.assistant().call('tasks.start', {
    name: 'Seed list',
    brief: 'remember: the approval of the seed list',
    tools: ['memory_remember'],
  });

  await page.signIn();
  await page.view.click('a[href="/approvals"]');

  const card = await page.waitForText('The task “Seed list” asked for it.');

  await page.view.click('a[href="/tasks"]');
  await page.view.click('input[type=checkbox]');

  const listed = await page.waitForText('Seed list');

  expect({ card, listed }).toStrictEqual({
    card: expect.stringContaining('a memory with this word waits for the owner'),
    listed: expect.stringMatching(/Seed list\s*Started .+ · done/u),
  });
});

test('it cancels a reminder the owner confirms', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.host
    .assistant()
    .call('reminders.set', { text: 'Water the seedlings', dueAtMs: Date.now() + 86_400_000 });

  await page.signIn();
  await page.view.click('a[href="/reminders"]');
  await page.waitForText('Water the seedlings');
  await page.clickButton('Cancel');
  await page.clickButton('Cancel the reminder');

  const shown = await page.waitForText('No reminder waits.');

  expect(shown).not.toInclude('Water the seedlings');
});

test('it finds a memory, pins it and retires it at the version shown', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await ctx.host.assistant().call('memory.remember', {
    text: 'Cycles to the allotment on Saturdays',
    subject: 'owner',
    eventIDs: [],
    untilMs: null,
    isPinned: false,
    gist: 'Saturday allotment rides',
    topic: 'home/garden',
    triggers: [],
  });

  await page.signIn();
  await page.view.navigate(`${ctx.host.url}/memory?query=allotment`);
  await page.view.click('a[href*="item="]');
  await page.clickButton('Pin');
  await page.clickButton('Pin this item');
  await page.waitForText('Pinned');
  await page.clickButton('Retire');
  await page.clickButton('Retire this item');

  const shown = await page.waitForText('Restore');

  expect(shown).toInclude('Retired · Pinned');
});

test('it keeps an unsent message and the draft when the owner moves to another page and back', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.signIn();
  await page.setOffline(true);
  await page.send('Rhubarb wants shade');
  await page.waitForText('Rhubarb wants shade');
  await page.view.click('textarea');
  await page.view.type('Half a note on leeks');
  await page.view.click('a[href="/activity"]');
  await page.waitForText('Everything nixie recorded');
  await page.view.click('a[href="/"]');
  await page.waitForSelector('textarea');
  await page.setOffline(false);

  const shown = await page.waitForText('You wrote: Rhubarb wants shade', 30_000);
  const draft: unknown = await page.view.evaluate("document.querySelector('textarea').value");

  expect({ hasMessage: shown.includes('Rhubarb wants shade'), draft }).toStrictEqual({
    hasMessage: true,
    draft: 'Half a note on leeks',
  });
});

test('it clears the draft when the owner signs out', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.signIn();
  await page.view.click('textarea');
  await page.view.type('Half a note on leeks');
  await page.clickButton('Sign out');
  await page.signIn();

  const draft: unknown = await page.view.evaluate("document.querySelector('textarea').value");

  expect(draft).toBe('');
});

test('it stays signed in and shows a reply sent after nixie restarts under the open page', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.signIn();
  await page.send('Before the restart');
  await page.waitForText('You wrote: Before the restart');
  await ctx.host.restart();
  await page.send('After the restart');

  const shown = await page.waitForText('You wrote: After the restart', 30_000);

  expect(shown).toInclude('You wrote: Before the restart');
});

test('it shows the memory nixie kept in a turn under its reply, and undoes it', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.signIn();
  await page.send('remember: The spare key is under the blue pot');
  await page.waitForText('I will remember that.');
  await page.clickButton('View');
  await page.waitForText('Open in memory');
  await page.clickButton('Undo');

  const shown = await page.waitForText('Undone');
  const notices = await ctx.host.owner().call('memory.notices', { limit: 10 });

  invariant(notices.kind === 'done' && notices.value.kind === 'notices', 'no notices');

  expect({
    shown: shown.includes('Remembered 1 thing'),
    undo: notices.value.notices.map((notice) => notice.undo),
  }).toStrictEqual({ shown: true, undo: ['undone'] });
});

test('it retires a memory from its notice', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  await page.signIn();
  await page.send('remember: The allotment gate code is 4812');
  await page.waitForText('I will remember that.');
  await page.clickButton('View');
  await page.clickButton('Retire');
  await page.waitForText('Retired');

  const notices = await ctx.host.owner().call('memory.notices', { limit: 10 });

  invariant(notices.kind === 'done' && notices.value.kind === 'notices', 'no notices');

  expect(notices.value.notices.map((notice) => [notice.change, notice.state])).toStrictEqual([
    ['remembered', 'retired'],
  ]);
});

async function setupTest() {
  const host = await startWebProofHost({
    provider: buildSyntheticModel({ wordDelayMs: 5 }),
    webFolder: readWebClientBuild(),
    holdWord: 'approval',
    port: 0,
  });

  onTestFinished(async () => {
    await host.stop();
  });

  return {
    host,
    openPage: () => openBrowserPage(host.url, host.issueCode),
    writeNote: async (title: string): Promise<string> => {
      const written = await host.assistant().call('notebook.write', {
        title,
        body: `${title}, as nixie wrote them.`,
        tags: [],
        isPrivate: false,
      });

      invariant(written.kind === 'done', 'the synthetic note was refused');

      return written.value.noteID;
    },
    rememberFact: async (text: string): Promise<string> => {
      const remembered = await host.assistant().call('memory.remember', {
        text,
        subject: 'owner',
        eventIDs: [],
        untilMs: null,
        isPinned: false,
        gist: '',
        topic: 'home/garden',
        triggers: [],
      });

      invariant(
        remembered.kind === 'done' && remembered.value.kind === 'written',
        'the synthetic memory was refused',
      );

      return remembered.value.itemID;
    },
    signOutEveryDevice: async (): Promise<void> => {
      const owner = host.owner();

      const listed = await owner.call('devices.list', {});

      invariant(listed.kind === 'done', 'the devices did not list');

      await Promise.all(
        listed.value.map((session) =>
          owner.call('devices.sign-out', { sessionID: session.sessionID }),
        ),
      );
    },
  };
}
