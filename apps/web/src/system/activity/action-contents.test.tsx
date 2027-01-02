import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { WebModule } from '../modules/types.ts';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { reconnectBrowser } from '../test-utils/reconnect-browser.ts';
import { render } from '../test-utils/render.tsx';
import { ActionContents } from './action-contents.tsx';
import type { ActionRecord } from './types.ts';

function setupTest(record: Partial<ActionRecord> = {}) {
  const stub = buildStubNixie({
    'kernel.activity': {
      records: [buildMockActionRecord({ id: 'action-1', ...record })],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
    'kernel.result': {
      result: { kind: 'done', actionID: 'action-1', value: { stdout: 'nine\nten' } },
      input: { kind: 'present', value: { program: 'a = 9' } },
    },
  });

  const user = userEvent.setup();

  return {
    stub,
    user,

    // Shows the action as the conversation does, and presses Forget once.
    openForget: async (modules: readonly WebModule<string>[] = []) => {
      const rendered = render(
        <ActionContents actionID="action-1" offersForget shows="input-and-result" />,
        { nixie: stub.nixie, modules },
      );

      const menu = await rendered.findByRole('button', { name: 'Tool actions' });

      await user.click(menu);

      const forget = rendered.getByRole('menuitem', { name: 'Forget' });

      await user.click(forget);

      return rendered;
    },
  };
}

test('it keeps the original result as coloured JSON and puts Forget in the tool menu', async () => {
  const ctx = setupTest();
  const value = { total: 3, beds: ['east', 'north'], labels: { first: 'plum' } };

  ctx.stub.updateValue('kernel.result', {
    input: { kind: 'present', value: { query: 'Nursery', limit: 3, includeArchived: false } },
    result: { kind: 'done', actionID: 'action-1', value },
  });

  const rendered = render(
    <ActionContents actionID="action-1" offersForget shows="input-and-result" />,
    { nixie: ctx.stub.nixie },
  );

  const result = await rendered.findByRole('region', { name: 'Result' });

  const input = rendered.getByRole('region', { name: 'Input' });

  expect({
    words: result.querySelector('pre')?.textContent,
    coloured: result.querySelector('[data-token]') !== null,
    keys: [...input.querySelectorAll('code')].map((label) => label.textContent),
    forget: rendered.queryByText('Forget'),
  }).toStrictEqual({
    words: JSON.stringify(value, null, 2),
    coloured: true,
    keys: ['query', 'limit', 'includeArchived'],
    forget: null,
  });
});

test('it formats only the declared script input and shows the exact recorded source on request', async () => {
  const ctx = setupTest();
  const code = 'const rows=await shelf.list({});return rows.map(row=>row.id);';

  ctx.stub.updateValue('kernel.result', {
    input: { kind: 'present', value: { code } },
    result: { kind: 'done', actionID: 'action-1', value: { code: 'const value=4;' } },
  });

  const rendered = render(
    <ActionContents actionID="action-1" operation="shelf.run" shows="input-and-result" />,
    {
      nixie: ctx.stub.nixie,
      modules: [{ name: 'shelf', javascriptInput: { operation: 'shelf.run', field: 'code' } }],
    },
  );

  const input = await rendered.findByRole('region', { name: 'Input' });
  const toggle = await rendered.findByRole('button', { name: 'Show original' });

  const formatted = input.querySelector('pre')?.textContent;

  expect(input.querySelector('[data-token="keyword"]')?.textContent).toBe('const');

  await ctx.user.click(toggle);

  const original = input.querySelector('pre')?.textContent;

  await ctx.user.click(rendered.getByRole('button', { name: 'Show formatted' }));

  expect({
    formatted,
    original,
    again: input.querySelector('pre')?.textContent,
    returned: rendered.getByRole('region', { name: 'Result' }).querySelector('pre')?.textContent,
  }).toStrictEqual({
    formatted: expect.stringContaining('const rows = await shelf.list({});\nreturn rows.map'),
    original: code,
    again: formatted,
    returned: 'const value=4;',
  });
});

test('it keeps a code field literal when the operation is not a script', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.result', {
    input: { kind: 'present', value: { code: '012345' } },
    result: null,
  });

  const rendered = render(
    <ActionContents actionID="action-1" operation="shelf.confirm" shows="input-and-result" />,
    {
      nixie: ctx.stub.nixie,
      modules: [{ name: 'shelf', javascriptInput: { operation: 'shelf.run', field: 'code' } }],
    },
  );

  await rendered.findByText('012345');

  expect(rendered.queryByText('JavaScript')).toBeNull();
});

test.each(['input', 'input-and-result'] as const)(
  'it offers no forget with the %s unless its place asks for one',
  async (shows) => {
    const ctx = setupTest();

    const rendered = render(<ActionContents actionID="action-1" shows={shows} />, {
      nixie: ctx.stub.nixie,
    });

    await rendered.findByRole('region', { name: 'Input' });

    expect(rendered.queryByRole('button', { name: 'Tool actions' })).toBeNull();
  },
);

