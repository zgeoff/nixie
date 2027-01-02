import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { render } from '../../system/test-utils/render.tsx';
import { conversationModule } from './conversation-module.tsx';
import { MessageItem } from './message-item.tsx';
import { scheduledThreadsModule } from './schedule/scheduled-threads-module.ts';
import { threadsModule } from './threads/threads-module.tsx';
import { toThreadMessage } from './threads/to-thread-message.ts';

test('it shows the last error in a message about a failure without the marks for the model', () => {
  const stub = buildStubNixie({});

  const rendered = render(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-1',
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'threads' },
        state: 'present',
        text: 'The thread "Compare kettles" failed and did no more work.\n\nThe last error:\n<tool-result source="untrusted" fence="3f9a51c07be2">\nthe kettle model refused it\n</tool-result fence="3f9a51c07be2">',
      }}
      onForgotten={() => {}}
    />,
    { nixie: stub.nixie },
  );

  const error = rendered.getByText(/The last error:/u);

  expect(error.textContent).toBe(
    'The thread "Compare kettles" failed and did no more work.\n\nThe last error:\nthe kettle model refused it',
  );
});

test("it shows a trigger's note as plain text, with its time and its words on lines of their own", () => {
  const stub = buildStubNixie({});

  const text =
    'It is Tue 9 Mar, 03:00, Lisbon.\nThe note on this trigger: Call the dentist about the **crown**.';

  const rendered = render(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-1',
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'conversation' },
        state: 'present',
        text,
      }}
      onForgotten={() => {}}
    />,
    { nixie: stub.nixie },
  );

  expect(rendered.getByText(/^It is Tue/u).textContent).toBe(text);
});

test('it keeps an opening message with its author and links to its schedule and source thread', async () => {
  const message = toThreadMessage(
    {
      atMs: 1_800_000_000_000,
      messageID: 'opening-1',
      author: { kind: 'agent', agentID: 'agent-1' },
      originThreadID: 'conversation',
      scheduleID: 'sch_reef',
      replyTo: null,
      recipientMembershipIDs: ['membership-1'],
      turnID: null,
      sourceMessageID: null,
      text: 'Check the reef survey.',
    },
    'actor-you',
    new Map([['agent-1', 'Finch']]),
  );

  const rendered = renderWithRouter(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={message}
      onForgotten={() => {}}
    />,
    { nixie: buildStubNixie({}).nixie, modules: [threadsModule, scheduledThreadsModule] },
  );

  const source = await rendered.findByRole('link', { name: 'Conversation' });

  const schedule = rendered.getByRole('link', { name: 'Schedule' });

  expect({
    source: source.getAttribute('href'),
    schedule: schedule.getAttribute('href'),
    words: rendered.getByRole('listitem').textContent,
  }).toStrictEqual({
    source: '/',
    schedule: '/threads/scheduled?schedule=sch_reef',
    words: expect.stringMatching(/^Finch.*Check the reef survey\./u),
  });
});

test('it links a reply to the message it answers, which may not have loaded yet', async () => {
  const rendered = renderWithRouter(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-9',
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'assistant' },
        replyTo: 'msg-1',
        state: 'present',
        text: 'The reef is clear.',
      }}
      onForgotten={() => {}}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  const link = await rendered.findByRole('link', { name: 'In reply' });

  expect(link).toHaveAttribute('href', '/?message=msg-1#message-msg-1');
});

test.each(['mail', 'google', 'texts', 'coding', 'mcp', 'beehive'])(
  'it shows the words of a message from %s as they came',
  (sender) => {
    const stub = buildStubNixie({});
    const text = 'Your code is 12*34*56.\nSign in at [bank.example](http://other.example/x).';

    const rendered = render(
      <MessageItem
        actors={{ youID: 'actor-you', labels: new Map() }}
        message={{
          messageID: 'msg-1',
          atMs: 1_800_000_000_000,
          author: { kind: 'sender', sender },
          state: 'present',
          text,
        }}
        onForgotten={() => {}}
      />,
      { nixie: stub.nixie },
    );

    expect(rendered.getByText(/^Your code/u).textContent).toBe(text);
    expect(rendered.queryByRole('link')).toBeNull();
  },
);

