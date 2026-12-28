import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import type { WebModule } from '../../../system/modules/types.ts';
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
    'conversation.change-model': {
      model: { provider: 'north', model: 'boulder' },
      effective: 'next-turn',
    },
    'kernel.actors': [],
  });

  // The conversation's pages, with two models to change between, as another module offers them.
  const module: WebModule<'conversation'> = {
    ...conversationModule,
    useModelChoices: () => [
      { provider: 'north', model: 'pebble', name: 'Pebble' },
      { provider: 'north', model: 'boulder', name: 'Boulder' },
    ],
  };

  return {
    stub,
    user: userEvent.setup(),
    render: (path = '/threads/thread-1') => renderLivePages({ stub, module, path }),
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

test('it changes the model of the thread’s agent from its next turn', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const picker = await rendered.findByRole('combobox', { name: 'Model' });

  await ctx.user.selectOptions(picker, 'Boulder');

  const note = await rendered.findByText('Applies from the next turn.');

  const changed = ctx.stub.calls.find((call) => call.operation === 'conversation.change-model');

  expect({ note: note.textContent, changed }).toStrictEqual({
    note: 'Applies from the next turn.',
    changed: {
      operation: 'conversation.change-model',
      input: {
        threadID: 'thread-1',
        agentID: 'agent-1',
        model: { provider: 'north', model: 'boulder' },
      },
      clientActionID: expect.any(String),
    },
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
