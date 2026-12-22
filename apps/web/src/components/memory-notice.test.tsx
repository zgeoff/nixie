import { expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, delay, http } from 'msw';
import invariant from 'tiny-invariant';
import { createDeviceSession } from '../test-utils/create-device-session';
import { server } from '../test-utils/mocks/server';
import { store } from '../test-utils/mocks/store';
import { render } from '../test-utils/render';
import { setupBrowserTimeZone } from '../test-utils/setup-browser-time-zone';
import { Conversation } from './conversation';

async function setupTest() {
  await createDeviceSession();

  return { user: userEvent.setup() };
}

test('it undoes one item of a 3-item notice under the reply, and keeps the other 2', async () => {
  const ctx = await setupTest();

  const message = await store.records.create({
    kind: 'owner_message',
    message: { text: 'I run on Sundays, I keep a kettlebell, and I hate cilantro' },
  });

  await store.records.create({ kind: 'model.reply', message: { text: 'Noted, all three.' } });

  const runs = await store.memoryItems.create({
    shortID: 'r7k2pa',
    versions: [{ text: 'Runs on Sundays' }],
  });

  const bell = await store.memoryItems.create({
    shortID: 'b4n8wq',
    versions: [{ text: 'Owns a kettlebell' }],
  });

  const herb = await store.memoryItems.create({
    shortID: 'h2c5xe',
    versions: [{ text: 'Hates cilantro' }],
  });

  await store.memoryNotices.create({
    entries: [
      { itemID: runs.itemID, sequence: message.sequence + 1 },
      { itemID: bell.itemID, sequence: message.sequence + 2 },
      { itemID: herb.itemID, sequence: message.sequence + 3 },
    ],
    kind: 'turn',
    messageSequence: message.sequence,
    noticeKey: `turn/conversation/${String(message.sequence)}`,
  });

  const rendered = render(<Conversation thread="conversation" />);

  const notice = await rendered.findByRole('listitem', { name: 'Remembered 3 things' });

  await ctx.user.click(within(notice).getByRole('button', { name: 'View' }));

  const changes = within(notice).getByRole('list', { name: 'Memory changes' });
  const bellRow = within(changes).getByRole('listitem', { name: 'b4n8wq' });
  const runsRow = within(changes).getByRole('listitem', { name: 'r7k2pa' });
  const herbRow = within(changes).getByRole('listitem', { name: 'h2c5xe' });

  await ctx.user.click(within(bellRow).getByRole('button', { name: 'Undo' }));

  await within(bellRow).findByText('Undone');

  await ctx.user.click(within(runsRow).getByRole('button', { name: 'Keep' }));

  await within(runsRow).findByText('Kept');

  await ctx.user.click(within(herbRow).getByRole('button', { name: 'Keep' }));

  await within(herbRow).findByText('Kept');

  const stored = store.memoryItems.all();

  expect(stored.find((item) => item.itemID === bell.itemID)).toMatchObject({
    state: 'retired',
    versions: [{ change: 'created' }, { change: 'undone', origin: 'owner', state: 'retired' }],
  });

  expect(stored.find((item) => item.itemID === runs.itemID)).toMatchObject({
    state: 'active',
    versions: [{ change: 'created' }],
  });

  expect(stored.find((item) => item.itemID === herb.itemID)).toMatchObject({
    state: 'active',
    versions: [{ change: 'created' }],
  });
});

test("it places a turn's notice under the turn's reply", async () => {
  await setupTest();

  const message = await store.records.create({
    kind: 'owner_message',
    message: { text: 'I run on Sundays' },
  });

  await store.records.create({ kind: 'model.reply', message: { text: 'Noted.' } });
  await store.records.create({ kind: 'owner_message', message: { text: 'What next?' } });

  const runs = await store.memoryItems.create({ versions: [{ text: 'Runs on Sundays' }] });

  await store.memoryNotices.create({
    entries: [{ itemID: runs.itemID, sequence: message.sequence + 1 }],
    kind: 'turn',
    messageSequence: message.sequence,
    noticeKey: `turn/conversation/${String(message.sequence)}`,
  });

  const rendered = render(<Conversation thread="conversation" />);

  await rendered.findByRole('listitem', { name: 'Remembered 1 thing' });

  expect(rendered.getByRole('list', { name: 'Conversation' })).toHaveTextContent(
    /You I run on Sundays.*nixie Noted\..*Remembered 1 thing · View.*You What next\?/u,
  );
});

