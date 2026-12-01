import { expect, test } from 'bun:test';
import type { PushNoticePayload } from '@heynixie/contract';
import { buildNotice } from './build-notice';
import { buildNoticePayload } from './build-notice-payload';

function setupTest() {
  const clientURL = 'https://nixie.example.org';

  const everyNotice: PushNoticePayload[] = [0, 1, 2, 3, 12].flatMap((count) =>
    [false, true].flatMap((isStopStanding) =>
      (['quiet', 'loud'] as const).map((level) =>
        buildNoticePayload(buildNotice({ level, count, isStopStanding, clientURL })),
      ),
    ),
  );

  return { clientURL, everyNotice };
}

test('it holds only a text, an alert flag and the digest link in each notice the notifier can build', () => {
  const ctx = setupTest();

  expect(ctx.everyNotice).toSatisfyAll(
    (payload: PushNoticePayload) =>
      Object.keys(payload).toSorted().join(',') === 'isLoud,link,text' &&
      payload.link === 'https://nixie.example.org/proposals',
  );
});

test('it says one of the 3 sentences in each notice the notifier can build', () => {
  const ctx = setupTest();

  const sentences = [
    /^nixie has \d+ things? for you\.$/u,
    /^Nothing waits for you now\.$/u,
    /^Model spending stopped, and every task is paused\. \d+ things? waits? for you\.$/u,
  ];

  expect(ctx.everyNotice.map((payload) => payload.text)).toSatisfyAll((text: string) =>
    sentences.some((sentence) => sentence.test(text)),
  );
});

test('it renders a loud notice as its text, its link and its alert flag', () => {
  const ctx = setupTest();

  const notice = buildNotice({
    level: 'loud',
    count: 4,
    isStopStanding: false,
    clientURL: ctx.clientURL,
  });

  expect(buildNoticePayload(notice)).toStrictEqual({
    text: 'nixie has 4 things for you.',
    link: 'https://nixie.example.org/proposals',
    isLoud: true,
  });
});

test('it links the digest while the stop stands', () => {
  const ctx = setupTest();

  const notice = buildNotice({
    level: 'loud',
    count: 2,
    isStopStanding: true,
    clientURL: ctx.clientURL,
  });

  expect(notice).toStrictEqual({
    level: 'loud',
    count: 2,
    sentence: 'stop',
    link: 'https://nixie.example.org/proposals',
  });
});

test('it keeps a path in the client address out of the digest link', () => {
  const notice = buildNotice({
    level: 'quiet',
    count: 0,
    isStopStanding: false,
    clientURL: 'https://nixie.example.org/app/',
  });

  expect(notice.link).toBe('https://nixie.example.org/proposals');
});