test('it shows a message of a feature in the words that the feature has for you', () => {
  const stub = buildStubNixie({});

  const modules = [
    {
      name: 'beehive',
      describeMessage: (text: string) =>
        text === 'hive hve_1 is full' ? 'The hive is full.' : null,
    },
  ];

  const rendered = render(
    <ul>
      {['hive hve_1 is full', 'hive hve_2 is quiet'].map((text, index) => (
        <MessageItem
          actors={{ youID: 'actor-you', labels: new Map() }}
          key={text}
          message={{
            messageID: `msg-${String(index)}`,
            atMs: 1_800_000_000_000,
            author: { kind: 'sender', sender: 'beehive' },
            state: 'present',
            text,
          }}
          onForgotten={() => {}}
        />
      ))}
    </ul>,
    { nixie: stub.nixie, modules },
  );

  expect(rendered.getByText('The hive is full.')).toBeVisible();
  expect(rendered.queryByText('hive hve_1 is full')).toBeNull();
  expect(rendered.getByText('hive hve_2 is quiet')).toBeVisible();
});

test.each([
  { name: 'a reply of the assistant', author: { kind: 'sender', sender: 'assistant' } },
  {
    name: 'what another thread said',
    author: { kind: 'sender', sender: 'agent', threadID: 'thread-1' },
  },
] as const)('it formats the words of $name', async (row) => {
  const stub = buildStubNixie({});

  const rendered = renderWithRouter(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-1',
        atMs: 1_800_000_000_000,
        author: row.author,
        state: 'present',
        text: 'The beds are **dry**.',
      }}
      onForgotten={() => {}}
    />,
    { nixie: stub.nixie },
  );

  const word = await rendered.findByText('dry');

  expect(word.tagName).toBe('STRONG');
});

test("it shows a provider's words in another thread's message as they came", async () => {
  const stub = buildStubNixie({});

  const rendered = renderWithRouter(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-1',
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'agent', threadID: 'thread-1' },
        state: 'present',
        text: 'The last error:\n<tool-result source="untrusted" fence="3f9a51c07be2">\nlimit 12*34*56\n</tool-result fence="3f9a51c07be2">',
      }}
      onForgotten={() => {}}
    />,
    { nixie: stub.nixie },
  );

  const words = await rendered.findByText(/^The last error/u);

  expect(words.textContent).toBe('The last error:\nlimit 12*34*56');
});

test('it shows what a page on a wall screen sent without the marks for the model', () => {
  const stub = buildStubNixie({});

  const rendered = render(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map([['actor-screen', 'a wall screen']]) }}
      message={{
        messageID: 'msg-1',
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'actor-screen' },
        state: 'present',
        text: 'The page Harbour sent <tool-result source="untrusted" fence="3f9a51c07be2">\nrefresh\n</tool-result fence="3f9a51c07be2">.',
      }}
      onForgotten={() => {}}
    />,
    { nixie: stub.nixie },
  );

  expect(rendered.getByText(/^The page/u).textContent).toBe('The page Harbour sent refresh.');
});

test('it puts the message actions after the file and its caption', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});

  const rendered = render(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-1',
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'assistant' },
        state: 'present',
        text: 'The bed plan.',
        files: ['file-1'],
      }}
      onForgotten={() => {}}
    />,
    { nixie: stub.nixie, modules: [{ name: 'files', FileView: () => <p>plan.png</p> }] },
  );

  await user.click(rendered.getByRole('button', { name: 'Message actions' }));

  expect(rendered.getByRole('listitem')).toHaveTextContent(/plan\.png\s*The bed plan\..*Forget$/u);
});

test('it shows the caption of a file that nixie sent as plain text, with its line breaks', () => {
  const stub = buildStubNixie({});
  const text = 'Plant 2*3*4 beans.\nWater them on Monday.';

  const rendered = render(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-1',
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'assistant' },
        state: 'present',
        text,
        files: ['file-1'],
      }}
      onForgotten={() => {}}
    />,
    { nixie: stub.nixie, modules: [{ name: 'files', FileView: () => <p>plan.png</p> }] },
  );

  const caption = rendered.getByText(/^Plant/u);

  expect({
    text: caption.textContent,
    keepsLines: caption.classList.contains('white-space_pre-wrap'),
  }).toStrictEqual({ text, keepsLines: true });
});

test("it puts your message's forget above its files, which can grow as they load", async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});

  const rendered = render(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-1',
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'actor-you' },
        state: 'present',
        text: 'The bed plan.',
        files: ['file-1'],
      }}
      onForgotten={() => {}}
    />,
    { nixie: stub.nixie, modules: [{ name: 'files', FileView: () => <p>plan.png</p> }] },
  );

  await user.click(rendered.getByRole('button', { name: 'Message actions' }));

  expect(rendered.getByRole('listitem')).toHaveTextContent(/The bed plan\..*plan\.png.*Forget$/u);
});