test('it shows what an action was given once you load a failed read again', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('kernel.result', { kind: 'stopped', hasBegun: false });

  const rendered = render(<ActionContents actionID="action-1" shows="input-and-result" />, {
    nixie: ctx.stub.nixie,
  });

  const alert = await rendered.findByRole('alert');

  const text = alert.textContent;

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'action-1', value: { stdout: 'nine' } },
    input: { kind: 'present', value: { program: 'a = 9' } },
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Try again' }));

  const input = await rendered.findByRole('region', { name: 'Input' });

  expect({ text, input: input.textContent }).toStrictEqual({
    text: expect.stringMatching(/^This did not load\. nixie is stopping/u),
    input: expect.stringContaining('a = 9'),
  });
});

test('it forgets an action, and drops its words with no live updates', async () => {
  const ctx = setupTest();

  const rendered = await ctx.openForget();
  const confirm = await rendered.findByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  ctx.stub.updateValue('kernel.forget', {
    erasedEvents: 2,
  });

  ctx.stub.updateValue('kernel.result', {
    result: {
      kind: 'failed',
      actionID: 'action-1',
      reason: 'the record of this action was forgotten',
    },
    input: { kind: 'forgotten' },
  });

  await ctx.user.click(confirm);
  await rendered.findByText('This was forgotten.');

  expect({
    forgets: ctx.stub.calls
      .filter((call) => call.operation === 'kernel.forget')
      .map((call) => call.input),
    words: rendered.queryByText('nine', { exact: false }),
    forget: rendered.queryByRole('button', { name: 'Tool actions' }),
  }).toStrictEqual({
    forgets: [{ subject: { type: 'kernel.action', id: 'action-1' } }],
    words: null,
    forget: null,
  });
});

test('it forgets nothing when you press Keep', async () => {
  const ctx = setupTest();

  const rendered = await ctx.openForget();
  const keep = await rendered.findByRole('button', { name: 'Keep' });

  await ctx.user.click(keep);

  const menu = await rendered.findByRole('button', { name: 'Tool actions' });

  expect(menu).toHaveFocus();
  expect(ctx.stub.calls.map((call) => call.operation)).not.toContain('kernel.forget');
});

test.each([
  {
    name: 'waits for your approval',
    record: 'asked' as const,
    words: 'It waits for your approval. Answer it in Approvals.',
  },
  {
    name: 'still runs after you approved it',
    record: 'preparing' as const,
    words: 'This has not finished.',
  },
])('it says "$words" of an action that $name', async (row) => {
  const ctx = setupTest({ result: row.record });

  ctx.stub.updateValue('kernel.result', {
    result: {
      kind: 'asked',
      actionID: 'action-1',
      questionID: 'question-1',
      shortID: 'q1',
      reason: { text: 'the rule ask-first asks', credits: [] },
    },
    input: { kind: 'present', value: { program: 'a = 9' } },
  });

  const rendered = render(<ActionContents actionID="action-1" shows="input-and-result" />, {
    nixie: ctx.stub.nixie,
  });

  const result = await rendered.findByRole('region', { name: 'Result' });

  expect({
    result: result.textContent,
    records: ctx.stub.calls
      .filter((call) => call.operation === 'kernel.activity')
      .map((call) => call.input),
  }).toStrictEqual({ result: `Result${row.words}`, records: [{ actionID: 'action-1' }] });
});

test('it says that an asked action has not finished when nixie cannot say whether its card still waits', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('kernel.activity', {
    kind: 'failed',
    actionID: 'action-2',
    reason: 'the store is full',
  });

  ctx.stub.updateValue('kernel.result', {
    result: {
      kind: 'asked',
      actionID: 'action-1',
      questionID: 'question-1',
      shortID: 'q1',
      reason: { text: 'the rule ask-first asks', credits: [] },
    },
    input: { kind: 'present', value: { program: 'a = 9' } },
  });

  const rendered = render(<ActionContents actionID="action-1" shows="input-and-result" />, {
    nixie: ctx.stub.nixie,
  });

  const result = await rendered.findByRole('region', { name: 'Result' });

  expect(result.textContent).toBe('ResultThis has not finished.');
});

test('it keeps the action input when its result expired', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.result', {
    result: {
      kind: 'failed',
      actionID: 'action-1',
      reason:
        'the result of this action expired: it is old enough that it was removed, which is no error',
    },
    input: { kind: 'present', value: { program: 'a = 9' } },
  });

  const rendered = render(
    <ActionContents actionID="action-1" offersForget shows="input-and-result" />,
    { nixie: ctx.stub.nixie },
  );

  const result = await rendered.findByRole('region', { name: 'Result' });

  expect(result).toHaveTextContent(
    'The result of this action expired: it is old enough that it was removed, which is no error.',
  );

  expect(rendered.getByRole('region', { name: 'Input' })).toHaveTextContent('a = 9');
  expect(rendered.getByRole('button', { name: 'Tool actions' })).toBeVisible();
});

test('it keeps what an action was given and returned when reading it again fails', async () => {
  const ctx = setupTest();

  const rendered = render(<ActionContents actionID="action-1" shows="input-and-result" />, {
    nixie: ctx.stub.nixie,
  });

  await rendered.findByText('nine', { exact: false });

  ctx.stub.updateResult('kernel.result', { kind: 'unreachable', operation: 'kernel.result' });

  reconnectBrowser();

  await rendered.findByText(/^This did not load\./u);

  expect(rendered.getByRole('region', { name: 'Input' })).toHaveTextContent('a = 9');
  expect(rendered.getByRole('region', { name: 'Result' })).toHaveTextContent('nine');
  expect(rendered.getByRole('button', { name: 'Try again' })).toBeVisible();
});
