import { expect, test } from 'bun:test';
import type { PushNotice, PushTarget } from '../types';
import { sendNoticeToAll } from './send-notice-to-all';

function setupTest() {
  const notices: PushNotice[] = [];

  const send = {
    log: () => {},
    sender: {
      send: (_target: PushTarget, notice: PushNotice) => {
        notices.push(notice);

        return Promise.resolve({ status: 'sent' as const });
      },
    },
    subscriptions: { read: () => Promise.resolve([]), remove: () => Promise.resolve() },
  };

  return { send, notices };
}

test.each([
  { sentence: 'items', count: 3, shown: 'private' },
  { sentence: 'stop', count: 1, shown: 'private' },
  { sentence: 'nothing', count: 0, shown: 'nothing' },
  { sentence: 'ring', count: 0, shown: 'ring' },
] as const)('it delivers $sentence without details only on the private browser', async (row) => {
  const ctx = setupTest();

  const target = {
    endpoint: 'https://notify.example.org/mobile',
    generation: 'v2',
    auth: 'fake',
    p256dh: 'public',
  };

  const notice = {
    level: 'quiet' as const,
    sentence: row.sentence,
    count: row.count,
    link: 'https://app.example.org/',
  };

  await sendNoticeToAll(
    ctx.send,
    [
      { ...target, isPrivate: true },
      { ...target, endpoint: 'https://notify.example.org/desk' },
    ],
    notice,
  );

  expect(ctx.notices).toStrictEqual([{ ...notice, sentence: row.shown, count: 0 }, notice]);
});
