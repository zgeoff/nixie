import { expect, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import type { WebModule } from '../modules/types.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import type { TimelineMessage } from './types.ts';
import { useThreadNotes } from './use-thread-notes.tsx';

interface TimelineProps {
  readonly threadID: string;
}

function setupTest() {
  const messages: readonly TimelineMessage[] = [
    { messageID: 'brief', atMs: 1000, place: 'opens-turn' },
    { messageID: 'reply', atMs: 3000, place: 'in-turn' },
    { messageID: 'question', atMs: 5000, place: 'opens-turn' },
  ];

  const Timeline = (props: TimelineProps): ReactNode => {
    const notes = useThreadNotes({ threadID: props.threadID, inboxIDs: [] }, messages);

    return (
      <ol>
        {messages.map((message) => (
          <li aria-label={message.messageID} key={message.messageID}>
            {notes.renderAfter(message.messageID)}
          </li>
        ))}
        {notes.isFailed ? (
          <button onClick={notes.retry} type="button">
            Load them again
          </button>
        ) : null}
      </ol>
    );
  };

  return {
    renderTimeline: (threadID: string, modules: readonly WebModule<string>[]) =>
      render(<Timeline threadID={threadID} />, { nixie: buildStubNixie({}).nixie, modules }),
  };
}

test("it shows each module's notes of a thread at the end of the turn they came in", () => {
  const ctx = setupTest();

  const rendered = ctx.renderTimeline('orchard', [
    {
      name: 'moments',
      useTimelineNotes: (thread) => ({
        notes: thread.threadID === 'orchard' ? [{ key: 'm1', atMs: 2000 }] : [],
        isFailed: false,
        retry: () => {},
        render: (notes) => <p>Kept {notes.map((note) => note.key).join(' ')}.</p>,
      }),
    },
    {
      name: 'notebook',
      useTimelineNotes: () => ({
        notes: [
          { key: 'n2', atMs: 6000 },
          { key: 'n1', atMs: 2500 },
        ],
        isFailed: false,
        retry: () => {},
        render: (notes) => <p>Wrote {notes.map((note) => note.key).join(' ')}.</p>,
      }),
    },
  ]);

  expect(rendered.getAllByRole('listitem').map((item) => item.textContent)).toStrictEqual([
    '',
    'Kept m1.Wrote n1.',
    'Wrote n2.',
  ]);
});

test('it tells each module when the oldest message shown came', () => {
  const ctx = setupTest();

  const rendered = ctx.renderTimeline('conversation', [
    {
      name: 'moments',
      useTimelineNotes: (_thread, sinceMs) => ({
        notes: [{ key: 'm1', atMs: 2000 }],
        isFailed: false,
        retry: () => {},
        render: () => <p>Since {sinceMs}</p>,
      }),
    },
  ]);

  expect(rendered.getByText('Since 1000')).toBeVisible();
});

test('it says when the notes of one module did not load, and reads that one alone again', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();
  const retried: string[] = [];

  const rendered = ctx.renderTimeline(
    'conversation',
    [
      { name: 'moments', isFailed: true },
      { name: 'notebook', isFailed: false },
    ].map((module) => ({
      name: module.name,
      useTimelineNotes: () => ({
        notes: [],
        isFailed: module.isFailed,
        retry: () => {
          retried.push(module.name);
        },
        render: () => null,
      }),
    })),
  );

  await user.click(rendered.getByRole('button', { name: 'Load them again' }));

  expect(retried).toStrictEqual(['moments']);
});
