import { expect, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { agentsModule } from '../../modules/index.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { modelsModule } from './models-module.ts';
import { ModelsPage } from './models-page.tsx';
import { buildMockConnection } from './test-utils/build-mock-connection.ts';
import { buildMockModel } from './test-utils/build-mock-model.ts';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';
import type { ModelsRead } from './types.ts';

function setupTest(path: string, read: Partial<ModelsRead>) {
  const models: ModelsRead = {
    providers: [buildMockProvider()],
    connections: [],
    conversation: { choice: null, waiting: null },
    small: null,
    agentModels: {},
    contextWindows: { conversation: null },
    copies: null,
    issues: [],
    ...read,
  };

  const stub = buildStubNixie({
    'models.read': models,
    'models.read-sign-in': null,
    'models.connect': { connectionID: 'grove', pending: false },
    'models.allow': null,
    'models.revoke': null,
    'models.replace': null,
    'models.disconnect': true,
    'models.choose': null,
    'models.set-model': null,
    'models.keep-copies': { isOn: true, untilMs: null },
  });

  return {
    stub,
    models,
    user: userEvent.setup(),
    page: renderLivePages({ module: modelsModule, path, stub }),
    readPresses: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
  };
}

test('it skips the account picker for an injected model without a credential', async () => {
  const ctx = setupTest('/models', {
    providers: [buildMockProvider({ connect: 'none', asks: null, purposes: [] })],
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      waiting: null,
    },
  });

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  const form = within(section);

  expect(form.getByLabelText('Model')).toHaveDisplayValue('Pear 1');
  expect(form.queryByLabelText('Account')).toBeNull();
});

test('it saves a choice on a second account for the same model without enabling it', async () => {
  const ctx = setupTest('/models', {
    connections: [
      buildMockConnection({ permissions: ['conversation'] }),
      buildMockConnection({ connectionID: 'willows', label: 'Willows' }),
    ],
    conversation: {
      choice: {
        provider: 'orchard',
        connectionID: 'grove',
        model: 'pear-1',
        effort: 'high',
        cacheFor: 'hour',
      },
      waiting: null,
    },
  });

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  const form = within(section);

  await ctx.user.selectOptions(form.getByLabelText('Account'), 'willows');

  expect(form.getByText('Conversation is off for Willows.')).toBeVisible();

  await ctx.user.click(form.getByRole('button', { name: 'Save' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'models.choose',
      input: {
        conversation: {
          provider: 'orchard',
          connectionID: 'willows',
          model: 'pear-1',
          effort: 'high',
        },
      },
    },
  ]);
});

test('it chooses the model you pick for the conversation, at its usual effort', async () => {
  const ctx = setupTest('/models', {});

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  const form = within(section);

  await ctx.user.selectOptions(form.getByLabelText('Model'), 'Pear 1');
  await ctx.user.click(form.getByRole('button', { name: 'Save' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'models.choose',
      input: { conversation: { provider: 'orchard', model: 'pear-1', effort: 'medium' } },
    },
  ]);
});

test('it promises no summary when you pick a model at another provider', async () => {
  const ctx = setupTest('/models', {
    providers: [
      buildMockProvider(),
      buildMockProvider({
        id: 'meadow',
        name: 'The meadow',
        models: [
          buildMockModel({ id: 'plum-2', name: 'Plum 2', efforts: ['medium'], prices: null }),
        ],
      }),
    ],
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      waiting: null,
    },
  });

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  const form = within(section);

  await ctx.user.selectOptions(form.getByLabelText('Model'), 'Plum 2');

  expect({
    canSave: !form.getByRole('button', { name: 'Save' }).hasAttribute('disabled'),
    note: form.queryByRole('note'),
  }).toStrictEqual({ canSave: true, note: null });
});

test('it shows why the conversation waits', async () => {
  const ctx = setupTest('/models', {
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      waiting: 'The orchard isn’t connected.',
    },
  });

  const alert = await ctx.page.findByRole('alert');

  expect(alert).toHaveTextContent('The orchard isn’t connected.');
});

