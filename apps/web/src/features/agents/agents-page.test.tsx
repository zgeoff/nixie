import { expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import { modelsModule } from '../../modules/index.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { AgentsPage } from './agents-page.tsx';

function setupTest() {
  const stub = buildStubNixie({});

  return {
    stub,
    user: userEvent.setup(),
    collectPresses: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
  };
}

test('it starts with a single default agent and opens creation on demand', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [{ agentID: 'agent-one', name: 'Aster', state: 'active', isOriginal: true }],
    defaultAgentID: 'agent-one',
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const agents = await rendered.findByRole('list', { name: 'Agents' });

  expect(
    within(agents)
      .getAllByRole('listitem')
      .map((row) => row.textContent),
  ).toStrictEqual(['AsterDefault']);

  expect(rendered.queryByRole('form')).toBeNull();

  await ctx.user.click(rendered.getByRole('button', { name: 'Add an agent' }));

  expect(rendered.getByRole('form', { name: 'Add an agent' })).toBeInTheDocument();
});

test('it shows the model, tool choices and automatic memory setting before you edit', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      {
        agentID: 'agent-sky',
        name: 'Kite',
        state: 'active',
        isOriginal: false,
        memory: false,
        model: 'Breeze',
        tools: ['calendar_list', 'calendar_read'],
      },
    ],
    defaultAgentID: null,
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const row = await rendered.findByRole('listitem', { name: 'Kite' });

  expect(row).toHaveTextContent('Breeze · 2 tools · Auto memory off');
});

test('it sends the requested persona, instructions, model, memory and tools when adding an agent', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', { agents: [], defaultAgentID: null });
  ctx.stub.updateValue('agents.create', { agentID: 'agent-new', version: 1 });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add an agent' });

  await ctx.user.click(add);

  const form = within(rendered.getByRole('form', { name: 'Add an agent' }));

  await ctx.user.type(form.getByRole('textbox', { name: 'Name' }), 'Plover');
  await ctx.user.type(form.getByRole('textbox', { name: 'Persona' }), 'A patient tutor.');
  await ctx.user.type(form.getByRole('textbox', { name: 'Instructions' }), 'Use short examples.');
  await ctx.user.type(form.getByRole('textbox', { name: 'Preferred model' }), 'study');
  await ctx.user.click(form.getByRole('checkbox', { name: 'Memory' }));
  await ctx.user.click(form.getByRole('checkbox', { name: 'Choose tools' }));

  await ctx.user.type(
    form.getByRole('textbox', { name: 'Tools' }),
    'sketch_draw{Enter}notebook_read{Enter}notebook_read',
  );

  await ctx.user.click(form.getByRole('button', { name: 'Add agent' }));

  await waitFor(() => {
    expect(ctx.collectPresses()).toStrictEqual([
      {
        operation: 'agents.create',
        input: {
          name: 'Plover',
          persona: 'A patient tutor.',
          instructions: 'Use short examples.',
          model: 'study',
          memory: false,
          tools: ['sketch_draw', 'notebook_read'],
        },
      },
    ]);
  });
});

test('it asks for no limit on tools or memory when you leave both alone, and says what the agent gets', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', { agents: [], defaultAgentID: null });
  ctx.stub.updateValue('agents.create', { agentID: 'agent-new', version: 1 });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add an agent' });

  await ctx.user.click(add);

  const form = within(rendered.getByRole('form', { name: 'Add an agent' }));

  expect(form.getByRole('checkbox', { name: 'Memory' })).toBeChecked();

  expect(form.getByRole('checkbox', { name: 'Choose tools' })).toHaveAccessibleDescription(
    'This agent gets every tool, with each one nixie gains later.',
  );

  await ctx.user.type(form.getByRole('textbox', { name: 'Name' }), 'Plover');
  await ctx.user.click(form.getByRole('button', { name: 'Add agent' }));

  await waitFor(() => {
    expect(ctx.collectPresses()).toStrictEqual([
      { operation: 'agents.create', input: { name: 'Plover' } },
    ]);
  });
});

