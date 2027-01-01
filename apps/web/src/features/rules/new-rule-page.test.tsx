import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { NewRulePage } from './new-rule-page.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'kernel.actors': [{ id: 'actor-assistant', role: 'assistant', label: 'the assistant' }],
    'rules.list': [],
    'rules.change': { rule: 'rul_9m3x', version: 1 },
  });

  return {
    ...stub,
    user: userEvent.setup(),
    rendered: renderWithRouter(<NewRulePage />, {
      modules: [
        {
          name: 'garden',
          readZone: () => Promise.resolve('Europe/London'),
        },
      ],
      nixie: stub.nixie,
    }),
    readChanges: () => stub.calls.filter((call) => call.operation === 'rules.change'),
  };
}

test('it clears a test problem after you correct the action without saving or running it', async () => {
  const ctx = setupTest();

  const name = await ctx.rendered.findByLabelText('Name');

  await ctx.user.type(name, 'Water the beds');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Test' }));

  expect(ctx.rendered.getByRole('alert')).toHaveTextContent('Name the operation');

  await ctx.user.type(ctx.rendered.getByLabelText('Operation'), 'garden.water');

  expect(ctx.rendered.queryByRole('alert')).toBeNull();
  expect(ctx.readChanges()).toHaveLength(0);
  expect(ctx.calls.filter((call) => call.operation === 'rules.test')).toHaveLength(0);
});

test('it copies a single action into the sample only when asked and leaves a wildcard out', async () => {
  const ctx = setupTest();

  const name = await ctx.rendered.findByLabelText('Name');

  await ctx.user.type(name, 'Water plants');

  const actions = ctx.rendered.getByLabelText(/^Actions/u);

  await ctx.user.type(actions, 'garden.water');

  const operation = ctx.rendered.getByLabelText('Operation');

  expect(operation).toHaveValue('');

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Use garden.water' }));

  expect(operation).toHaveValue('garden.water');

  await ctx.user.clear(actions);
  await ctx.user.type(actions, 'garden.*');
  await ctx.user.clear(operation);

  expect(ctx.rendered.queryByRole('button', { name: 'Use garden.*' })).toBeNull();
  expect(ctx.readChanges()).toHaveLength(0);
});

test('it writes the rule you filled in, and opens its page', async () => {
  const ctx = setupTest();

  const name = await ctx.rendered.findByLabelText('Name');

  await ctx.user.type(name, 'seeds from one shop');
  await ctx.user.type(ctx.rendered.getByLabelText(/^Actions/u), 'wallet.pay');
  await ctx.user.type(ctx.rendered.getByLabelText(/^Part of/u), 'tasks.run{Enter}garden.bed bed-1');
  await ctx.user.type(ctx.rendered.getByLabelText(/^Places/u), 'origin https://seeds.example');
  await ctx.user.type(ctx.rendered.getByLabelText(/^Price at most/u), '20');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Add a check' }));
  await ctx.user.type(ctx.rendered.getByLabelText('Check 1 argument'), 'account');
  await ctx.user.type(ctx.rendered.getByLabelText('Check 1 value'), 'garden');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.rendered.router.state.location.pathname).toBe('/rules/rul_9m3x');
  });

  expect(ctx.readChanges().map((call) => call.input)).toStrictEqual([
    {
      kind: 'write',
      body: {
        name: 'seeds from one shop',
        ruling: 'allow',
        effects: ['wallet.pay'],
        cause: ['tasks.run'],
        subjects: [{ type: 'garden.bed', id: 'bed-1' }],
        impact: {
          destinations: [{ kind: 'origin', in: ['https://seeds.example'] }],
          price: { atMost: 20 },
        },
        checks: [{ arg: 'account', op: 'eq', value: 'garden' }],
      },
    },
  ]);
});

test('it sends a press again under the same ID after nixie gave no answer, so one rule is written', async () => {
  const ctx = setupTest();

  ctx.updateResult('rules.change', { kind: 'stopped', hasBegun: false });

  const name = await ctx.rendered.findByLabelText('Name');

  await ctx.user.type(name, 'seeds');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save' }));
  await ctx.rendered.findByRole('alert');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.readChanges()).toHaveLength(2);
  });

  expect(new Set(ctx.readChanges().map((call) => call.clientActionID)).size).toBe(1);
});

test('it saves no rule without a name', async () => {
  const ctx = setupTest();

  await ctx.rendered.findByText('Give the rule a name.');

  expect(ctx.rendered.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
});

test('it tests a new rule beside the rules in force', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.test', {
    current: { kind: 'ask', text: 'no rule allows wallet.pay', credits: [] },
    draft: {
      kind: 'allow',
      text: 'your draft allows it',
      credits: [{ rule: 'draft', version: 1, isDraft: true }],
      words: { words: 'Allow wallet.pay.' },
    },
    issues: [],
  });

  const name = await ctx.rendered.findByLabelText('Name');

  await ctx.user.type(name, 'seeds');
  await ctx.user.type(ctx.rendered.getByLabelText('Operation'), 'wallet.pay');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Test' }));

  const result = await ctx.rendered.findByLabelText('Test result');

  const tests = ctx.calls.filter((call) => call.operation === 'rules.test');

  expect({ text: result.textContent, drafts: tests.map((call) => call.input) }).toStrictEqual({
    text: 'With the rules in forceAsks you first: no rule allows wallet.pay.With your draftAllowed: your draft allows it. Decided by your draft (version 1).',
    drafts: [expect.objectContaining({ draft: { body: { name: 'seeds', ruling: 'allow' } } })],
  });
});

test('it writes a rule for the agent you tick, by the ID a rule names it with', async () => {
  const stub = buildStubNixie({
    'rules.list': [],
    'rules.change': { rule: 'rul_9m3x', version: 1 },
  });

  const user = userEvent.setup();

  const rendered = renderWithRouter(<NewRulePage />, {
    modules: [
      {
        name: 'garden',
        readZone: () => Promise.resolve('Europe/London'),
        useThreadAgents: () => ({
          agents: [
            {
              agentID: 'agent-aster',
              shortID: 'agn_4t9q',
              name: 'Aster',
              state: 'active',
              isOriginal: true,
            },
          ],
          isError: false,
          refetch: () => {},
        }),
      },
    ],
    nixie: stub.nixie,
  });

  const nameBox = await rendered.findByLabelText('Name');

  await user.type(nameBox, 'ask before notes');
  await user.click(rendered.getByLabelText('Aster'));
  await user.click(rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(
      stub.calls.filter((call) => call.operation === 'rules.change').map((call) => call.input),
    ).toStrictEqual([
      {
        kind: 'write',
        body: { name: 'ask before notes', ruling: 'allow', agents: ['agn_4t9q'] },
      },
    ]);
  });
});
