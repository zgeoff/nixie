import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildMockQuestion } from '../../../system/test-utils/build-mock-question.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../../system/test-utils/render-live-pages.tsx';
import { conversationModule } from '../conversation-module.tsx';
import { buildMockMessage } from '../test-utils/build-mock-message.ts';
import { buildMockThreadPage } from './test-utils/build-mock-thread-page.ts';
import type { ThreadHistoryPage } from './types.ts';

function setupTest(thread: Partial<ThreadHistoryPage> = {}) {
  const stub = buildStubNixie({
    'conversation.history': buildMockThreadPage(thread),
    'conversation.find': { items: [], next: null },
    'conversation.send': { threadID: 'thread-1', messageID: 'msg-sent' },
    'conversation.stop-check': { threadID: 'thread-1' },
    'kernel.actors': [],
  });

  return {
    stub,
    user: userEvent.setup(),
    render: (path = '/threads/thread-1') =>
      renderLivePages({ stub, module: conversationModule, path, isFramed: true }),

    // nixie holds the thread like this from the next read on.
    changeThread: (change: Partial<ThreadHistoryPage>) => {
      stub.updateValue('conversation.history', buildMockThreadPage({ ...thread, ...change }));
    },
  };
}

test('it shows a check that waits for your approval, with the request to review', async () => {
  const ctx = setupTest({ state: 'waiting', questionIDs: ['question-1'] });
  const rendered = ctx.render();

  const review = await rendered.findByRole('link', { name: 'Review request' });

  const shown = {
    heading: rendered.getByRole('heading', { level: 1 }).textContent,
    review: review.getAttribute('href'),
    state: rendered.getByText('Waiting for approval').textContent,
    messages: rendered.getByRole('list', { name: 'Messages' }).textContent,
  };

  expect(shown).toStrictEqual({
    heading: 'Ferry fares',
    review: '/approvals/question-1',
    state: 'Waiting for approval',
    messages: expect.stringContaining('Compare the sailings.'),
  });
});

test('it takes your message while the check waits for approval', async () => {
  const ctx = setupTest({ state: 'waiting', questionIDs: ['question-1'] });
  const rendered = ctx.render();

  const box = await rendered.findByRole('textbox', { name: 'Message' });

  await ctx.user.type(box, 'Include a bike.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Send' }));

  await waitFor(() => {
    const sent = ctx.stub.calls.find((call) => call.operation === 'conversation.send');

    expect(sent).toStrictEqual({
      operation: 'conversation.send',
      input: {
        threadID: 'thread-1',
        message: 'Include a bike.',
        zone: expect.any(String),
        writtenAtMs: expect.any(Number),
      },
      clientActionID: expect.any(String),
    });
  });
});

test('it takes your message after the check finished, and offers no stop', async () => {
  const ctx = setupTest({ state: 'finished' });
  const rendered = ctx.render();

  const box = await rendered.findByRole('textbox', { name: 'Message' });

  await ctx.user.type(box, 'Why was the evening boat dearer?');
  await ctx.user.click(rendered.getByRole('button', { name: 'Send' }));

  await waitFor(() => {
    invariant(
      ctx.stub.calls.some((call) => call.operation === 'conversation.send'),
      'the message has not gone out',
    );
  });

  expect(rendered.queryByRole('button', { name: 'Stop check' })).toBeNull();
});

test('it links a finished check to its answer and back to the request', async () => {
  const ctx = setupTest({
    state: 'finished',
    messageID: 'msg-answer',
    origin: { threadID: 'conversation', messageID: 'msg-asked' },
  });

  const rendered = ctx.render();

  const answer = await rendered.findByRole('link', { name: 'Go to the answer' });

  const links = {
    answer: answer.getAttribute('href'),
    request: rendered.getByRole('link', { name: 'Open the request' }).getAttribute('href'),
  };

  expect(links).toStrictEqual({
    answer: '/threads/thread-1?message=msg-answer',
    request: '/?message=msg-asked',
  });
});

test('it stops the check that the message started, and keeps the thread open', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop check' });

  await ctx.user.click(stop);

  await waitFor(() => {
    const stopped = ctx.stub.calls.find((call) => call.operation === 'conversation.stop-check');

    expect(stopped).toStrictEqual({
      operation: 'conversation.stop-check',
      input: { threadID: 'thread-1', messageID: 'msg-1' },
      clientActionID: expect.any(String),
    });
  });
});

test('it says that a check had already ended when your stop comes too late', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.stop-check', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'stale' },
  });

  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop check' });

  await ctx.user.click(stop);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('That check had already ended.');
});

test('it says why a check did not stop, in the words of nixie', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.stop-check', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
    sentence: 'There is no thread with that ID.',
  });

  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop check' });

  await ctx.user.click(stop);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The check did not stop. There is no thread with that ID.');
});