test('it asks for no tools when you choose tools and leave the list empty', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', { agents: [], defaultAgentID: null });
  ctx.stub.updateValue('agents.create', { agentID: 'agent-new', version: 1 });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add an agent' });

  await ctx.user.click(add);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'Plover');
  await ctx.user.click(rendered.getByRole('checkbox', { name: 'Choose tools' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Add agent' }));

  await waitFor(() => {
    expect(ctx.collectPresses()).toStrictEqual([
      { operation: 'agents.create', input: { name: 'Plover', tools: [] } },
    ]);
  });
});

test.each([
  {
    title: 'every tool to a chosen list',
    settings: { usesDefaultTools: true, tools: ['notebook_read'] },
    sent: [],
  },
  { title: 'an empty list to every tool', settings: { tools: [] }, sent: null },
] as const)('it changes $title when you save', async (row) => {
  const ctx = setupTest();

  const agent = {
    agentID: 'agent-two',
    name: 'Plover',
    state: 'active',
    isOriginal: false,
    model: null,
    memory: true,
    ...row.settings,
  } as const;

  ctx.stub.updateValue('agents.list', { defaultAgentID: null, agents: [agent] });
  ctx.stub.updateValue('agents.edit', { version: 2 });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Plover' });

  await ctx.user.click(edit);
  await ctx.user.click(rendered.getByRole('checkbox', { name: 'Choose tools' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.collectPresses()).toStrictEqual([
      { operation: 'agents.edit', input: { agentID: 'agent-two', tools: row.sent } },
    ]);
  });
});

test('it brings back the saved tools when you tick the box again', async () => {
  const ctx = setupTest();

  const agent = {
    agentID: 'agent-two',
    name: 'Plover',
    state: 'active',
    isOriginal: false,
    model: null,
    memory: true,
    tools: ['notebook_read', 'time_now'],
  } as const;

  ctx.stub.updateValue('agents.list', { defaultAgentID: null, agents: [agent] });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Plover' });

  await ctx.user.click(edit);
  await ctx.user.click(rendered.getByRole('checkbox', { name: 'Choose tools' }));
  await ctx.user.click(rendered.getByRole('checkbox', { name: 'Choose tools' }));

  expect(rendered.getByRole('textbox', { name: 'Tools' })).toHaveValue('notebook_read\ntime_now');
});

test('it asks for the accounts, skills and places you enter when adding an agent', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', { agents: [], defaultAgentID: null });

  ctx.stub.updateResult('agents.create', {
    kind: 'asked',
    actionID: 'action-create',
    questionID: 'question-create',
    shortID: 'q-create',
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add an agent' });

  await ctx.user.click(add);

  const form = within(rendered.getByRole('form', { name: 'Add an agent' }));

  await ctx.user.type(form.getByRole('textbox', { name: 'Name' }), 'Lark');
  await ctx.user.click(form.getByRole('checkbox', { name: 'Choose connected accounts' }));

  await ctx.user.type(
    form.getByRole('textbox', { name: 'Connected accounts' }),
    'art@studio.example',
  );

  await ctx.user.click(form.getByRole('checkbox', { name: 'Choose skills' }));
  await ctx.user.type(form.getByRole('textbox', { name: 'Skills' }), '  framing  {Enter}matting');
  await ctx.user.click(form.getByRole('checkbox', { name: 'Choose places' }));

  await ctx.user.type(
    form.getByRole('textbox', { name: 'Places' }),
    'address orders@prints.example',
  );

  await ctx.user.click(form.getByRole('button', { name: 'Add agent' }));

  const status = await form.findByRole('status');

  expect(status).toHaveTextContent('Open Approvals to review this request.');

  expect(ctx.collectPresses()).toStrictEqual([
    {
      operation: 'agents.create',
      input: {
        name: 'Lark',
        accounts: ['art@studio.example'],
        skills: ['framing', 'matting'],
        places: ['address orders@prints.example'],
      },
    },
  ]);
});

test('it keeps a refused draft so you can correct the name', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', { agents: [], defaultAgentID: null });

  ctx.stub.updateResult('agents.create', {
    kind: 'refused',
    actionID: 'action-create',
    refusal: { kind: 'name-taken' },
    sentence: 'Choose a different name.',
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add an agent' });

  await ctx.user.click(add);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'Plover');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add agent' }));

  const error = await rendered.findByRole('alert');

  expect(error).toHaveTextContent('Choose a different name.');
  expect(rendered.getByRole('textbox', { name: 'Name' })).toHaveValue('Plover');
});

test('it directs you to Approvals when adding an agent asks first', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', { agents: [], defaultAgentID: null });

  ctx.stub.updateResult('agents.create', {
    kind: 'asked',
    actionID: 'action-create',
    questionID: 'question-create',
    shortID: 'q-create',
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add an agent' });

  await ctx.user.click(add);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'Tern');

  const submit = rendered.getByRole('button', { name: 'Add agent' });

  await ctx.user.click(submit);

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent('Open Approvals to review this request.');
  expect(submit).toBeDisabled();
});

test('it clears model and tool overrides and disables memory when you save those changes', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    defaultAgentID: null,
    agents: [
      {
        agentID: 'agent-two',
        name: 'Plover',
        state: 'active',
        isOriginal: false,
        model: 'study',
        memory: true,
        tools: ['memory_recall'],
      },
    ],
  });

  ctx.stub.updateValue('agents.edit', { version: 2 });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Plover' });

  await ctx.user.click(edit);

  const form = within(rendered.getByRole('form', { name: 'Edit Plover' }));

  await ctx.user.clear(form.getByRole('textbox', { name: 'Preferred model' }));
  await ctx.user.click(form.getByRole('checkbox', { name: 'Memory' }));
  await ctx.user.clear(form.getByRole('textbox', { name: 'Tools' }));
  await ctx.user.click(form.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.collectPresses()).toStrictEqual([
      {
        operation: 'agents.edit',
        input: { agentID: 'agent-two', model: null, memory: false, tools: [] },
      },
    ]);
  });
});

