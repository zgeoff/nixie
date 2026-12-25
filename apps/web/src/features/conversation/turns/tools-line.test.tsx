import { expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../../system/test-utils/render.tsx';
import { pickField } from '../../../system/utils/pick-field.ts';
import { ToolsLine } from './tools-line.tsx';

function setupTest() {
  const stub = buildStubNixie({});

  stub.updateValueByInput('kernel.result', (input) => {
    const actionID = String(pickField(input, 'actionID'));

    return {
      result: { kind: 'done', actionID, value: `result of ${actionID}`, sources: [] },
      input: { kind: 'present', value: `input of ${actionID}` },
      card: null,
    };
  });

  return {
    stub,
    user: userEvent.setup(),
    render: () =>
      render(
        <ToolsLine
          entry={{
            key: 'turn-1/tools-0',
            atMs: 1000,
            kind: 'tools',
            totals: null,
            tools: [
              { name: 'garden_soil', outcome: 'done', actionID: 'action-1', record: null },
              { name: 'garden_water', outcome: 'done', actionID: 'action-2', record: null },
              { name: 'garden_dig', outcome: 'invalid', actionID: null, record: null },
            ],
          }}
        />,
        { nixie: stub.nixie },
      ),
  };
}

test('it keeps the tools in one closed line, and reads nothing of them', () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  expect(rendered.queryByRole('list', { name: 'Tools' })).toBeNull();
  expect(ctx.stub.calls).toStrictEqual([]);
});

test('it opens one tool, and leaves the others closed', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  await ctx.user.click(rendered.getByText(/garden soil/u));

  const tool = await rendered.findByRole('button', { name: 'garden_water → done' });

  await ctx.user.click(tool);

  const result = await rendered.findByRole('region', { name: 'Result' });

  expect(result).toHaveTextContent('Resultresult of action-2');
  expect(rendered.getAllByRole('region', { name: 'Result' })).toHaveLength(1);
});

test('it offers nothing to open for a tool that began no action', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  await ctx.user.click(rendered.getByText(/garden soil/u));

  const list = await rendered.findByRole('list', { name: 'Tools' });

  expect(within(list).getAllByRole('button')).toHaveLength(2);
});

test('it cuts a long input and a long result apart, each with a button of its own', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'action-1', value: 'r'.repeat(900), sources: [] },
    input: { kind: 'present', value: 'i'.repeat(4812) },
    card: null,
  });

  const rendered = ctx.render();

  await ctx.user.click(rendered.getByText(/garden soil/u));

  const tool = await rendered.findByRole('button', { name: 'garden_soil → done' });

  await ctx.user.click(tool);

  const showAll = await rendered.findByRole('button', { name: 'Show all 4,812 characters' });

  await ctx.user.click(showAll);

  expect(rendered.getByText('i'.repeat(4812))).toBeVisible();
  expect(rendered.getByRole('button', { name: 'Show all 900 characters' })).toBeVisible();
});

test('it says that what a tool was given is forgotten', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'action-1', value: 'dry', sources: [] },
    input: { kind: 'forgotten' },
    card: null,
  });

  const rendered = ctx.render();

  await ctx.user.click(rendered.getByText(/garden soil/u));

  const tool = await rendered.findByRole('button', { name: 'garden_soil → done' });

  await ctx.user.click(tool);

  const input = await rendered.findByRole('region', { name: 'Input' });

  expect(input).toHaveTextContent('InputThis was forgotten.');
});

test('it reads the contents of a tool again on a press when they did not load', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('kernel.result', {
    kind: 'failed',
    actionID: 'a',
    reason: 'the disk is full',
  });

  const rendered = ctx.render();

  await ctx.user.click(rendered.getByText(/garden soil/u));

  const tool = await rendered.findByRole('button', { name: 'garden_soil → done' });

  await ctx.user.click(tool);

  const retry = await rendered.findByRole('button', { name: 'Load it again' });

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'action-1', value: 'dry', sources: [] },
    input: { kind: 'present', value: 'north' },
    card: null,
  });

  await ctx.user.click(retry);

  const result = await rendered.findByRole('region', { name: 'Result' });

  expect(result).toHaveTextContent('Resultdry');
});