test('it follows a notice that loads after the conversation to the end of the view', async () => {
  await setupTest();

  server.use(
    http.post('*/rpc/memory/listNotices', async () => {
      await delay(500);
    }),
  );

  const message = await store.records.create({
    kind: 'owner_message',
    message: { text: 'I run on Sundays' },
  });

  await store.records.create({ kind: 'model.reply', message: { text: 'Noted.' } });

  const runs = await store.memoryItems.create({ versions: [{ text: 'Runs on Sundays' }] });

  await store.memoryNotices.create({
    entries: [{ itemID: runs.itemID, sequence: message.sequence + 1 }],
    kind: 'turn',
    messageSequence: message.sequence,
    noticeKey: `turn/conversation/${String(message.sequence)}`,
  });

  const rendered = render(<Conversation thread="conversation" />);

  const list = await rendered.findByRole('list', { name: 'Conversation' });

  const scroller = list.parentElement;

  invariant(scroller);

  // happy-dom lays nothing out, so fixed sizes stand in for the browser's layout.
  Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 400 });
  Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 1000 });

  scroller.scrollTop = 600;

  fireEvent.scroll(scroller);
  Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 1200 });

  await rendered.findByRole('listitem', { name: 'Remembered 1 thing' });

  expect(scroller.scrollTop).toBe(1200);
});

test('it says so when the notices fail to load, and loads them again when you try again', async () => {
  const ctx = await setupTest();

  server.use(
    http.post('*/rpc/memory/listNotices', () => new HttpResponse(null, { status: 503 }), {
      once: true,
    }),
  );

  const message = await store.records.create({
    kind: 'owner_message',
    message: { text: 'I run on Sundays' },
  });

  await store.records.create({ kind: 'model.reply', message: { text: 'Noted.' } });

  const runs = await store.memoryItems.create({ versions: [{ text: 'Runs on Sundays' }] });

  await store.memoryNotices.create({
    entries: [{ itemID: runs.itemID, sequence: message.sequence + 1 }],
    kind: 'turn',
    messageSequence: message.sequence,
    noticeKey: `turn/conversation/${String(message.sequence)}`,
  });

  const rendered = render(<Conversation thread="conversation" />);

  const failure = await rendered.findByText('Memory notices did not load.');

  await ctx.user.click(within(failure).getByRole('button', { name: 'Try again' }));

  const notice = await rendered.findByRole('listitem', { name: 'Remembered 1 thing' });

  expect(notice).toHaveTextContent('Remembered 1 thing · View');
  expect(rendered.queryByText('Memory notices did not load.')).toBeNull();
});

test('it refuses an undo of an item that changed after the notice loaded, and changes nothing', async () => {
  const ctx = await setupTest();

  const message = await store.records.create({
    kind: 'owner_message',
    message: { text: 'I run on Sundays' },
  });

  await store.records.create({ kind: 'model.reply', message: { text: 'Noted.' } });

  const runs = await store.memoryItems.create({
    shortID: 'r7k2pa',
    versions: [{ text: 'Runs on Sundays' }],
  });

  await store.memoryNotices.create({
    entries: [{ itemID: runs.itemID, sequence: message.sequence + 1 }],
    kind: 'turn',
    messageSequence: message.sequence,
    noticeKey: `turn/conversation/${String(message.sequence)}`,
  });

  const rendered = render(<Conversation thread="conversation" />);

  const notice = await rendered.findByRole('listitem', { name: 'Remembered 1 thing' });

  await ctx.user.click(within(notice).getByRole('button', { name: 'View' }));

  await store.memoryItems.update((query) => query.where({ itemID: runs.itemID }), {
    data(draft) {
      const [first] = draft.versions;

      invariant(first);

      draft.versions.push({ ...first, change: 'edited', text: 'Runs on Saturdays' });
    },
  });

  await ctx.user.click(within(notice).getByRole('button', { name: 'Undo' }));

  const alert = await within(notice).findByRole('alert');

  expect(alert).toHaveTextContent('Nothing changed: this item changed after the notice.');

  expect(
    store.memoryItems.findFirst((query) => query.where({ itemID: runs.itemID }))?.versions,
  ).toMatchObject([{ change: 'created' }, { change: 'edited' }]);
});