test('it requests long caching, and pins the one provider behind the model', async () => {
  const ctx = setupTest('/models', {
    providers: [buildMockProvider({ models: [buildMockModel({ canPinUpstream: true })] })],
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      waiting: null,
    },
  });

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  const form = within(section);

  expect(form.queryByText('More settings')).toBeNull();

  await ctx.user.selectOptions(form.getByLabelText('Prompt cache preference'), 'hour');
  await ctx.user.type(form.getByLabelText('Upstream provider'), 'grove');
  await ctx.user.click(form.getByRole('button', { name: 'Save' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'models.choose',
      input: {
        conversation: {
          provider: 'orchard',
          model: 'pear-1',
          effort: 'medium',
          cacheFor: 'hour',
          upstream: 'grove',
        },
      },
    },
  ]);
});

test('it sets a window alone, and takes none that the model can’t hold', async () => {
  const ctx = setupTest('/models', {
    providers: [buildMockProvider()],
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      waiting: null,
    },
  });

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  const form = within(section);
  const field = form.getByLabelText(/^Most tokens/u);
  const use = form.getByRole('button', { name: 'Save' });

  await ctx.user.type(field, '100001');

  const over = use.hasAttribute('disabled');

  await ctx.user.clear(field);
  await ctx.user.type(field, '0');

  const under = use.hasAttribute('disabled');

  await ctx.user.clear(field);
  await ctx.user.type(field, '60000');
  await ctx.user.click(use);

  expect({ over, under, presses: ctx.readPresses() }).toStrictEqual({
    over: true,
    under: true,
    presses: [{ operation: 'models.choose', input: { contextWindows: { conversation: 60_000 } } }],
  });
});

test('it suggests an unused name until you edit it and never overwrites your words', async () => {
  const ctx = setupTest('/models', {
    providers: [
      buildMockProvider({
        models: [buildMockModel(), buildMockModel({ id: 'citrus/gold-v4.1', name: 'Gold v4.1' })],
      }),
    ],
    agentModels: {
      'pear-1': {
        choice: { provider: 'orchard', model: 'pear-1', effort: 'high' },
        about: 'Long stories.',
        waiting: null,
      },
    },
  });

  const add = await ctx.page.findByRole('button', { name: 'Add a model for agents' });

  await ctx.user.click(add);

  const dialog = within(ctx.page.getByRole('dialog', { name: 'Add a model for agents' }));
  const model = dialog.getByLabelText('Model');
  const name = dialog.getByLabelText('Name');

  expect(model).toHaveFocus();

  await ctx.user.selectOptions(model, 'Pear 1');

  expect(name).toHaveValue('pear-1-2');

  await ctx.user.selectOptions(model, 'Gold v4.1');

  expect(name).toHaveValue('gold-v4-1');

  await ctx.user.clear(name);
  await ctx.user.type(name, 'story');
  await ctx.user.selectOptions(model, 'Pear 1');

  expect(name).toHaveValue('story');

  await ctx.user.keyboard('{Escape}');

  expect(ctx.readPresses()).toHaveLength(0);
  expect(add).toHaveFocus();
});

test('it finds a named model by the active agent who prefers it without changing access', async () => {
  const choice = { provider: 'orchard', model: 'pear-1', effort: 'high' };
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'models.read': {
      providers: [buildMockProvider()],
      connections: [],
      conversation: { choice: null, waiting: null },
      small: null,
      agentModels: {
        brief: { choice, about: 'Short stories.', waiting: null },
        careful: { choice, about: 'Long stories.', waiting: null },
      },
      contextWindows: { conversation: null },
      copies: null,
      issues: [],
    },
    'agents.list': {
      defaultAgentID: 'one',
      agents: [
        { agentID: 'one', name: 'Robin', model: 'careful', state: 'active' },
        { agentID: 'two', name: 'Wren', model: 'brief', state: 'retired' },
      ],
    },
  });

  const page = renderWithRouter(<ModelsPage />, {
    nixie: stub.nixie,
    modules: [modelsModule, agentsModule],
  });

  await page.findByText('Preferred by Robin');

  const search = page.getByRole('searchbox', { name: 'Find a model' });

  await user.type(search, 'robin');

  expect(page.getByRole('listitem', { name: 'careful' })).toBeVisible();
  expect(page.queryByRole('listitem', { name: 'brief' })).toBeNull();

  await user.clear(search);
  await user.type(search, 'wren');

  expect(page.getByText('No models match your search.')).toBeVisible();
  expect(stub.calls.filter((call) => call.clientActionID !== undefined)).toHaveLength(0);
});