test('it keeps a message that nixie refuses in the thread, with the reason', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.send', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'unavailable' },
    sentence: 'The agent in that thread cannot act now. Its history stays readable.',
  });

  const rendered = ctx.render();

  const box = await rendered.findByRole('textbox', { name: 'Message' });

  await ctx.user.type(box, 'Include a bike.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Send' }));

  await waitFor(() => {
    expect(rendered.getByRole('list', { name: 'Messages' })).toHaveTextContent(
      /Include a bike\..*Not sent · The agent in that thread cannot act now\./u,
    );
  });
});

test('it says that no thread has an ID that nixie refuses', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.history', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  const rendered = ctx.render();

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('No thread has this ID. It may be forgotten.');
});

test('it reads earlier pages until it shows the message that a link names', async () => {
  const ctx = setupTest();
  const earliest = buildMockMessage({ messageID: 'msg-old', text: 'Morning $42.' });
  const latest = buildMockMessage({ messageID: 'msg-new', text: 'And the inn?' });

  const pages = new Map([
    [false, buildMockThreadPage({ items: [latest], next: 'page-2' })],
    [true, buildMockThreadPage({ items: [earliest] })],
  ]);

  ctx.stub.updateValueByInput('conversation.history', (input) => {
    const page = pages.get(JSON.stringify(input).includes('page-2'));

    invariant(page, 'a page for each cursor');

    return page;
  });

  const rendered = ctx.render('/threads/thread-1?message=msg-old');

  await rendered.findByText('Morning $42.');

  const messages = rendered
    .getByRole('list', { name: 'Messages' })
    .querySelectorAll('li[id^="message-"]');

  expect([...messages].map((message) => message.id)).toStrictEqual([
    'message-msg-old',
    'message-msg-new',
  ]);
});

test('it reads the thread again after a forget, so no forgotten words stay', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  await rendered.openStream(1);
  await rendered.findByText('Compare the sailings.');

  ctx.stub.updateValue('conversation.history', buildMockThreadPage({ items: [] }));

  await rendered.readAgainAfterErase('conversation.history');

  await waitFor(() => {
    expect(rendered.queryByText('Compare the sailings.')).toBeNull();
  });
});

test('it follows a check as it waits for you and then finishes', async () => {
  const ctx = setupTest({ startMessageID: 'msg-1' });
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop check' });

  const working = stop.parentElement?.textContent;

  ctx.changeThread({ state: 'waiting', questionIDs: ['question-1'] });

  await rendered.readAgainAfter('kernel.question-raised', 'conversation.history');
  await rendered.findByText('Check: Waiting for approval');

  ctx.changeThread({
    state: 'finished',
    messageID: 'msg-answer',
    items: [buildMockMessage({ messageID: 'msg-answer', text: 'The morning boat is $42.' })],
  });

  await rendered.readAgainAfter('agent.turn-ended', 'conversation.history');

  const answer = await rendered.findByText('The morning boat is $42.');

  expect({
    working,
    answer: answer.textContent,
    state: rendered.getByRole('heading', { level: 1 }).nextElementSibling?.textContent,
    link: rendered.getByRole('link', { name: 'Go to the answer' }).getAttribute('href'),
    isStopOffered: rendered.queryByRole('button', { name: 'Stop check' }) !== null,
    isReviewOffered: rendered.queryByRole('link', { name: 'Review request' }) !== null,
  }).toStrictEqual({
    working: 'Check: WorkingStop check',
    answer: 'The morning boat is $42.',
    state: 'Finished',
    link: '/threads/thread-1?message=msg-answer',
    isStopOffered: false,
    isReviewOffered: false,
  });
});

test('it pops up the card of a check on the page of the check', async () => {
  const ctx = setupTest({ state: 'waiting', questionIDs: ['question-1'] });

  // the card names the thread the check runs on, which is not the ID the page has
  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ cause: [{ type: 'threads.thread', id: 'thread-inbox-7' }] }),
  ]);

  const rendered = ctx.render();

  await expect(rendered.findByRole('button', { name: 'Water' })).resolves.toBeInTheDocument();
});

test('it keeps what became of a card when the check asks for nothing more', async () => {
  const ctx = setupTest({ state: 'waiting', questionIDs: ['question-1'] });

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ cause: [{ type: 'threads.thread', id: 'thread-inbox-7' }] }),
  ]);

  ctx.stub.updateValueByInput('kernel.answer', () => {
    ctx.stub.updateValue('kernel.questions', []);
    ctx.changeThread({ state: 'active', questionIDs: [] });

    return { kind: 'answered', result: { kind: 'done', actionID: 'action-1', value: null } };
  });

  const rendered = ctx.render();

  const approve = await rendered.findByRole('button', { name: 'Water' });

  rendered.passTime(700);

  await waitFor(() => {
    expect(approve).toBeEnabled();
  });

  await ctx.user.click(approve);
  await rendered.readAgainAfter('kernel.question-answered', 'conversation.history');

  await waitFor(() => {
    expect(rendered.queryByRole('link', { name: 'Review request' })).toBeNull();
  });

  await expect(rendered.findByText('Approved. nixie ran it.')).resolves.toBeVisible();
});
