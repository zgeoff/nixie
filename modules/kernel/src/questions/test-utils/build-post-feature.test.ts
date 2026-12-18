import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { SendHeldError } from '../../authoring/send-held-error.ts';
import { buildSubjectsService } from '../../test-utils/build-subjects-service.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildPostFeature, buildThreadCause, pickPostRuling } from './build-post-feature.ts';
import type { GivenAnswer } from './build-post-feature.ts';

async function setupTest() {
  const posted: unknown[] = [];
  const outside: { needsUser: boolean } = { needsUser: false };

  const operations = [
    'post.mail',
    'post.keep',
    'post.change-paper',
    'kernel.answer',
    'kernel.questions',
    'kernel.withdraw',
    'kernel.forget',
    'kernel.pause',
    'kernel.resume',
  ] as const;

  const buildFeature = () =>
    buildPostFeature((letter) => {
      if (outside.needsUser) {
        return Promise.reject(new SendHeldError('the post office wants to see you'));
      }

      posted.push(letter);

      return Promise.resolve('posted');
    });

  let testHost = await startTestHost({
    features: [buildFeature()],
    policy: pickPostRuling,
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'helper', label: 'the helper' },
    ],
    startMs: 1_000_000,
    workers: 'running',
    services: [buildSubjectsService('agent', ['thread'])],
  });

  const user = () => testHost.host.capability({ id: 'owner', label: 'you' }, operations);

  const helper = (thread: string) =>
    testHost.host
      .capability({ id: 'helper', label: 'the helper' }, operations)
      .narrow(operations, [buildThreadCause(thread)]);

  const readOpen = async () => {
    const read = await user().act('kernel.questions', { state: 'open' });

    invariant(read.kind === 'done', 'the questions were not read');

    return read.value;
  };

  const answer = async (given: GivenAnswer) => {
    const [question] = await readOpen();

    invariant(question?.description.kind === 'drawn', 'no question waits');

    const result = await user().act('kernel.answer', {
      questionID: question.id,
      seenDescriptionVersion: question.description.version,
      ...given,
    });

    invariant(result.kind === 'done', 'the answer was not taken');

    return result.value;
  };

  return {
    posted,
    outside,
    user,
    helper,
    readOpen,
    answer,
    readClock: () => testHost.clock,
    readNotices: () => testHost.notices,
    waitForResult: (kind: string) =>
      waitFor(() => {
        const notice = testHost.notices.find((heard) => heard.result.kind === kind);

        invariant(notice !== undefined, `nobody heard ${kind}`);

        return notice;
      }),
    restart: async () => {
      testHost = await testHost.restart([buildFeature()]);
    },
  };
}

test('it shows words, HTML and a picture with its point on one card', async () => {
  const ctx = await setupTest();
  const kept = await ctx.user().act('post.keep', {});

  invariant(kept.kind === 'done', 'the picture was not kept');

  await ctx.helper('desk').act('post.mail', {
    to: 'rosa',
    text: 'The ferns came.',
    html: '<p>The ferns came.</p>',
    paper: 'plain',
    picture: kept.value.picture,
  });

  const open = await ctx.readOpen();

  expect(open[0]?.description).toMatchObject({
    kind: 'drawn',
    value: {
      approveLabel: 'Send letter',
      fields: [
        { label: 'Text', value: 'The ferns came.' },
        { label: 'As it will look', html: '<p>The ferns came.</p>' },
        {
          label: 'Picture',
          file: { type: 'post.picture', id: kept.value.picture },
          point: { x: 0.5, y: 0.25 },
        },
      ],
    },
  });
});