test('it saves a model that agents can choose', async () => {
  const ctx = setupTest('/models', {});

  const add = await ctx.page.findByRole('button', { name: 'Add a model for agents' });

  await ctx.user.click(add);

  const form = within(ctx.page.getByRole('form', { name: 'Add a model for agents' }));

  await ctx.user.type(form.getByLabelText(/^Name/u), 'swift');
  await ctx.user.selectOptions(form.getByLabelText('Model'), 'Pear 1');
  await ctx.user.type(form.getByLabelText(/^What it is for/u), 'For short replies.');
  await ctx.user.click(form.getByRole('button', { name: 'Save model' }));
  await ctx.page.findByRole('button', { name: 'Add a model for agents' });

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'models.choose',
      input: {
        agentModels: {
          swift: {
            choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
            about: 'For short replies.',
          },
        },
      },
    },
  ]);
});

test('it saves over no model for agents that has the name already', async () => {
  const ctx = setupTest('/models', {
    agentModels: {
      careful: {
        choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
        about: 'For a plan.',
        waiting: null,
      },
    },
  });

  const add = await ctx.page.findByRole('button', { name: 'Add a model for agents' });

  await ctx.user.click(add);

  const form = within(ctx.page.getByRole('form', { name: 'Add a model for agents' }));

  await ctx.user.type(form.getByLabelText(/^Name/u), 'careful');
  await ctx.user.selectOptions(form.getByLabelText('Model'), 'Pear 1');
  await ctx.user.type(form.getByLabelText(/^What it is for/u), 'For a review.');

  expect([
    form.getByRole('alert').textContent,
    form.getByRole('button', { name: 'Save model' }).hasAttribute('disabled'),
  ]).toStrictEqual(['You already have a model named careful.', true]);
});

test('it changes what a model for agents is for, and keeps the rest', async () => {
  const ctx = setupTest('/models', {
    agentModels: {
      careful: {
        choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
        about: 'For a plan.',
        waiting: null,
      },
    },
  });

  const change = await ctx.page.findByRole('button', { name: 'Edit careful' });

  await ctx.user.click(change);

  const form = within(ctx.page.getByRole('form', { name: 'Edit careful' }));

  await ctx.user.type(form.getByLabelText(/^What it is for/u), ' Slow.');
  await ctx.user.click(form.getByRole('button', { name: 'Save model' }));

  await waitFor(() => {
    expect(ctx.readPresses()).toStrictEqual([
      {
        operation: 'models.choose',
        input: {
          agentModels: {
            careful: {
              choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
              about: 'For a plan. Slow.',
            },
          },
        },
      },
    ]);
  });
});

test('it says that a thread using the model waits before you remove it', async () => {
  const ctx = setupTest('/models', {
    agentModels: {
      careful: {
        choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
        about: 'For a plan.',
        waiting: null,
      },
    },
  });

  const remove = await ctx.page.findByRole('button', { name: 'Actions for careful' });

  await ctx.user.click(remove);
  await ctx.user.click(ctx.page.getByRole('menuitem', { name: 'Remove' }));

  const confirmation = ctx.page.getByRole('dialog', { name: 'Remove careful?' });
  const text = confirmation.textContent;

  await ctx.user.click(within(confirmation).getByRole('button', { name: 'Remove' }));

  expect({ text, presses: ctx.readPresses() }).toStrictEqual({
    text: expect.stringContaining('A thread that uses it waits'),
    presses: [{ operation: 'models.choose', input: { agentModels: { careful: null } } }],
  });
});