test('it refuses an undo whose earlier version was removed with a message it quoted, and changes nothing', async () => {
  const ctx = await setupTest();

  const message = await store.records.create({
    kind: 'owner_message',
    message: { text: 'I swim on Tuesdays' },
  });

  await store.records.create({ kind: 'model.reply', message: { text: 'Noted.' } });

  const swims = await store.memoryItems.create({
    shortID: 'q4m8tz',
    versions: [
      { isRemoved: true, text: 'Swims on Tuesdays' },
      { change: 'edited', text: 'Swims on Thursdays' },
    ],
  });

  await store.memoryNotices.create({
    entries: [
      { change: 'edited', itemID: swims.itemID, sequence: message.sequence + 1, version: 2 },
    ],
    kind: 'turn',
    messageSequence: message.sequence,
    noticeKey: `turn/conversation/${String(message.sequence)}`,
  });

  const rendered = render(<Conversation thread="conversation" />);

  const notice = await rendered.findByRole('listitem', { name: 'Remembered 1 thing' });

  await ctx.user.click(within(notice).getByRole('button', { name: 'View' }));
  await ctx.user.click(within(notice).getByRole('button', { name: 'Undo' }));

  const alert = await within(notice).findByRole('alert');

  expect(alert).toHaveTextContent(
    'Nothing changed: the earlier version was removed with a message it quoted.',
  );

  expect(
    store.memoryItems.findFirst((query) => query.where({ itemID: swims.itemID }))?.versions,
  ).toHaveLength(2);
});

test('it retires an item in one tap from the notice', async () => {
  const ctx = await setupTest();

  const message = await store.records.create({
    kind: 'owner_message',
    message: { text: 'I run on Sundays' },
  });

  await store.records.create({ kind: 'model.reply', message: { text: 'Noted.' } });

  const runs = await store.memoryItems.create({ versions: [{ text: 'Runs on Sundays' }] });

  await store.memoryNotices.create({
    entries: [{ itemID: runs.itemID, sequence: message.sequence + 1 }],
    kind: 'turn',
    messageSequence: message.sequence,
    noticeKey: `turn/conversation/${String(message.sequence)}`,
  });

  const rendered = render(<Conversation thread="conversation" />);

  const notice = await rendered.findByRole('listitem', { name: 'Remembered 1 thing' });

  await ctx.user.click(within(notice).getByRole('button', { name: 'View' }));
  await ctx.user.click(within(notice).getByRole('button', { name: 'Retire' }));

  await within(notice).findByText('Retired');

  expect(
    store.memoryItems.findFirst((query) => query.where({ itemID: runs.itemID })),
  ).toMatchObject({
    state: 'retired',
    versions: [{ change: 'created' }, { change: 'retired', origin: 'owner', state: 'retired' }],
  });
});

test('it keeps an item in one tap from the notice, and changes nothing', async () => {
  const ctx = await setupTest();

  const message = await store.records.create({
    kind: 'owner_message',
    message: { text: 'I run on Sundays' },
  });

  await store.records.create({ kind: 'model.reply', message: { text: 'Noted.' } });

  const runs = await store.memoryItems.create({ versions: [{ text: 'Runs on Sundays' }] });

  await store.memoryNotices.create({
    entries: [{ itemID: runs.itemID, sequence: message.sequence + 1 }],
    kind: 'turn',
    messageSequence: message.sequence,
    noticeKey: `turn/conversation/${String(message.sequence)}`,
  });

  const rendered = render(<Conversation thread="conversation" />);

  const notice = await rendered.findByRole('listitem', { name: 'Remembered 1 thing' });

  await ctx.user.click(within(notice).getByRole('button', { name: 'View' }));
  await ctx.user.click(within(notice).getByRole('button', { name: 'Keep' }));

  await within(notice).findByText('Kept');

  expect(
    store.memoryItems.findFirst((query) => query.where({ itemID: runs.itemID }))?.versions,
  ).toHaveLength(1);
});

test('it links each item to the memory view', async () => {
  const ctx = await setupTest();

  const message = await store.records.create({
    kind: 'owner_message',
    message: { text: 'I run on Sundays' },
  });

  await store.records.create({ kind: 'model.reply', message: { text: 'Noted.' } });

  const runs = await store.memoryItems.create({ versions: [{ text: 'Runs on Sundays' }] });

  await store.memoryNotices.create({
    entries: [{ itemID: runs.itemID, sequence: message.sequence + 1 }],
    kind: 'turn',
    messageSequence: message.sequence,
    noticeKey: `turn/conversation/${String(message.sequence)}`,
  });

  const rendered = render(<Conversation thread="conversation" />);

  const notice = await rendered.findByRole('listitem', { name: 'Remembered 1 thing' });

  await ctx.user.click(within(notice).getByRole('button', { name: 'View' }));

  expect(within(notice).getByRole('link', { name: 'Open in memory' })).toHaveAttribute(
    'href',
    `/memory?item=${runs.itemID}`,
  );
});

