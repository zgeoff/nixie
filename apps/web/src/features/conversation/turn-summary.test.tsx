import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { TurnSummary } from './turn-summary.tsx';

function setupTest() {
  const turn: OutputOf<'agent.turns'>[number] = {
    turnID: 'turn-1',
    startedAtMs: 0,
    endedAtMs: 1,
    outcome: 'finished',
    replyID: null,
    tools: [
      { name: 'garden_water', outcome: 'done', actionID: 'action-1' },
      { name: 'garden_guess', outcome: 'invalid', actionID: null },
    ],
    context: null,
    failedSummaries: 0,
    compaction: null,
    shownItems: [],
  };

  const earlier: typeof turn = {
    ...turn,
    turnID: 'turn-0',
    tools: [{ name: 'garden_dig', outcome: 'done', actionID: 'action-0' }],
  };

  const stub = buildStubNixie({
    'agent.turns': [earlier, turn],
    'kernel.activity': {
      records: [buildMockActionRecord()],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
    'kernel.result': {
      result: { kind: 'done', actionID: 'action-1', value: 'The beds are wet.' },
      input: { kind: 'present', value: { bed: 'the kale' } },
      card: null,
    },
    'kernel.forget': {
      erasedEvents: 1,
      erasedResults: 1,
      withdrawnQuestions: 0,
      abandonedSends: 0,
    },
  });

  return {
    turn,
    stub,
    user: userEvent.setup(),
    show: () =>
      render(
        <ul>
          <TurnSummary
            turn={{
              turnID: 'turn-1',
              outcome: 'finished',
              calls: [
                { name: 'garden_water', outcome: 'done' },
                { name: 'garden_guess', outcome: 'invalid' },
              ],
              afterMessageID: null,
            }}
          />
        </ul>,
        { nixie: stub.nixie },
      ),
  };
}

test('it opens a tool of the turn to what it was given and what came back, and closes it again', async () => {
  const ctx = setupTest();
  const rendered = ctx.show();
  const callsBefore = ctx.stub.calls.length;

  await ctx.user.click(rendered.getByRole('button', { name: 'Used 2 tools' }));

  const tool = await rendered.findByRole('button', { name: 'garden_water: done' });

  await ctx.user.click(tool);

  const result = await rendered.findByRole('region', { name: 'Result' });

  const words = result.textContent;

  await ctx.user.click(tool);

  expect({
    callsBefore,
    words,
    reads: ctx.stub.calls.filter((call) => call.operation === 'kernel.result'),
    afterClose: rendered.queryByRole('region', { name: 'Result' }),
  }).toStrictEqual({
    callsBefore: 0,
    words: 'ResultThe beds are wet.',
    reads: [{ operation: 'kernel.result', input: { actionID: 'action-1' } }],
    afterClose: null,
  });
});

test('it gives no button to a tool that began no action', async () => {
  const ctx = setupTest();
  const rendered = ctx.show();

  await ctx.user.click(rendered.getByRole('button', { name: 'Used 2 tools' }));
  await rendered.findByRole('button', { name: 'garden_water: done' });

  expect(rendered.getByText('garden_guess: refused its input')).toBeInTheDocument();
  expect(rendered.queryByRole('button', { name: /^garden_guess/u })).toBeNull();
});

test('it forgets the result of a tool once you confirm it', async () => {
  const ctx = setupTest();
  const rendered = ctx.show();

  await ctx.user.click(rendered.getByRole('button', { name: 'Used 2 tools' }));

  const tool = await rendered.findByRole('button', { name: 'garden_water: done' });

  await ctx.user.click(tool);

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  const confirm = await rendered.findByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  await ctx.user.click(confirm);

  await waitFor(() => {
    expect(
      ctx.stub.calls.filter((call) => call.operation === 'kernel.forget').map((call) => call.input),
    ).toStrictEqual([{ subject: { type: 'kernel.action', id: 'action-1' } }]);
  });
});

test('it drops private words that come after you closed the tool, so the next opening starts closed', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'failed', actionID: 'action-1', reason: 'it is private', isPrivate: true },
    input: { kind: 'private' },
    card: null,
  });

  const rendered = ctx.show();

  await ctx.user.click(rendered.getByRole('button', { name: 'Used 2 tools' }));

  const tool = await rendered.findByRole('button', { name: 'garden_water: done' });

  await ctx.user.click(tool);

  const show = await rendered.findByRole('button', { name: 'Show private' });

  ctx.stub.hold('kernel.result');

  await ctx.user.click(show);
  await ctx.user.click(tool);

  ctx.stub.release('kernel.result');

  await ctx.user.click(tool);

  const showAgain = await rendered.findByRole('button', { name: 'Show private' });

  // It would be off while the first opening's read still counted for this one.
  expect(showAgain).toBeEnabled();
});

test('it still lists the tools when nixie cannot say what they did, and reads it again on a press', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('agent.turns', { kind: 'unreachable', operation: 'agent.turns' });

  const rendered = ctx.show();

  await ctx.user.click(rendered.getByRole('button', { name: 'Used 2 tools' }));

  const again = await rendered.findByRole('button', { name: 'Load it again' });

  const listed = rendered.getByText('garden_water: done').tagName;

  ctx.stub.updateValue('agent.turns', [ctx.turn]);

  await ctx.user.click(again);

  await expect(
    rendered.findByRole('button', { name: 'garden_water: done' }),
  ).resolves.toBeInTheDocument();

  expect(listed).toBe('LI');
});