test.each([
  { button: 'Keep for 24 hours', forHours: 24, copies: { isOn: false, untilMs: null } },
  { button: 'Always keep', forHours: 'always', copies: { isOn: false, untilMs: null } },
  { button: 'Stop', forHours: null, copies: { isOn: true, untilMs: 1_800_000_900_000 } },
])('it changes the copies of requests when you press $button', async (row) => {
  const ctx = setupTest('/models', { copies: row.copies });

  const button = await ctx.page.findByRole('button', { name: row.button });

  await ctx.user.click(button);

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'models.keep-copies', input: { forHours: row.forHours } },
  ]);
});

test.each([
  { button: 'Stop and delete the copies', copies: { isOn: true, untilMs: null } },
  { button: 'Delete the copies', copies: { isOn: false, untilMs: null } },
])('it deletes the copies of requests once you confirm $button', async (row) => {
  const ctx = setupTest('/models', { copies: row.copies });

  const open = await ctx.page.findByRole('button', { name: 'Request copy actions' });

  await ctx.user.click(open);
  await ctx.user.click(ctx.page.getByRole('menuitem', { name: row.button }));

  const before = ctx.readPresses();

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Delete' }));

  await waitFor(() => {
    expect(ctx.page.queryByRole('dialog')).toBeNull();
  });

  expect({ before, after: ctx.readPresses() }).toStrictEqual({
    before: [],
    after: [{ operation: 'models.keep-copies', input: { forHours: null, drop: true } }],
  });
});

test('it deletes no copies when you press Keep', async () => {
  const ctx = setupTest('/models', { copies: { isOn: true, untilMs: null } });

  const open = await ctx.page.findByRole('button', { name: 'Request copy actions' });

  await ctx.user.click(open);
  await ctx.user.click(ctx.page.getByRole('menuitem', { name: 'Stop and delete the copies' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Keep' }));

  expect(ctx.page.queryByRole('button', { name: 'Delete' })).toBeNull();
  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it offers no copies where the deployment keeps none', async () => {
  const ctx = setupTest('/models', { copies: null });

  await ctx.page.findByRole('form', { name: 'Conversation' });

  expect(ctx.page.queryByRole('heading', { name: 'Copies of requests' })).toBeNull();
});

test('it restores the saved model and token limit when you discard the draft', async () => {
  const ctx = setupTest('/models', {
    providers: [buildMockProvider()],
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      waiting: null,
    },
    contextWindows: { conversation: 50_000 },
  });

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  const form = within(section);

  await ctx.user.selectOptions(form.getByLabelText('Effort'), 'high');
  await ctx.user.clear(form.getByLabelText('Most tokens in one request'));
  await ctx.user.click(form.getByRole('button', { name: 'Discard changes' }));

  expect({
    effort: form.getByLabelText('Effort'),
    limit: form.getByLabelText('Most tokens in one request'),
    writes: ctx.readPresses(),
  }).toStrictEqual({
    effort: expect.objectContaining({ value: 'medium' }),
    limit: expect.objectContaining({ value: '50000' }),
    writes: [],
  });
});

test('it shows when the model holds fewer tokens than the saved limit', async () => {
  const ctx = setupTest('/models', {
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      waiting: null,
    },
    contextWindows: { conversation: 180_000 },
  });

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  expect(section).toHaveTextContent(
    'This model holds 100,000. Your limit of 180,000 still applies to larger models.',
  );
});

test('it never sends a model change alongside an invalid token limit', async () => {
  const ctx = setupTest('/models', {});

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  const form = within(section);

  await ctx.user.selectOptions(form.getByLabelText('Model'), 'Pear 1');
  await ctx.user.type(form.getByLabelText('Most tokens in one request'), '100001');

  // userEvent cannot press the disabled button. Exercise the form’s own submit guard.
  fireEvent.submit(section);

  await ctx.user.tab();

  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it shows the rates for a long prompt before you save the model', async () => {
  const ctx = setupTest('/models', {
    providers: [
      buildMockProvider({
        models: [
          buildMockModel({
            prices: {
              input: 2,
              output: 9,
              longPrompt: { overTokens: 45_000, input: 4, output: 12 },
            },
          }),
        ],
      }),
    ],
  });

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  await ctx.user.selectOptions(within(section).getByLabelText('Model'), 'Pear 1');

  expect(section).toHaveTextContent(
    'A prompt over 45,000 tokens costs $4 in and $12 out per million tokens.',
  );
});

test('it cancels deleting saved requests with Escape', async () => {
  const ctx = setupTest('/models', { copies: { isOn: true, untilMs: null } });

  const open = await ctx.page.findByRole('button', { name: 'Request copy actions' });

  await ctx.user.click(open);
  await ctx.user.click(ctx.page.getByRole('menuitem', { name: 'Stop and delete the copies' }));
  await ctx.user.keyboard('{Escape}');

  expect({
    confirm: ctx.page.queryByRole('button', { name: 'Delete' }),
    writes: ctx.readPresses(),
  }).toStrictEqual({ confirm: null, writes: [] });
});

test('it explains the current price for each cache duration', async () => {
  const ctx = setupTest('/models', {
    providers: [
      buildMockProvider({
        models: [
          buildMockModel({
            prices: { input: 2, output: 8, cachedInput: 0.2, cacheWrite: 2.5, cacheWrite1h: 4 },
          }),
        ],
      }),
    ],
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      waiting: null,
    },
  });

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  const form = within(section);

  expect(form.queryByText('More settings')).toBeNull();

  const before = form.getByText(/to read/u).textContent;

  await ctx.user.selectOptions(form.getByLabelText('Prompt cache preference'), 'hour');

  expect({ before, after: form.getByText(/to read/u).textContent }).toStrictEqual({
    before: '$0.2 to read and $2.5 to write per million tokens. The provider may ignore this.',
    after: '$0.2 to read and $4 to write per million tokens. The provider may ignore this.',
  });
});