test('it sends the words the user wrote without the HTML of the old ones, and tells the asker', async () => {
  const ctx = await setupTest();

  await ctx.helper('desk').act('post.mail', {
    to: 'rosa',
    text: 'The ferns came.',
    html: '<p>The ferns came.</p>',
    paper: 'plain',
  });

  await ctx.answer({
    choice: 'approve',
    edits: [{ path: ['text'], value: 'The ferns came today.' }],
  });

  const notice = await ctx.waitForResult('done');

  expect({ posted: ctx.posted, edits: notice.edits }).toStrictEqual({
    posted: [{ to: 'rosa', text: 'The ferns came today.', paper: 'plain' }],
    edits: [{ path: ['text'], value: 'The ferns came today.' }],
  });
});

test('it keeps the HTML, and names no edit, when the user approves the letter as it was', async () => {
  const ctx = await setupTest();

  const letter = {
    to: 'rosa',
    text: 'The ferns came.',
    html: '<p>The ferns came.</p>',
    paper: 'plain',
  };

  await ctx.helper('desk').act('post.mail', letter);
  await ctx.answer({ choice: 'approve' });

  const notice = await ctx.waitForResult('done');

  expect({ posted: ctx.posted, hasEdits: 'edits' in notice }).toStrictEqual({
    posted: [letter],
    hasEdits: false,
  });
});

test('it gives the asker the note that came with a no', async () => {
  const ctx = await setupTest();

  await ctx.helper('desk').act('post.mail', { to: 'rosa', text: 'Come now.', paper: 'plain' });
  await ctx.answer({ choice: 'reject', note: 'She is asleep.' });

  const notice = await ctx.waitForResult('rejected');

  expect(notice.result).toMatchObject({ kind: 'rejected', note: 'She is asleep.' });
});

test('it refuses a note beside an approval', async () => {
  const ctx = await setupTest();

  await ctx.helper('desk').act('post.mail', { to: 'rosa', text: 'Come now.', paper: 'plain' });

  const answered = await ctx.answer({ choice: 'approve', note: 'Go on then.' });

  expect(answered).toStrictEqual({
    kind: 'invalid-edit',
    issues: [{ path: ['note'], message: 'approve takes no note' }],
  });
});

test('it puts a question off, tells the asker now and when it is back, across a restart', async () => {
  const ctx = await setupTest();

  await ctx.helper('desk').act('post.mail', { to: 'rosa', text: 'Come now.', paper: 'plain' });

  const untilMs = 1_000_000 + 30 * 3_600_000;

  const answered = await ctx.answer({
    choice: 'later',
    laterUntilMs: untilMs,
    note: 'Ask me Friday.',
  });

  await waitFor(() => {
    expect(ctx.readNotices()).toHaveLength(1);
  });

  await ctx.restart();

  const waiting = await ctx.readOpen();

  ctx.readClock().advance(30 * 3_600_000);

  await waitFor(() => {
    expect(ctx.readNotices()).toHaveLength(2);
  });

  const shortID = waiting[0]?.shortID ?? '';

  expect({
    answered,
    laterUntilMs: waiting[0]?.laterUntilMs,
    expiry: waiting[0]?.expiry,
    heard: ctx.readNotices().map((notice) => notice.later),
  }).toStrictEqual({
    answered: { kind: 'later', untilMs },
    laterUntilMs: untilMs,
    expiry: { atMs: untilMs + 24 * 3_600_000, source: 'policy' },
    heard: [
      { shortID, untilMs, isBack: false, note: 'Ask me Friday.' },
      { shortID, untilMs, isBack: true, note: 'Ask me Friday.' },
    ],
  });
});

test('it tells the asker at once of an answer given before the question was due back', async () => {
  const ctx = await setupTest();

  await ctx.helper('desk').act('post.mail', { to: 'rosa', text: 'Come now.', paper: 'plain' });
  await ctx.answer({ choice: 'later', laterUntilMs: 1_000_000 + 30 * 3_600_000 });

  await waitFor(() => {
    expect(ctx.readNotices()).toHaveLength(1);
  });

  await ctx.answer({ choice: 'reject' });

  await waitFor(() => {
    expect(ctx.readNotices().map((notice) => notice.result.kind)).toStrictEqual([
      'asked',
      'rejected',
    ]);
  });

  ctx.readClock().advance(30 * 3_600_000);

  const open = await ctx.readOpen();

  expect({ open, posted: ctx.posted }).toStrictEqual({ open: [], posted: [] });
});