test('it sends only the access changes and clears a saved list when you empty it', async () => {
  const ctx = setupTest();

  const agent = {
    agentID: 'agent-one',
    name: 'Lark',
    state: 'active',
    isOriginal: false,
    model: null,
    memory: false,
    tools: [],
    accounts: ['art@studio.example'],
    skills: ['framing', 'matting'],
  } as const;

  ctx.stub.updateValue('agents.list', { defaultAgentID: null, agents: [agent] });
  ctx.stub.updateValue('agents.edit', { version: 2 });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Lark' });

  await ctx.user.click(edit);

  const form = within(rendered.getByRole('form', { name: 'Edit Lark' }));
  const save = form.getByRole('button', { name: 'Save' });
  const accounts = form.getByRole('textbox', { name: 'Connected accounts' });

  expect(save).toBeDisabled();
  expect(accounts).toHaveValue('art@studio.example');
  expect(form.getByRole('textbox', { name: 'Skills' })).toHaveValue('framing\nmatting');

  await ctx.user.clear(accounts);
  await ctx.user.click(form.getByRole('checkbox', { name: 'Choose places' }));

  await ctx.user.type(
    form.getByRole('textbox', { name: 'Places' }),
    'address sales@studio.example',
  );

  await ctx.user.click(save);

  await waitFor(() => {
    expect(ctx.collectPresses()).toStrictEqual([
      {
        operation: 'agents.edit',
        input: { agentID: 'agent-one', accounts: [], places: ['address sales@studio.example'] },
      },
    ]);
  });
});

test('it asks for the usual access again when you uncheck a saved list', async () => {
  const ctx = setupTest();

  const agent = {
    agentID: 'agent-one',
    name: 'Lark',
    state: 'active',
    isOriginal: false,
    model: null,
    memory: false,
    tools: [],
    accounts: ['art@studio.example'],
    skills: [],
    places: ['host framing.example'],
  } as const;

  ctx.stub.updateValue('agents.list', { defaultAgentID: null, agents: [agent] });
  ctx.stub.updateValue('agents.edit', { version: 2 });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Lark' });

  await ctx.user.click(edit);

  const form = within(rendered.getByRole('form', { name: 'Edit Lark' }));

  await ctx.user.click(form.getByRole('checkbox', { name: 'Choose connected accounts' }));
  await ctx.user.click(form.getByRole('checkbox', { name: 'Choose skills' }));
  await ctx.user.click(form.getByRole('checkbox', { name: 'Choose places' }));
  await ctx.user.click(form.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.collectPresses()).toStrictEqual([
      {
        operation: 'agents.edit',
        input: { agentID: 'agent-one', accounts: null, skills: null, places: null },
      },
    ]);
  });
});