test('it turns off the model for small requests without changing the conversation', async () => {
  const ctx = setupTest('/models', {
    small: { choice: { provider: 'orchard', model: 'pear-1', effort: 'high' }, waiting: null },
  });

  const section = await ctx.page.findByRole('form', { name: 'Working updates' });

  const form = within(section);

  await ctx.user.selectOptions(form.getByLabelText('Model'), 'Off');
  await ctx.user.click(form.getByRole('button', { name: 'Save' }));

  expect(ctx.readPresses()).toStrictEqual([{ operation: 'models.choose', input: { small: null } }]);
});

test('it links the account of each choice to its own view', async () => {
  const choice = {
    provider: 'orchard',
    connectionID: 'grove',
    model: 'pear-1',
    effort: 'medium',
  };

  const ctx = setupTest('/models', {
    connections: [buildMockConnection({ permissions: ['conversation'] })],
    conversation: { choice, waiting: null },
    agentModels: { careful: { choice, about: 'For a plan.', waiting: null } },
  });

  const links = await ctx.page.findAllByRole('link', { name: 'Grove' });

  expect(links.map((link) => link.getAttribute('href'))).toStrictEqual([
    '/model-providers?account=grove',
    '/model-providers?account=grove',
  ]);
});

test('it takes the focus to Add once the model you removed is gone', async () => {
  const ctx = setupTest('/models', {
    agentModels: {
      careful: {
        choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
        about: 'For a plan.',
        waiting: null,
      },
    },
  });

  const actions = await ctx.page.findByRole('button', { name: 'Actions for careful' });

  await ctx.user.click(actions);
  await ctx.user.click(ctx.page.getByRole('menuitem', { name: 'Remove' }));

  ctx.stub.updateValue('models.read', { ...ctx.models, agentModels: {} });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Remove' }));

  await waitFor(() => {
    expect(ctx.page.queryByRole('listitem', { name: 'careful' })).toBeNull();
  });

  await waitFor(() => {
    expect(ctx.page.getByRole('button', { name: 'Add a model for agents' })).toHaveFocus();
  });
});