test('it drops an approval kept by a pause when the user puts the question off instead', async () => {
  const ctx = await setupTest();

  await ctx.helper('desk').act('post.mail', { to: 'rosa', text: 'Come now.', paper: 'plain' });
  await ctx.user().act('kernel.pause', {});

  const kept = await ctx.answer({ choice: 'approve' });

  await ctx.answer({ choice: 'later', laterUntilMs: 1_000_000 + 3_600_000 });
  await ctx.user().act('kernel.resume', {});

  ctx.readClock().advance(2 * 3_600_000);

  await waitFor(() => {
    expect(ctx.readNotices().at(-1)?.later?.isBack).toBe(true);
  });

  expect({ kept: kept.kind, posted: ctx.posted }).toStrictEqual({ kept: 'kept', posted: [] });
});

test('it runs an approval given after a pause once, for a question that was put off', async () => {
  const ctx = await setupTest();

  await ctx.helper('desk').act('post.mail', { to: 'rosa', text: 'Come now.', paper: 'plain' });
  await ctx.answer({ choice: 'later', laterUntilMs: 1_000_000 + 3_600_000 });
  await ctx.user().act('kernel.pause', {});
  await ctx.answer({ choice: 'approve' });
  await ctx.restart();
  await ctx.user().act('kernel.resume', {});

  await waitFor(() => {
    expect(ctx.posted).toHaveLength(1);
  });

  ctx.readClock().advance(2 * 3_600_000);

  await waitFor(() => {
    expect(ctx.readNotices().at(-1)?.result.kind).toBe('done');
  });

  expect(ctx.posted).toStrictEqual([{ to: 'rosa', text: 'Come now.', paper: 'plain' }]);
});

test('it takes back a question for the thread that asked it, and for no other', async () => {
  const ctx = await setupTest();

  const asked = await ctx
    .helper('desk')
    .act('post.mail', { to: 'rosa', text: 'Come now.', paper: 'plain' });

  invariant(asked.kind === 'asked', 'the letter did not ask');

  const other = await ctx.helper('shed').act('kernel.withdraw', { questionID: asked.questionID });
  const own = await ctx.helper('desk').act('kernel.withdraw', { questionID: asked.questionID });
  const again = await ctx.helper('desk').act('kernel.withdraw', { questionID: asked.questionID });
  const closed = await ctx.user().act('kernel.questions', { state: 'withdrawn' });

  expect({
    other: other.kind === 'refused' ? other.refusal : other.kind,
    own: own.kind === 'done' ? own.value : own.kind,
    again: again.kind === 'done' ? again.value : again.kind,
    states: closed.kind === 'done' ? closed.value.map((question) => question.state) : [],
    heard: ctx.readNotices(),
  }).toStrictEqual({
    other: { code: 'not-yours' },
    own: { state: 'withdrawn' },
    again: { state: 'closed' },
    states: [{ kind: 'withdrawn', by: { kind: 'asker' }, atMs: 1_000_000 }],
    heard: [],
  });
});

test('it withdraws only the questions whose action uses the thing that changed', async () => {
  const ctx = await setupTest();

  await ctx.helper('desk').act('post.mail', { to: 'rosa', text: 'One.', paper: 'headed' });
  await ctx.helper('desk').act('post.mail', { to: 'ines', text: 'Two.', paper: 'plain' });

  const changed = await ctx.user().act('post.change-paper', { paper: 'headed' });
  const open = await ctx.readOpen();
  const notice = await ctx.waitForResult('withdrawn');

  expect({
    withdrawn: changed.kind === 'done' ? changed.value.withdrawn : null,
    open: open.map((question) =>
      question.description.kind === 'drawn' ? question.description.value.sentence : null,
    ),
    heard: notice.result,
  }).toMatchObject({
    withdrawn: 1,
    open: ['Send a letter to ines'],
    heard: {
      kind: 'withdrawn',
      by: { kind: 'changed', subject: { type: 'post.paper', id: 'headed' } },
    },
  });
});