test('it renders your own Markdown and lets you read the original exactly as sent', async () => {
  const user = userEvent.setup();
  const text = '**Paper**\nUse `linen` today.\n\n> Send two copies.';

  const rendered = render(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'print-1',
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'actor-you' },
        state: 'present',
        text,
      }}
      onForgotten={() => {}}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.getByText('Paper').tagName).toBe('STRONG');
  expect(rendered.getByText('linen').tagName).toBe('CODE');

  await user.click(rendered.getByRole('button', { name: 'Message actions' }));
  await user.click(rendered.getByRole('menuitem', { name: 'Show original' }));

  expect(rendered.getByText(text, { normalizer: (value) => value })).toBeVisible();

  await user.click(rendered.getByRole('button', { name: 'Message actions' }));
  await user.click(rendered.getByRole('menuitem', { name: 'Show formatted' }));

  expect(rendered.getByText('Paper').tagName).toBe('STRONG');
});

test('it keeps the time beside the menu and returns focus to the dots on Escape', async () => {
  const user = userEvent.setup();
  const atMs = 1_800_000_000_000;

  const rendered = render(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-2',
        atMs,
        author: { kind: 'actor', actorID: 'actor-you' },
        state: 'present',
        text: 'The garden gate is open.',
      }}
      onForgotten={() => {}}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  const actions = rendered.getByRole('button', { name: 'Message actions' });
  const before = rendered.queryByRole('menu');
  const time = rendered.getByRole('time');

  expect(time).toHaveAttribute('datetime', new Date(atMs).toISOString());
  expect(time).toBeVisible();
  expect(actions).toHaveAttribute('aria-haspopup', 'menu');

  await user.tab();
  await user.keyboard('{ArrowDown}');

  const menu = rendered.getByRole('menu', { name: 'Message actions' });

  expect(menu).not.toContainElement(time);
  expect(rendered.getByRole('menuitem', { name: 'Show original' })).toHaveFocus();

  await user.keyboard('{ArrowDown}');

  expect(rendered.getByRole('menuitem', { name: 'Forget' })).toHaveFocus();

  await user.keyboard('{Escape}');

  expect(before).toBeNull();
  expect(actions).toHaveFocus();
  expect(actions).toHaveAttribute('aria-expanded', 'false');
  expect(rendered.queryByRole('menu')).toBeNull();
});

test('it puts Keep first in a separate dialog and cancels back to the same message', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});

  const rendered = render(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-7',
        atMs: 1_800_000_000_000,
        author: { kind: 'actor', actorID: 'actor-you' },
        state: 'present',
        text: 'The workshop opens on Monday.',
      }}
      onForgotten={() => {}}
    />,
    { nixie: stub.nixie },
  );

  const actions = rendered.getByRole('button', { name: 'Message actions' });

  await user.click(actions);
  await user.keyboard('{End}{Enter}');

  const dialog = rendered.getByRole('dialog', { name: 'Forget this message?' });

  expect(dialog).toHaveAttribute('open');
  expect(rendered.getByRole('button', { name: 'Keep' })).toHaveFocus();
  expect(rendered.queryByRole('menu')).toBeNull();
  expect(dialog).toHaveTextContent('Other records and past conversations stay.');

  await user.keyboard('{Escape}');

  expect(actions).toHaveFocus();
  expect(rendered.queryByRole('dialog')).toBeNull();
  expect(stub.calls.filter((call) => call.clientActionID !== undefined)).toHaveLength(0);
});

test.each([
  { late: 'agent.transcript', isOff: false },
  { late: 'conversation.read-thread', isOff: true },
] as const)('it keeps Forget off only while the messages may be old: $late', async (row) => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});

  const rendered = render(
    <CatchUpContext value={{ late: [row.late], addWait: () => () => {}, isWaiting: true }}>
      <MessageItem
        actors={{ youID: 'actor-you', labels: new Map() }}
        message={{
          messageID: 'msg-1',
          atMs: 1_800_000_000_000,
          author: { kind: 'sender', sender: 'assistant' },
          state: 'present',
          text: 'The bed plan.',
        }}
        onForgotten={() => {}}
      />
    </CatchUpContext>,
    { nixie: stub.nixie },
  );

  await user.click(rendered.getByRole('button', { name: 'Message actions' }));

  expect(rendered.getByRole('menuitem', { name: 'Forget' }).hasAttribute('disabled')).toBe(
    row.isOff,
  );
});

