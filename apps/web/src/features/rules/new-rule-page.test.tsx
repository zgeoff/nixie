import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { NewRulePage } from './new-rule-page.tsx';

function setupTest(effects: OutputOf<'rules.list-effects'> = []) {
  const stub = buildStubNixie({
    'kernel.actors': [{ id: 'actor-assistant', role: 'assistant', label: 'the assistant' }],
    'rules.list': [],
    'rules.list-effects': effects,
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
  const ctx = setupTest([{ effect: 'garden.water', operations: ['garden.water'] }]);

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
  await ctx.user.type(ctx.rendered.getByLabelText(/^Part of/u), 'code.run{Enter}garden.bed bed-1');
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
        cause: ['code.run'],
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

test('it combines selected effect and impact limits with an exact pattern and no outside destination', async () => {
  const ctx = setupTest([{ effect: 'garden.read', operations: ['garden.visit'] }]);

  const name = await ctx.rendered.findByLabelText('Name');

  await ctx.user.type(name, 'Local plants');
  await ctx.user.type(ctx.rendered.getByLabelText(/^Actions/u), 'orchard.*');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Find an action' }));

  const effect = await ctx.rendered.findByRole('checkbox', { name: 'garden.read' });

  await ctx.user.click(effect);
  await ctx.user.keyboard('{Escape}');
  await ctx.user.selectOptions(ctx.rendered.getByLabelText('Data changes'), 'no');
  await ctx.user.selectOptions(ctx.rendered.getByLabelText('Reversibility'), 'yes');
  await ctx.user.click(ctx.rendered.getByRole('checkbox', { name: 'No outside destination' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.readChanges().map((call) => call.input)).toStrictEqual([
      {
        kind: 'write',
        body: {
          name: 'Local plants',
          ruling: 'allow',
          effects: ['orchard.*', 'garden.read'],
          impact: { changesData: false, undoable: true, destinations: 'none' },
        },
      },
    ]);
  });
});

test('it saves no rule without a name', async () => {
  const ctx = setupTest();

  await ctx.rendered.findByText('Give the rule a name.');

  expect(ctx.rendered.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
});

test('it keeps hand-written actions when nixie lists no effects', async () => {
  const ctx = setupTest();

  const actions = await ctx.rendered.findByLabelText(/^Actions/u);

  await ctx.user.type(ctx.rendered.getByLabelText('Name'), 'Planting');
  await ctx.user.type(actions, 'garden.sow');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Find an action' }));
  await ctx.rendered.findByText(/^No effects found/u);

  const search = ctx.rendered.getByRole('searchbox', { name: 'Search operations and effects' });

  await ctx.user.type(search, 'garden{Escape}');

  expect(search).toHaveValue('');

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Close action list' }));

  expect(actions).toHaveValue('garden.sow');
  expect(ctx.rendered.queryByRole('button', { name: 'Use garden.sow' })).toBeNull();

  await ctx.user.type(ctx.rendered.getByLabelText('Operation'), 'garden.plant');

  expect(ctx.rendered.getByLabelText('Operation')).toHaveValue('garden.plant');
  expect(ctx.readChanges()).toHaveLength(0);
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
    'rules.list-effects': [],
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

test('it lets you choose an exact action to test from a draft with several patterns', async () => {
  const ctx = setupTest([
    { effect: 'garden.sow', operations: ['garden.sow'] },
    { effect: 'garden.prune', operations: ['garden.trim'] },
  ]);

  const name = await ctx.rendered.findByLabelText('Name');

  await ctx.user.type(name, 'Greenhouse');

  await ctx.user.type(
    ctx.rendered.getByLabelText(/^Actions/u),
    'garden.*{Enter}garden.prune{Enter}garden.sow',
  );

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Use garden.sow' }));

  expect(ctx.rendered.getByLabelText('Operation')).toHaveValue('garden.sow');
  expect(ctx.rendered.getByRole('button', { name: 'Use garden.trim' })).toBeInTheDocument();
  expect(ctx.rendered.queryByRole('button', { name: 'Use garden.prune' })).toBeNull();
  expect(ctx.rendered.queryByRole('button', { name: 'Use garden.*' })).toBeNull();
  expect(ctx.readChanges()).toHaveLength(0);
});

test('it explains all the effects tested together for a selected or typed operation', async () => {
  const ctx = setupTest([
    { effect: 'garden.water', operations: ['garden.tend'] },
    { effect: 'garden.prune', operations: ['garden.tend'] },
  ]);

  const name = await ctx.rendered.findByLabelText('Name');

  await ctx.user.type(name, 'Hedge care');
  await ctx.user.type(ctx.rendered.getByLabelText(/^Actions/u), 'garden.prune{Enter}garden.water');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Use garden.tend' }));

  const operation = ctx.rendered.getByLabelText('Operation');

  expect(ctx.rendered.getByText(/^This sample assumes/u)).toHaveTextContent(
    'This sample assumes garden.water and garden.prune together. A real action can use fewer effects.',
  );

  await ctx.user.clear(operation);

  expect(ctx.rendered.queryByText(/^This sample assumes/u)).toBeNull();

  await ctx.user.type(operation, 'garden.tend');

  expect(ctx.rendered.getByText(/^This sample assumes/u)).toBeInTheDocument();
});

test('it finds an assistant effect by one operation and shows every operation that shares it', async () => {
  const ctx = setupTest([
    { effect: 'journal.write', operations: ['journal.append', 'journal.replace'] },
    { effect: 'garden.poll', operations: [] },
  ]);

  const name = await ctx.rendered.findByLabelText('Name');

  await ctx.user.type(name, 'Journal updates');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Find an action' }));
  await ctx.user.type(ctx.rendered.getByRole('searchbox'), 'APPEND');

  const add = await ctx.rendered.findByRole('checkbox', { name: 'journal.write' });

  expect(ctx.rendered.getByText(/journal.append and journal.replace/u)).toBeInTheDocument();
  expect(ctx.rendered.queryByText('Background work')).toBeNull();

  await ctx.user.click(add);

  expect(ctx.rendered.getByLabelText(/^Actions/u)).toHaveValue('journal.write');
  expect(add).toBeChecked();

  expect(
    ctx.rendered
      .getAllByRole('button', { name: /^Use journal/u })
      .map((button) => button.textContent),
  ).toStrictEqual(['Use journal.append', 'Use journal.replace']);

  expect(ctx.lists.count).toBe(0);
});

test('it adds background work without inventing a sample operation', async () => {
  const ctx = setupTest([{ effect: 'garden.poll', operations: [] }]);

  const name = await ctx.rendered.findByLabelText('Name');

  await ctx.user.type(name, 'Garden updates');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Find an action' }));
  await ctx.rendered.findByText('Background work');
  await ctx.user.click(ctx.rendered.getByRole('checkbox', { name: 'garden.poll' }));

  expect(ctx.rendered.getByLabelText(/^Actions/u)).toHaveValue('garden.poll');
  expect(ctx.rendered.queryByRole('button', { name: /^Use /u })).toBeNull();
});

test('it picks up a newly installed effect when you reopen the list', async () => {
  const ctx = setupTest();

  const open = await ctx.rendered.findByRole('button', { name: 'Find an action' });

  await ctx.user.click(open);
  await ctx.rendered.findByText(/^No effects found/u);
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Close action list' }));

  ctx.updateValue('rules.list-effects', [{ effect: 'garden.pick', operations: ['garden.pick'] }]);

  await ctx.user.click(open);

  const add = await ctx.rendered.findByRole('checkbox', { name: 'garden.pick' });

  expect(add).toBeEnabled();
});

test('it keeps manual entry available when the installation has no effect list', async () => {
  const ctx = setupTest();

  ctx.updateResult('rules.list-effects', { kind: 'unreachable', operation: 'rules.list-effects' });

  const name = await ctx.rendered.findByLabelText('Name');

  await ctx.user.type(name, 'Orchard');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Find an action' }));
  await ctx.rendered.findByText(/enter effects manually/u);
  await ctx.user.type(ctx.rendered.getByLabelText(/^Actions/u), 'garden.pick');
  await ctx.user.type(ctx.rendered.getByLabelText('Operation'), 'garden.collect');

  expect(ctx.rendered.queryByRole('button', { name: /^Use /u })).toBeNull();
  expect(ctx.rendered.getByLabelText('Operation')).toHaveValue('garden.collect');
  expect(ctx.rendered.getByRole('button', { name: 'Save' })).toBeEnabled();
});

test('it keeps the effects it has during a refresh and after the refresh fails', async () => {
  const ctx = setupTest([{ effect: 'garden.pick', operations: ['garden.collect'] }]);

  const open = await ctx.rendered.findByRole('button', { name: 'Find an action' });

  await ctx.user.click(open);
  await ctx.rendered.findByRole('checkbox', { name: 'garden.pick' });
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Close action list' }));

  ctx.updateResult('rules.list-effects', { kind: 'stopped', hasBegun: false });

  const refresh = ctx.hold('rules.list-effects');

  await ctx.user.click(open);

  const during = ctx.rendered.queryAllByRole('checkbox', { name: 'garden.pick' }).length;

  ctx.release('rules.list-effects');
  refresh.resolve();

  await ctx.rendered.findByRole('button', { name: 'Try again' });

  expect({
    during,
    after: ctx.rendered.queryAllByRole('checkbox', { name: 'garden.pick' }).length,
  }).toStrictEqual({ during: 1, after: 1 });
});

test('it explains a manual sample while the effect list loads and after it fails', async () => {
  const ctx = setupTest();
  const pending = ctx.hold('rules.list-effects');

  ctx.updateResult('rules.list-effects', { kind: 'unreachable', operation: 'rules.list-effects' });

  ctx.updateValue('rules.test', {
    current: { kind: 'ask', text: 'no matching rule', credits: [] },
    draft: {
      kind: 'allow',
      text: 'draft matches',
      credits: [{ rule: 'draft', version: 1, isDraft: true }],
      words: { words: 'Allow any action.' },
    },
    issues: [],
  });

  const name = await ctx.rendered.findByLabelText('Name');

  await ctx.user.type(name, 'Planters');
  await ctx.user.type(ctx.rendered.getByLabelText('Operation'), 'garden.plant');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Test' }));
  await ctx.rendered.findByLabelText('Test result');

  const loading = ctx.rendered.queryByText(/still loading the exact list/u)?.textContent;

  ctx.release('rules.list-effects');
  pending.resolve();

  const failed = await ctx.rendered.findByText(/couldn’t load the exact list/u);

  expect({ loading, failed: failed.textContent }).toStrictEqual({
    loading: expect.stringContaining('This sample assumes all declared effects together.'),
    failed: expect.stringContaining('This sample assumes all declared effects together.'),
  });

  expect(ctx.rendered.getByLabelText('Test result')).toBeInTheDocument();
});

test('it offers only confirmed samples after you retry a failed effect list', async () => {
  const ctx = setupTest();

  ctx.updateResult('rules.list-effects', { kind: 'stopped', hasBegun: false });

  const name = await ctx.rendered.findByLabelText('Name');

  await ctx.user.type(name, 'Planting');
  await ctx.user.type(ctx.rendered.getByLabelText(/^Actions/u), 'garden.sow');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Find an action' }));

  const retry = await ctx.rendered.findByRole('button', { name: 'Try again' });

  ctx.updateValue('rules.list-effects', [{ effect: 'garden.sow', operations: ['garden.plant'] }]);

  const pending = ctx.hold('rules.list-effects');

  await ctx.user.click(retry);
  await ctx.rendered.findByText('Loading actions…');

  expect(ctx.rendered.queryByRole('button', { name: /^Use /u })).toBeNull();

  ctx.release('rules.list-effects');
  pending.resolve();

  await ctx.rendered.findByRole('button', { name: 'Use garden.plant' });

  expect(ctx.rendered.queryByRole('button', { name: 'Use garden.sow' })).toBeNull();
  expect(ctx.rendered.getByLabelText(/^Actions/u)).toHaveValue('garden.sow');
});