test('it shows the end date of an item in the notice, in your time zone', async () => {
  const ctx = await setupTest();

  setupBrowserTimeZone('Europe/London');

  const message = await store.records.create({
    kind: 'owner_message',
    message: { text: "I'm in Lisbon this week" },
  });

  await store.records.create({ kind: 'model.reply', message: { text: 'Enjoy Lisbon.' } });

  const trip = await store.memoryItems.create({
    until: new Date('2026-10-25T23:59:59Z'),
    versions: [{ text: 'Is in Lisbon this week' }],
  });

  await store.memoryNotices.create({
    entries: [{ itemID: trip.itemID, sequence: message.sequence + 1 }],
    kind: 'turn',
    messageSequence: message.sequence,
    noticeKey: `turn/conversation/${String(message.sequence)}`,
  });

  const rendered = render(<Conversation thread="conversation" />);

  const notice = await rendered.findByRole('listitem', { name: 'Remembered 1 thing' });

  await ctx.user.click(within(notice).getByRole('button', { name: 'View' }));

  expect(within(notice).getByRole('listitem', { name: trip.shortID })).toHaveTextContent(
    'Is in Lisbon this weekLasts until Oct 25, 2026',
  );
});

test("it shows a run's writes as a notice after the reply they followed", async () => {
  await setupTest();

  const message = await store.records.create({
    kind: 'owner_message',
    message: { text: 'I run on Sundays' },
  });

  await store.records.create({ kind: 'model.reply', message: { text: 'Noted.' } });

  const runs = await store.memoryItems.create({ versions: [{ text: 'Runs on Sundays' }] });

  await store.memoryNotices.create({
    entries: [{ itemID: runs.itemID, sequence: message.sequence + 2 }],
    kind: 'run',
  });

  const rendered = render(<Conversation thread="conversation" />);

  await rendered.findByRole('listitem', { name: 'Remembered 1 thing' });

  expect(rendered.getByRole('list', { name: 'Conversation' })).toHaveTextContent(
    /nixie Noted\..*Remembered 1 thing · View$/u,
  );
});

test('it sends a proposal in a notice to the proposals page', async () => {
  const ctx = await setupTest();

  const message = await store.records.create({
    kind: 'owner_message',
    message: { text: 'I might like jazz' },
  });

  await store.records.create({ kind: 'model.reply', message: { text: 'I will ask first.' } });

  await store.memoryNotices.create({
    entries: [
      {
        change: 'proposed',
        itemID: 'b0f1c2d3-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
        proposalID: 'proposal-a',
        sequence: message.sequence + 1,
        version: null,
      },
    ],
    kind: 'turn',
    messageSequence: message.sequence,
    noticeKey: `turn/conversation/${String(message.sequence)}`,
  });

  const rendered = render(<Conversation thread="conversation" />);

  const notice = await rendered.findByRole('listitem', { name: 'Proposed 1 thing' });

  await ctx.user.click(within(notice).getByRole('button', { name: 'View' }));

  expect(within(notice).getByRole('link', { name: 'Review' })).toHaveAttribute(
    'href',
    '/proposals',
  );
});

test('it shows a pin and a label edit in a notice with a link and no controls', async () => {
  const ctx = await setupTest();

  const message = await store.records.create({
    kind: 'owner_message',
    message: { text: 'Tidy up my running notes' },
  });

  await store.records.create({ kind: 'model.reply', message: { text: 'Tidied.' } });

  const pinned = await store.memoryItems.create({
    shortID: 'p6m3dz',
    versions: [{ text: 'Runs on Sundays' }],
  });

  const labelled = await store.memoryItems.create({
    shortID: 'l9t4vy',
    versions: [{ text: 'Owns a kettlebell' }],
  });

  await store.memoryNotices.create({
    entries: [
      { change: 'pinned', itemID: pinned.itemID, sequence: message.sequence + 1, version: null },
      {
        change: 'labelled',
        itemID: labelled.itemID,
        sequence: message.sequence + 2,
        version: null,
      },
    ],
    kind: 'turn',
    messageSequence: message.sequence,
    noticeKey: `turn/conversation/${String(message.sequence)}`,
  });

  const rendered = render(<Conversation thread="conversation" />);

  const notice = await rendered.findByRole('listitem', { name: 'Updated 2 things' });

  await ctx.user.click(within(notice).getByRole('button', { name: 'View' }));

  const pinnedRow = within(notice).getByRole('listitem', { name: 'p6m3dz' });
  const labelledRow = within(notice).getByRole('listitem', { name: 'l9t4vy' });

  expect(within(pinnedRow).getByText('Pinned')).toBeVisible();
  expect(within(labelledRow).getByText('Labels changed')).toBeVisible();
  expect(within(notice).queryByRole('button', { name: 'Undo' })).toBeNull();
  expect(within(pinnedRow).getByRole('link', { name: 'Open in memory' })).toBeVisible();
});
