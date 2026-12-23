import { expect, test } from 'bun:test';
import { renderHook } from '@testing-library/react';
import type { UnsentEntry } from '../../system/unsent/types.ts';
import { buildMockMessage } from './test-utils/build-mock-message.ts';
import { buildMockUnsentEntry } from './test-utils/build-mock-unsent-entry.ts';
import type { ConversationView } from './use-conversation.ts';
import { useUnshownEntries } from './use-unshown-entries.ts';

type Shown = Pick<ConversationView, 'status' | 'messages' | 'hasEarlier'>;

interface PageProps {
  readonly entries: readonly UnsentEntry[];
  readonly shown: Shown;
}

function setupTest() {
  return {
    openPage: (entries: readonly UnsentEntry[], shown: Shown) =>
      renderHook(
        (props: PageProps) => useUnshownEntries(props.entries, props.shown, 'actor-owner'),
        { initialProps: { entries, shown } },
      ),
  };
}

test('it hides a message you sent while the conversation loaded once the first read holds it', () => {
  const ctx = setupTest();
  const entry = buildMockUnsentEntry('press-1');
  const page = ctx.openPage([entry], { status: 'pending', messages: [], hasEarlier: false });

  page.rerender({
    entries: [entry],
    shown: { status: 'ready', messages: [buildMockMessage()], hasEarlier: false },
  });

  expect(page.result.current).toStrictEqual([]);
});

test('it keeps a waiting message when an earlier page holds an old one with its words', () => {
  const ctx = setupTest();
  const entry = buildMockUnsentEntry('press-1', { state: 'waiting' });
  const newest = buildMockMessage({ messageID: 'msg-2', text: 'The moss is dry.' });
  const old = buildMockMessage({ atMs: 1_799_999_999_999 });
  const page = ctx.openPage([entry], { status: 'ready', messages: [newest], hasEarlier: true });

  page.rerender({
    entries: [entry],
    shown: { status: 'ready', messages: [old, newest], hasEarlier: false },
  });

  expect(page.result.current).toStrictEqual([entry]);
});

test('it keeps a message just posted from a browser whose clock is behind', () => {
  const ctx = setupTest();
  const sent = buildMockUnsentEntry('press-1', { state: 'sent', value: { messageID: 'msg-3' } });

  const shown: Shown = {
    status: 'ready',
    messages: [buildMockMessage({ messageID: 'msg-2' })],
    hasEarlier: true,
  };

  const page = ctx.openPage([buildMockUnsentEntry('press-1')], shown);

  page.rerender({ entries: [sent], shown });

  expect(page.result.current).toStrictEqual([sent]);
});

test('it keeps an old message that you send once newer ones show', () => {
  const ctx = setupTest();
  const sent = buildMockUnsentEntry('press-1', { state: 'sent', value: { messageID: 'msg-3' } });
  const shown: Shown = { status: 'ready', messages: [buildMockMessage()], hasEarlier: true };

  const page = ctx.openPage([buildMockUnsentEntry('press-1', { state: 'held' })], {
    status: 'pending',
    messages: [],
    hasEarlier: false,
  });

  page.rerender({ entries: [buildMockUnsentEntry('press-1', { state: 'held' })], shown });
  page.rerender({ entries: [buildMockUnsentEntry('press-1')], shown });
  page.rerender({ entries: [sent], shown });

  expect(page.result.current).toStrictEqual([sent]);
});