test.each([
  { places: ['address orders@press.example'], summary: 'address orders@press.example' },
  { places: [], summary: 'External places need approval or a rule' },
])('it shows $summary when cloning the selected agent', async (row) => {
  const ctx = setupTest();

  const agent = {
    agentID: 'agent-two',
    name: 'Plover',
    state: 'active',
    isOriginal: false,
    model: null,
    memory: false,
    tools: [],
    accounts: ['post@studio.example'],
    skills: [],
    places: row.places,
  } as const;

  ctx.stub.updateValue('agents.list', {
    defaultAgentID: null,
    agents: [agent],
  });

  ctx.stub.updateValue('agents.clone', { agentID: 'agent-copy', version: 1 });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const clone = await rendered.findByRole('button', { name: 'Clone Plover' });

  await ctx.user.click(clone);

  const form = within(rendered.getByRole('form', { name: 'Clone Plover' }));

  expect(form.getByText('post@studio.example')).toBeInTheDocument();
  expect(form.getByText(row.summary)).toBeInTheDocument();

  await ctx.user.type(form.getByRole('textbox', { name: 'Name' }), 'Tern');
  await ctx.user.click(form.getByRole('button', { name: 'Clone agent' }));

  await waitFor(() => {
    expect(ctx.collectPresses()).toStrictEqual([
      { operation: 'agents.clone', input: { agentID: 'agent-two', name: 'Tern' } },
    ]);
  });
});

test('it says that a clone gets every tool when the agent it copies has them', async () => {
  const ctx = setupTest();

  const agent = {
    agentID: 'agent-two',
    name: 'Plover',
    state: 'active',
    isOriginal: false,
    model: null,
    memory: true,
    tools: ['notebook_read'],
    usesDefaultTools: true,
  } as const;

  ctx.stub.updateValue('agents.list', { defaultAgentID: null, agents: [agent] });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const clone = await rendered.findByRole('button', { name: 'Clone Plover' });

  await ctx.user.click(clone);

  expect(rendered.getByText('Every tool')).toBeInTheDocument();
});

test('it follows the saved default and keeps the default agent from being retired', async () => {
  const ctx = setupTest();

  const agents = [
    {
      agentID: 'agent-one',
      name: 'Aster',
      state: 'active',
      isOriginal: true,
      model: null,
      memory: true,
      tools: [],
    },
    {
      agentID: 'agent-two',
      name: 'Plover',
      state: 'active',
      isOriginal: false,
      model: null,
      memory: false,
      tools: [],
    },
  ] as const;

  ctx.stub.updateValue('agents.list', { agents, defaultAgentID: 'agent-one' });

  ctx.stub.updateValueByInput('agents.choose-default', () => {
    ctx.stub.updateValue('agents.list', { agents, defaultAgentID: 'agent-two' });

    return { agentID: 'agent-two' };
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const choose = await rendered.findByRole('button', { name: 'Make default Plover' });

  await ctx.user.click(choose);

  const confirmation = within(
    rendered.getByRole('group', { name: 'Make Plover the default agent' }),
  );

  const refresh = ctx.stub.hold('agents.list');

  await ctx.user.click(confirmation.getByRole('button', { name: 'Make default' }));

  await waitFor(() => {
    expect(ctx.collectPresses()).toHaveLength(1);
  });

  refresh.resolve();

  const agent = within(rendered.getByRole('listitem', { name: 'Plover' }));

  const markedDefault = await agent.findByText('Default', { exact: true });

  expect(markedDefault).toBeInTheDocument();
  expect(rendered.getByRole('listitem', { name: 'Plover' })).toHaveFocus();
  expect(agent.queryByRole('button', { name: 'Retire Plover' })).toBeNull();

  expect(ctx.collectPresses()).toStrictEqual([
    { operation: 'agents.choose-default', input: { agentID: 'agent-two' } },
  ]);
});

test('it offers the models nixie can use as choices when adding an agent', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', { agents: [], defaultAgentID: null });
  ctx.stub.updateValue('agents.create', { agentID: 'agent-new', version: 1 });
  ctx.stub.updateValue('models.list', { models: [{ name: 'study', about: 'Reads slowly.' }] });

  const rendered = renderWithRouter(<AgentsPage />, {
    modules: [modelsModule],
    nixie: ctx.stub.nixie,
  });

  const add = await rendered.findByRole('button', { name: 'Add an agent' });

  await ctx.user.click(add);
  await rendered.findByRole('option', { name: 'study' });
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'Plover');

  await ctx.user.selectOptions(
    rendered.getByRole('combobox', { name: 'Preferred model' }),
    'study',
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Add agent' }));

  await waitFor(() => {
    expect(ctx.collectPresses()).toStrictEqual([
      { operation: 'agents.create', input: { name: 'Plover', model: 'study' } },
    ]);
  });
});

test('it lists the models that the agent you edit can use, and goes back to the usual model', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    defaultAgentID: null,
    agents: [
      {
        agentID: 'agent-two',
        name: 'Plover',
        state: 'active',
        isOriginal: false,
        model: 'study',
        memory: false,
        tools: [],
      },
    ],
  });

  ctx.stub.updateValue('agents.edit', { version: 2 });
  ctx.stub.updateValue('models.list', { models: [{ name: 'study', about: 'Reads slowly.' }] });

  const rendered = renderWithRouter(<AgentsPage />, {
    modules: [modelsModule],
    nixie: ctx.stub.nixie,
  });

  const edit = await rendered.findByRole('button', { name: 'Edit Plover' });

  await ctx.user.click(edit);

  await ctx.user.selectOptions(
    rendered.getByRole('combobox', { name: 'Preferred model' }),
    'The usual model',
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect({
      presses: ctx.collectPresses(),
      listedFor: ctx.stub.calls
        .filter((call) => call.operation === 'models.list')
        .map((call) => call.input),
    }).toStrictEqual({
      presses: [{ operation: 'agents.edit', input: { agentID: 'agent-two', model: null } }],
      listedFor: [{ agentID: 'agent-two' }],
    });
  });
});

