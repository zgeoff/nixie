import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { TaskStopControl } from './task-stop-control.tsx';
import { buildMockAction } from './test-utils/build-mock-action.ts';
import { buildMockTask } from './test-utils/build-mock-task.ts';

function setupTest() {
  const stub = buildStubNixie({
    'kernel.activity': {
      records: [],
      nextAfterSeq: 0,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
    'tasks.stop': { kind: 'stopped' },
  });

  return {
    stub,
    user: userEvent.setup(),
    render: () =>
      renderWithRouter(<TaskStopControl shownBy="tasks.list" task={buildMockTask()} />, {
        nixie: stub.nixie,
      }),
  };
}

test('it says what a stop cancels and what runs to its end, before you confirm', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockAction({ id: 'a-1', result: 'asked', sentence: 'Dig a bed' }),
      buildMockAction({ id: 'a-2', result: 'sending', sentence: 'Order seeds', state: 'queued' }),
      buildMockAction({
        id: 'a-3',
        result: 'sending',
        sentence: 'Book the van',
        state: 'attempting',
      }),
    ],
    nextAfterSeq: 0,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);

  const cancels = await rendered.findByRole('list', { name: 'This cancels:' });

  const ends = rendered.getByRole('list', { name: 'These run to their end:' });
  const before = ctx.stub.calls.filter((call) => call.operation === 'tasks.stop').length;

  await ctx.user.click(rendered.getByRole('button', { name: 'Stop the task' }));

  expect({
    cancels: cancels.textContent,
    ends: ends.textContent,
    before,
    after: ctx.stub.calls.filter((call) => call.operation === 'tasks.stop').length,
  }).toStrictEqual({ cancels: 'Dig a bedOrder seeds', ends: 'Book the van', before: 0, after: 1 });
});

test('it lets you stop only once what is under way has loaded, and says when that is nothing', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('kernel.activity');
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);
  await rendered.findByText('Looking for what it has under way…');

  const early = rendered.queryByRole('button', { name: 'Stop the task' });

  gate.resolve();

  await rendered.findByText('It has nothing under way.');

  expect({
    early,
    late: rendered.getByRole('button', { name: 'Stop the task' }).tagName,
  }).toStrictEqual({ early: null, late: 'BUTTON' });
});

test('it stops nothing when you keep the task going', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);

  const keep = await rendered.findByRole('button', { name: 'Keep it going' });

  await ctx.user.click(keep);

  expect({
    question: rendered.queryByRole('group', { name: 'Stop this task' }),
    stop: rendered.getByRole('button', { name: 'Stop' }).tagName,
    sent: ctx.stub.calls.filter((call) => call.operation === 'tasks.stop'),
  }).toStrictEqual({ question: null, stop: 'BUTTON', sent: [] });
});

test('it offers another read, and no stop, when what is under way does not load', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('kernel.activity');
  const rendered = ctx.render();

  const stop = await rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);

  gate.reject(new TypeError('Failed to fetch'));

  const again = await rendered.findByRole('button', { name: 'Load it again' });

  const failed = rendered.queryByRole('button', { name: 'Stop the task' });

  ctx.stub.release('kernel.activity');

  await ctx.user.click(again);

  const ready = await rendered.findByRole('button', { name: 'Stop the task' });

  expect({ failed, ready: ready.tagName }).toStrictEqual({ failed: null, ready: 'BUTTON' });
});