test('it withdraws the question of a letter that came back to the user, when what it uses changed', async () => {
  const ctx = await setupTest();

  ctx.outside.needsUser = true;

  await ctx.helper('desk').act('post.mail', { to: 'rosa', text: 'One.', paper: 'headed' });
  await ctx.answer({ choice: 'approve' });

  const asked = await waitFor(async () => {
    const open = await ctx.readOpen();

    expect(open).toHaveLength(1);

    return open;
  });

  const changed = await ctx.user().act('post.change-paper', { paper: 'headed' });
  const left = await ctx.readOpen();

  expect({
    reason: asked[0]?.reason,
    withdrawn: changed.kind === 'done' ? changed.value.withdrawn : null,
    left,
    posted: ctx.posted,
  }).toMatchObject({
    reason: { kind: 'ruling', reason: { text: 'the post office wants to see you' } },
    withdrawn: 1,
    left: [],
    posted: [],
  });
});

test('it puts off a letter that came back to the user, and sends it once they approve', async () => {
  const ctx = await setupTest();

  ctx.outside.needsUser = true;

  await ctx.helper('desk').act('post.mail', { to: 'rosa', text: 'One.', paper: 'plain' });
  await ctx.answer({ choice: 'approve' });

  const back = await waitFor(async () => {
    const open = await ctx.readOpen();

    expect(open).toHaveLength(1);

    return open;
  });

  const untilMs = 1_000_000 + 3_600_000;

  const answered = await ctx.answer({ choice: 'later', laterUntilMs: untilMs });

  await waitFor(() => {
    expect(ctx.readNotices()).toHaveLength(1);
  });

  ctx.readClock().advance(3_600_000);

  await waitFor(() => {
    expect(ctx.readNotices()).toHaveLength(2);
  });

  ctx.outside.needsUser = false;

  await ctx.answer({ choice: 'approve' });

  await waitFor(() => {
    expect(ctx.readNotices()).toHaveLength(3);
  });

  const shortID = back[0]?.shortID ?? '';

  expect({
    answered,
    heard: ctx.readNotices().map((notice) => ({ kind: notice.result.kind, later: notice.later })),
    posted: ctx.posted.length,
  }).toStrictEqual({
    answered: { kind: 'later', untilMs },
    heard: [
      { kind: 'sending', later: { shortID, untilMs, isBack: false } },
      { kind: 'sending', later: { shortID, untilMs, isBack: true } },
      { kind: 'done', later: undefined },
    ],
    posted: 1,
  });
});

test('it tells the asker once of an approved letter, when it has gone', async () => {
  const ctx = await setupTest();

  await ctx.helper('desk').act('post.mail', { to: 'rosa', text: 'One.', paper: 'plain' });
  await ctx.answer({ choice: 'approve' });

  await waitFor(() => {
    expect(ctx.readNotices().at(-1)?.result.kind).toBe('done');
  });

  expect(ctx.readNotices()).toHaveLength(1);
});

test('it withdraws a question when the picture on its card is forgotten', async () => {
  const ctx = await setupTest();
  const kept = await ctx.user().act('post.keep', {});

  invariant(kept.kind === 'done', 'the picture was not kept');

  const picture = { type: 'post.picture', id: kept.value.picture };

  await ctx
    .helper('desk')
    .act('post.mail', { to: 'rosa', text: 'Look.', paper: 'plain', picture: picture.id });

  await ctx.user().act('kernel.forget', { subject: picture });

  const open = await ctx.readOpen();
  const closed = await ctx.user().act('kernel.questions', { state: 'withdrawn' });

  expect({
    open,
    description: closed.kind === 'done' ? closed.value[0]?.description : null,
    posted: ctx.posted,
  }).toStrictEqual({ open: [], description: { kind: 'failed' }, posted: [] });
});