test('it distinguishes usual access from empty lists when you review an agent', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      {
        agentID: 'agent-reed',
        name: 'Reed',
        state: 'active',
        isOriginal: false,
        memory: false,
        model: null,
        tools: ['files_read'],
        accounts: [],
        skills: ['sketch'],
      },
    ],
    defaultAgentID: null,
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const summary = await rendered.findByText('Review access');

  await ctx.user.click(summary);

  const details = rendered.getByRole('listitem', { name: 'Reed' });

  expect(details).toHaveTextContent('Toolsfiles_read');
  expect(details).toHaveTextContent('Connected accountsNone');
  expect(details).toHaveTextContent('Skillssketch');
  expect(details).toHaveTextContent('PlacesUsual access');
});

test('it puts the default first and keeps unavailable and retired agents after active agents', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      { agentID: 'previous', name: 'Fern', state: 'retired', isOriginal: false },
      { agentID: 'one', name: 'Wren', state: 'active', isOriginal: true },
      { agentID: 'unknown', name: null, state: 'held', isOriginal: false },
      { agentID: 'two', name: 'Brook', state: 'active', isOriginal: false },
    ],
    defaultAgentID: 'two',
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const list = await rendered.findByRole('list', { name: 'Agents' });

  expect(
    within(list)
      .getAllByRole('heading')
      .map((heading) => heading.textContent),
  ).toStrictEqual(['Brook', 'Wren', 'Unnamed agent', 'Fern']);
});

test('it finds an agent by preferred model while you type', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      { agentID: 'one', name: 'Finch', state: 'active', isOriginal: true, model: 'Orchard' },
      { agentID: 'two', name: 'Wren', state: 'active', isOriginal: false, model: null },
    ],
    defaultAgentID: 'two',
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const search = await rendered.findByRole('searchbox', { name: 'Find an agent' });

  await ctx.user.type(search, 'orch');

  expect(rendered.getByRole('listitem', { name: 'Finch' })).toBeVisible();
  expect(rendered.queryByRole('listitem', { name: 'Wren' })).toBeNull();
});

test('it puts the cursor in the name when you open the agent form', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', { agents: [], defaultAgentID: null });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add an agent' });

  await ctx.user.click(add);

  expect(rendered.getByRole('textbox', { name: 'Name' })).toHaveFocus();
});

test('it returns focus to Clone when you cancel', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      {
        agentID: 'one',
        name: 'Finch',
        state: 'active',
        isOriginal: true,
        memory: false,
        model: null,
        tools: [],
      },
    ],
    defaultAgentID: 'one',
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const clone = await rendered.findByRole('button', { name: 'Clone Finch' });

  await ctx.user.click(clone);
  await ctx.user.click(rendered.getByRole('button', { name: 'Cancel' }));

  expect(rendered.getByRole('button', { name: 'Clone Finch' })).toHaveFocus();
});