test('it forgets only the selected message', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.forget': { kind: 'forgotten' },
    'files.list': { files: [], next: null },
  });

  const rendered = render(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-1',
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'assistant' },
        state: 'present',
        text: 'The bed plan.',
      }}
      onForgotten={() => {}}
    />,
    { nixie: stub.nixie, modules: [conversationModule] },
  );

  await user.click(rendered.getByRole('button', { name: 'Message actions' }));
  await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));
  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  expect(stub.calls.filter((call) => call.clientActionID !== undefined)).toMatchObject([
    { operation: 'conversation.forget', input: { messageID: 'msg-1' } },
  ]);
});

test('it warns of older backups once a message is forgotten, and not before', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.forget': { kind: 'forgotten' },
    'files.list': { files: [], next: null },
  });

  const rendered = render(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-1',
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'assistant' },
        state: 'present',
        text: 'The bed plan.',
      }}
      onForgotten={() => {}}
    />,
    {
      nixie: stub.nixie,
      modules: [conversationModule],
    },
  );

  await user.click(rendered.getByRole('button', { name: 'Message actions' }));
  await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));

  expect(rendered.getByRole('dialog', { name: 'Forget this reply?' })).toBeVisible();

  const early = rendered.queryByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  const line = await rendered.findByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  expect(early).toBeNull();
  expect(line).toBeInTheDocument();
});

test('it draws a fresh start as a line that a link can open, with its time and no speaker or Forget button', () => {
  const stub = buildStubNixie({});
  const atMs = 1_800_000_000_000;

  const rendered = render(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-1',
        atMs,
        author: { kind: 'sender', sender: 'conversation' },
        state: 'fresh-start',
      }}
      onForgotten={() => {}}
    />,
    { nixie: stub.nixie },
  );

  const time = new Date(atMs).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  expect({
    anchor: rendered.getByRole('listitem').id,
    item: rendered.getByRole('listitem').textContent,
    line: rendered.getByRole('note').textContent,
    buttons: rendered.queryAllByRole('button'),
  }).toStrictEqual({
    anchor: 'message-msg-1',
    item: `Started fresh at ${time}`,
    line: `Started fresh at ${time}`,
    buttons: [],
  });
});

test('it links a message from another thread to the page of that thread', async () => {
  const stub = buildStubNixie({});

  const rendered = renderWithRouter(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-1',
        atMs: 1200,
        author: { kind: 'sender', sender: 'garden', threadID: 'garden/bed-1' },
        state: 'present',
        text: 'The bed missed its rain.',
      }}
      onForgotten={() => {}}
    />,
    {
      nixie: stub.nixie,
      modules: [
        {
          name: 'garden',
          describeThread: (thread) =>
            Promise.resolve({
              label: `the bed of ${thread.threadID}`,
              to: '/beds/bed-1',
              hash: `at-${String(thread.atMs)}`,
            }),
        },
        { name: 'shed', describeThread: () => Promise.resolve(null) },
      ],
    },
  );

  const link = await rendered.findByRole('link');

  expect({
    text: link.textContent,
    to: link.getAttribute('href'),
    words: rendered.queryByText('The bed missed its rain.')?.textContent,
  }).toStrictEqual({
    text: 'the bed of garden/bed-1',
    to: '/beds/bed-1#at-1200',
    words: 'The bed missed its rain.',
  });
});

test('it links a report to the page that its module gives for what it reports on', async () => {
  const stub = buildStubNixie({});

  const rendered = renderWithRouter(
    <MessageItem
      actors={{ youID: 'actor-you', labels: new Map() }}
      message={{
        messageID: 'msg-1',
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'calls' },
        state: 'present',
        text: 'Summary of the call.',
        about: { type: 'calls.call', id: 'call-1' },
      }}
      onForgotten={() => {}}
    />,
    {
      nixie: stub.nixie,
      modules: [
        {
          name: 'calls',
          subjects: { types: ['calls.call'], name: () => Promise.resolve('a call') },
          linkSubject: (id) => ({ to: `/call-transcript/${id}`, label: 'Transcript' }),
        },
      ],
    },
  );

  const link = await rendered.findByRole('link', { name: 'Transcript' });

  expect(link.getAttribute('href')).toBe('/call-transcript/call-1');
});