test('it keeps a draft access list when you switch to usual access and back', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', { agents: [], defaultAgentID: null });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add an agent' });

  await ctx.user.click(add);

  const choose = rendered.getByRole('checkbox', { name: 'Choose skills' });

  await ctx.user.click(choose);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Skills' }), 'stencils');
  await ctx.user.click(choose);
  await ctx.user.click(choose);

  expect(rendered.getByRole('textbox', { name: 'Skills' })).toHaveValue('stencils');
});

test('it adds a tool from the first agent without losing a tool you typed', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      {
        agentID: 'one',
        name: 'Finch',
        state: 'active',
        isOriginal: true,
        memory: false,
        model: null,
        tools: ['calendar_list', 'notebook_read'],
      },
    ],
    defaultAgentID: 'one',
  });

  ctx.stub.updateValue('agents.create', { agentID: 'new', version: 1 });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add an agent' });

  await ctx.user.click(add);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'Cove');
  await ctx.user.click(rendered.getByRole('checkbox', { name: 'Choose tools' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Tools' }), 'upload_file');
  await ctx.user.click(rendered.getByText('Tools on the first agent'));
  await ctx.user.type(rendered.getByRole('searchbox', { name: 'Find a tool' }), 'NOTE');
  await ctx.user.click(rendered.getByRole('checkbox', { name: 'notebook_read' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Add agent' }));

  await waitFor(() => {
    expect(ctx.collectPresses()).toStrictEqual([
      {
        operation: 'agents.create',
        input: { name: 'Cove', tools: ['upload_file', 'notebook_read'] },
      },
    ]);
  });
});

test.each([
  {
    button: 'Make default Wren',
    heading: 'Make Wren the default agent?',
    detail: 'Existing threads keep their agents.',
  },
  {
    button: 'Retire Wren',
    heading: 'Retire Wren?',
    detail: 'You can’t undo this.',
  },
])('it moves focus to the consequences before you confirm $button', async (row) => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      {
        agentID: 'two',
        name: 'Wren',
        state: 'active',
        isOriginal: false,
        memory: true,
        model: null,
        tools: [],
      },
    ],
    defaultAgentID: null,
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const button = await rendered.findByRole('button', { name: row.button });

  await ctx.user.click(button);

  expect(rendered.getByRole('heading', { name: row.heading })).toHaveFocus();
  expect(rendered.getByText(row.detail, { exact: false })).toBeInTheDocument();
  expect(ctx.collectPresses()).toStrictEqual([]);
});

test('it allows entering a tool search without submitting a new agent', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      {
        agentID: 'one',
        name: 'Finch',
        state: 'active',
        isOriginal: true,
        memory: true,
        model: null,
        tools: ['calendar_list'],
      },
    ],
    defaultAgentID: 'one',
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add an agent' });

  await ctx.user.click(add);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'Wren');
  await ctx.user.click(rendered.getByText('Tools on the first agent'));
  await ctx.user.type(rendered.getByRole('searchbox', { name: 'Find a tool' }), 'mint{Enter}');

  expect(rendered.getByText('No matching tools on the first agent.')).toBeInTheDocument();
  expect(ctx.collectPresses()).toStrictEqual([]);
});

test('it returns to search when the name you saved no longer matches', async () => {
  const ctx = setupTest();

  const first = {
    agentID: 'one',
    name: 'Nightingale',
    state: 'active',
    isOriginal: true,
    model: null,
    tools: [],
    memory: false,
  } as const;

  const other = { ...first, isOriginal: false, name: 'Finch', agentID: 'two' };

  ctx.stub.updateValue('agents.list', { agents: [first, other], defaultAgentID: 'one' });

  ctx.stub.updateValueByInput('agents.edit', () => {
    ctx.stub.updateValue('agents.list', {
      agents: [first, { ...other, name: 'Moorhen' }],
      defaultAgentID: 'one',
    });

    return { version: 2 };
  });

  const page = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const search = await page.findByRole('searchbox', { name: 'Find an agent' });

  await ctx.user.type(search, 'Finch');
  await ctx.user.click(page.getByRole('button', { name: 'Edit Finch' }));

  const name = page.getByRole('textbox', { name: 'Name' });

  await ctx.user.clear(name);
  await ctx.user.type(name, 'Moorhen');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));
  await page.findByText('No agents match your search.');

  await waitFor(() => {
    expect(page.queryByRole('form', { hidden: true })).toBeNull();
  });

  expect(search).toHaveFocus();
});
