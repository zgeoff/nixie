import { expect, mock, test } from 'bun:test';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import {
  googleModule,
  instructionsModule,
  modelsModule,
  placesModule,
  skillsModule,
} from '../../modules/index.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { reconnectBrowser } from '../../system/test-utils/reconnect-browser.ts';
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

test('it offers every available tool even when no current agent uses it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    defaultAgentID: 'one',
    availableTools: ['notebook_read', 'calendar_list'],
    agents: [
      {
        agentID: 'one',
        name: 'Bay',
        state: 'active',
        tools: ['notebook_read'],
        memory: true,
        model: null,
      },
      {
        agentID: 'two',
        name: 'Quill',
        state: 'active',
        tools: [],
        memory: true,
        model: null,
      },
    ],
  });

  const page = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const openActions = await page.findByRole('button', { name: 'Edit Bay' });

  await ctx.user.click(openActions);

  const dialog = within(page.getByRole('dialog', { name: 'Edit Bay' }));

  expect(dialog.getByRole('checkbox', { name: 'notebook_read' })).toBeChecked();
  expect(dialog.getByRole('checkbox', { name: 'calendar_list' })).not.toBeChecked();
  expect(dialog.getByRole('group', { name: 'Calendar' })).toBeVisible();
  expect(dialog.queryByRole('textbox', { name: 'Tools' })).toBeNull();
  expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('it keeps a filtered checklist open after clearing the last grant and preserves unavailable choices', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    defaultAgentID: 'two',
    agents: [
      {
        agentID: 'two',
        name: 'Vale',
        state: 'active',
        tools: [],
        memory: true,
        model: null,
        skills: ['etch'],
        accounts: ['old-account'],
      },
    ],
  });

  ctx.stub.updateValue('agents.edit', { version: 2 });
  ctx.stub.updateValue('models.list', { models: [] });

  const page = renderWithRouter(
    <AgentsPage
      sources={{
        instructionsPage: '/instructions',
        model: { operation: 'models.read', read: () => Promise.resolve('skylark') },
        accounts: {
          operation: 'google.list-accounts',
          read: () => Promise.resolve([{ label: 'Studio', value: 'studio-id' }]),
        },
        skills: {
          operation: 'skills.list',
          read: () =>
            Promise.resolve([
              { label: 'Etch', value: 'etch', group: 'Enabled' },
              { label: 'Print', value: 'print', group: 'Enabled' },
            ]),
        },
        places: {
          operation: 'places.list',
          read: () => Promise.resolve([{ label: 'Gallery', value: 'host gallery.example' }]),
        },
      }}
    />,
    {
      modules: [googleModule, skillsModule, placesModule, instructionsModule, modelsModule],
      nixie: ctx.stub.nixie,
    },
  );

  const edit = await page.findByRole('button', { name: 'Edit Vale' });

  expect(page.getByRole('link', { name: 'Instructions' })).toHaveAttribute(
    'href',
    '/instructions?agentID=two',
  );

  await ctx.user.click(edit);

  const dialog = within(page.getByRole('dialog'));

  await dialog.findByRole('option', { name: 'Default (skylark)' });

  const etch = await dialog.findByRole('checkbox', { name: 'Etch' });

  const search = dialog.getByRole('searchbox', { name: 'Find skills' });

  await ctx.user.type(search, 'etc{Enter}');

  expect(ctx.collectPresses()).toHaveLength(0);
  expect(dialog.queryByRole('checkbox', { name: 'Print' })).toBeNull();

  await ctx.user.click(etch);

  expect(search).toBeInTheDocument();
  expect(search).toHaveValue('etc');

  await ctx.user.clear(search);
  await ctx.user.click(dialog.getByRole('checkbox', { name: 'Print' }));

  expect(dialog.getByRole('checkbox', { name: 'old-account' })).toBeChecked();

  await ctx.user.click(dialog.getByRole('checkbox', { name: 'Studio' }));
  await ctx.user.selectOptions(dialog.getByRole('combobox', { name: 'Places access' }), 'choose');

  const gallery = await dialog.findByRole('checkbox', { name: 'Gallery' });

  await ctx.user.click(gallery);
  await ctx.user.click(dialog.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.collectPresses()).toStrictEqual([
      {
        operation: 'agents.edit',
        input: {
          agentID: 'two',
          skills: ['print'],
          accounts: ['old-account', 'studio-id'],
          places: ['host gallery.example'],
        },
      },
    ]);
  });
});

test('it keeps saved skills visible through a failed directory read and retries without saving', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    defaultAgentID: 'one',
    agents: [
      {
        agentID: 'one',
        name: 'Hazel',
        state: 'active',
        tools: [],
        memory: true,
        model: null,
        skills: ['etch'],
      },
    ],
  });

  let request = Promise.withResolvers<{ value: string; label: string }[]>();

  const page = renderWithRouter(
    <AgentsPage
      sources={{
        skills: { operation: 'skills.list', read: () => request.promise },
      }}
    />,
    { modules: [skillsModule], nixie: ctx.stub.nixie },
  );

  const edit = await page.findByRole('button', { name: 'Edit Hazel' });

  await ctx.user.click(edit);

  const dialog = within(page.getByRole('dialog'));

  expect(dialog.getByText('Loading choices…')).toBeVisible();
  expect(dialog.getByRole('checkbox', { name: 'etch' })).toBeChecked();

  request.reject(new Error('Could not read skills.'));

  const retry = await dialog.findByRole('button', { name: 'Try again' });

  expect(dialog.getByRole('checkbox', { name: 'etch' })).toBeChecked();
  expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();

  request = Promise.withResolvers();

  await ctx.user.click(retry);

  request.resolve([{ value: 'etch', label: 'Etching' }]);

  const etching = await dialog.findByRole('checkbox', { name: 'Etching' });

  expect(etching).toBeChecked();
  expect(ctx.collectPresses()).toHaveLength(0);
});

test('it starts with a single default agent and opens creation on demand', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [{ agentID: 'agent-one', name: 'Aster', state: 'active' }],
    defaultAgentID: 'agent-one',
    availableTools: ['time_now', 'notebook_read'],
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

  await ctx.user.selectOptions(rendered.getByRole('combobox', { name: 'Tools access' }), 'choose');

  expect(rendered.getByRole('checkbox', { name: 'time_now' })).toBeVisible();
  expect(rendered.getByRole('checkbox', { name: 'notebook_read' })).toBeVisible();
});

test('it names every old permission that needs review after account conversion', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      {
        agentID: 'agent-sky',
        name: 'Kite',
        state: 'active',
        tools: [],
        withheldOperations: ['orchard.connect', 'pond.disconnect'],
      },
    ],
    defaultAgentID: null,
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const row = await rendered.findByRole('listitem', { name: 'Kite' });

  expect(row).toHaveTextContent(
    'Review the tools that are now off for this agent. orchard.connect, pond.disconnect',
  );
});

test('it shows the model, tool choices and automatic memory setting before you edit', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      {
        agentID: 'agent-sky',
        name: 'Kite',
        state: 'active',

        memory: false,
        model: 'Breeze',
        tools: ['calendar_list', 'calendar_read'],
      },
    ],
    defaultAgentID: null,
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const row = await rendered.findByRole('listitem', { name: 'Kite' });

  expect(within(row).getByText('Breeze')).toBeVisible();
  expect(within(row).getByText('2 tools')).toBeVisible();
  expect(within(row).getByText('Auto memory off')).toBeVisible();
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
  await ctx.user.selectOptions(form.getByRole('combobox', { name: 'Tools access' }), 'choose');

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

  expect(form.getByRole('combobox', { name: 'Tools access' })).toHaveAccessibleDescription(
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
  await ctx.user.selectOptions(rendered.getByRole('combobox', { name: 'Tools access' }), 'choose');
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
    value: 'none',
    settings: { usesDefaultTools: true, tools: ['notebook_read'] },
    sent: [],
  },
  { title: 'an empty list to every tool', value: 'default', settings: { tools: [] }, sent: null },
] as const)('it changes $title when you save', async (row) => {
  const ctx = setupTest();

  const agent = {
    agentID: 'agent-two',
    name: 'Plover',
    state: 'active',

    model: null,
    memory: true,
    ...row.settings,
  } as const;

  ctx.stub.updateValue('agents.list', { defaultAgentID: null, agents: [agent] });
  ctx.stub.updateValue('agents.edit', { version: 2 });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Plover' });

  await ctx.user.click(edit);
  await ctx.user.selectOptions(rendered.getByRole('combobox', { name: 'Tools access' }), row.value);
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

    model: null,
    memory: true,
    tools: ['notebook_read', 'time_now'],
  } as const;

  ctx.stub.updateValue('agents.list', {
    defaultAgentID: null,
    agents: [agent],
    availableTools: agent.tools,
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Plover' });

  await ctx.user.click(edit);

  const mode = rendered.getByRole('combobox', { name: 'Tools access' });

  await ctx.user.selectOptions(mode, 'default');
  await ctx.user.selectOptions(mode, 'choose');

  expect(rendered.getByRole('checkbox', { name: 'notebook_read' })).toBeChecked();
  expect(rendered.getByRole('checkbox', { name: 'time_now' })).toBeChecked();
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

  await ctx.user.selectOptions(
    form.getByRole('combobox', { name: 'Connected accounts access' }),
    'choose',
  );

  await ctx.user.type(
    form.getByRole('textbox', { name: 'Connected accounts' }),
    'art@studio.example',
  );

  await ctx.user.selectOptions(form.getByRole('combobox', { name: 'Skills access' }), 'choose');
  await ctx.user.type(form.getByRole('textbox', { name: 'Skills' }), '  framing  {Enter}matting');
  await ctx.user.selectOptions(form.getByRole('combobox', { name: 'Places access' }), 'choose');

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
  expect(submit).toHaveAttribute('aria-disabled', 'true');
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
  await ctx.user.selectOptions(form.getByRole('combobox', { name: 'Tools access' }), 'none');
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
  await ctx.user.selectOptions(form.getByRole('combobox', { name: 'Places access' }), 'choose');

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

  await ctx.user.selectOptions(
    form.getByRole('combobox', { name: 'Connected accounts access' }),
    'default',
  );

  await ctx.user.selectOptions(form.getByRole('combobox', { name: 'Skills access' }), 'default');
  await ctx.user.selectOptions(form.getByRole('combobox', { name: 'Places access' }), 'default');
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

  const actions = await rendered.findByRole('button', { name: 'Actions for Plover' });

  await ctx.user.click(actions);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Clone' }));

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

    model: null,
    memory: true,
    tools: ['notebook_read'],
    usesDefaultTools: true,
  } as const;

  ctx.stub.updateValue('agents.list', { defaultAgentID: null, agents: [agent] });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const actions = await rendered.findByRole('button', { name: 'Actions for Plover' });

  await ctx.user.click(actions);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Clone' }));

  expect(within(rendered.getByRole('dialog')).getByText('Every tool')).toBeInTheDocument();
});

test('it keeps the default model when reading it again fails, and reads it once more when you ask', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    defaultAgentID: 'one',
    agents: [
      { agentID: 'one', name: 'Finch', state: 'active', model: null, memory: true, tools: [] },
    ],
  });

  const readModel = mock<() => Promise<string>>()
    .mockResolvedValueOnce('skylark')
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValue('sparrow');

  const rendered = renderWithRouter(
    <AgentsPage sources={{ model: { operation: 'models.read', read: readModel } }} />,
    { nixie: ctx.stub.nixie, modules: [modelsModule] },
  );

  const shown = await rendered.findByText('Default (skylark)');

  reconnectBrowser();

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The default model did not load.');
  expect(shown).toBeVisible();

  await ctx.user.click(rendered.getByRole('button', { name: 'Try again' }));

  await expect(rendered.findByText('Default (sparrow)')).resolves.toBeVisible();

  expect(rendered.queryByRole('alert')).toBeNull();
});

test('it follows the saved default and keeps the default agent from being retired', async () => {
  const ctx = setupTest();

  const agents = [
    {
      agentID: 'agent-one',
      name: 'Aster',
      state: 'active',

      model: null,
      memory: true,
      tools: [],
    },
    {
      agentID: 'agent-two',
      name: 'Plover',
      state: 'active',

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

  const openActions = await rendered.findByRole('button', { name: 'Actions for Plover' });

  await ctx.user.click(openActions);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Make default' }));

  const confirmation = within(
    rendered.getByRole('dialog', { name: 'Make Plover the default agent?' }),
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

  const actions = agent.getByRole('button', { name: 'Actions for Plover' });

  await waitFor(() => {
    expect(actions).toHaveFocus();
  });

  await ctx.user.click(actions);

  expect(agent.queryByRole('menuitem', { name: 'Retire' })).toBeNull();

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
    'Default',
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
  expect(details).toHaveTextContent('PlacesDefault');
});

test('it puts the default first and keeps unavailable and retired agents after active agents', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      { agentID: 'previous', name: 'Fern', state: 'retired' },
      { agentID: 'one', name: 'Wren', state: 'active' },
      { agentID: 'unknown', name: null, state: 'held' },
      { agentID: 'two', name: 'Brook', state: 'active' },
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
      { agentID: 'one', name: 'Finch', state: 'active', model: 'Orchard' },
      { agentID: 'two', name: 'Wren', state: 'active', model: null },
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

test('it returns focus to the agent menu when you cancel a clone', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      {
        agentID: 'one',
        name: 'Finch',
        state: 'active',
        memory: false,
        model: null,
        tools: [],
      },
    ],
    defaultAgentID: 'one',
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const actions = await rendered.findByRole('button', { name: 'Actions for Finch' });

  await ctx.user.click(actions);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Clone' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Cancel' }));

  expect(rendered.getByRole('button', { name: 'Actions for Finch' })).toHaveFocus();
});

test('it keeps a draft access list when you switch to usual access and back', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', { agents: [], defaultAgentID: null });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add an agent' });

  await ctx.user.click(add);

  const choose = rendered.getByRole('combobox', { name: 'Skills access' });

  await ctx.user.selectOptions(choose, 'choose');
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Skills' }), 'stencils');
  await ctx.user.selectOptions(choose, 'default');
  await ctx.user.selectOptions(choose, 'choose');

  expect(rendered.getByRole('textbox', { name: 'Skills' })).toHaveValue('stencils');
});

test.each(['upload_file', 'threads_list'])(
  'it adds the exact tool %s even when a longer name matches the search',
  async (tool) => {
    const ctx = setupTest();

    ctx.stub.updateValue('agents.list', {
      agents: [
        {
          agentID: 'one',
          name: 'Finch',
          state: 'active',
          memory: false,
          model: null,
          tools: ['threads_list_schedules', 'notebook_read'],
        },
      ],
      availableTools: ['threads_list_schedules', 'notebook_read', tool],
      defaultAgentID: 'one',
    });

    ctx.stub.updateValue('agents.create', { agentID: 'new', version: 1 });

    const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

    const add = await rendered.findByRole('button', { name: 'Add an agent' });

    await ctx.user.click(add);
    await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'Cove');

    await ctx.user.selectOptions(
      rendered.getByRole('combobox', { name: 'Tools access' }),
      'choose',
    );

    await ctx.user.type(rendered.getByRole('searchbox', { name: 'Find a tool' }), tool);
    await ctx.user.click(rendered.getByRole('checkbox', { name: tool }));
    await ctx.user.clear(rendered.getByRole('searchbox', { name: 'Find a tool' }));
    await ctx.user.type(rendered.getByRole('searchbox', { name: 'Find a tool' }), 'NOTE');
    await ctx.user.click(rendered.getByRole('checkbox', { name: 'notebook_read' }));
    await ctx.user.click(rendered.getByRole('button', { name: 'Add agent' }));

    await waitFor(() => {
      expect(ctx.collectPresses()).toStrictEqual([
        {
          operation: 'agents.create',
          input: { name: 'Cove', tools: [tool, 'notebook_read'] },
        },
      ]);
    });
  },
);

test.each([
  {
    button: 'Make default',
    heading: 'Make Wren the default agent?',
    detail: 'Existing threads keep their agents.',
  },
  {
    button: 'Retire',
    heading: 'Retire Wren?',
    detail: 'You can’t undo this.',
  },
])('it focuses the safe choice before you confirm $button', async (row) => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    agents: [
      {
        agentID: 'two',
        name: 'Wren',
        state: 'active',
        memory: true,
        model: null,
        tools: [],
      },
    ],
    defaultAgentID: null,
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const openActions = await rendered.findByRole('button', { name: 'Actions for Wren' });

  await ctx.user.click(openActions);
  await ctx.user.click(rendered.getByRole('menuitem', { name: row.button }));

  expect(rendered.getByRole('heading', { name: row.heading })).toBeVisible();
  expect(rendered.getByRole('button', { name: 'Cancel' })).toHaveFocus();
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
        memory: true,
        model: null,
        tools: ['calendar_list'],
      },
    ],
    availableTools: ['calendar_list'],
    defaultAgentID: 'one',
  });

  const rendered = renderWithRouter(<AgentsPage />, { nixie: ctx.stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add an agent' });

  await ctx.user.click(add);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'Wren');
  await ctx.user.selectOptions(rendered.getByRole('combobox', { name: 'Tools access' }), 'choose');
  await ctx.user.type(rendered.getByRole('searchbox', { name: 'Find a tool' }), 'mint{Enter}');

  expect(rendered.getByText('No matches.')).toBeInTheDocument();
  expect(ctx.collectPresses()).toStrictEqual([]);
});

test('it goes to the page heading when the name you saved no longer matches', async () => {
  const ctx = setupTest();

  const first = {
    agentID: 'one',
    name: 'Nightingale',
    state: 'active',
    model: null,
    tools: [],
    memory: false,
  } as const;

  const other = { ...first, name: 'Finch', agentID: 'two' };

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

  expect(page.getByRole('heading', { name: 'Agents' })).toHaveFocus();
});

test('it keeps the default model and the skills you can pick when reading them again fails', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    defaultAgentID: 'one',
    agents: [
      {
        agentID: 'one',
        name: 'Hazel',
        state: 'active',
        tools: [],
        memory: true,
        model: null,
        skills: ['etch'],
      },
    ],
  });

  const readSkills = mock<() => Promise<{ value: string; label: string }[]>>()
    .mockResolvedValueOnce([{ value: 'glaze', label: 'Glazing' }])
    .mockRejectedValue(new TypeError('Failed to fetch'));

  const readModel = mock<() => Promise<string>>()
    .mockResolvedValueOnce('skylark')
    .mockRejectedValue(new TypeError('Failed to fetch'));

  const page = renderWithRouter(
    <AgentsPage
      sources={{
        skills: { operation: 'skills.list', read: readSkills },
        model: { operation: 'models.read', read: readModel },
      }}
    />,
    { modules: [skillsModule, modelsModule], nixie: ctx.stub.nixie },
  );

  await page.findByText('Default (skylark)');
  await ctx.user.click(page.getByRole('button', { name: 'Edit Hazel' }));

  const dialog = within(page.getByRole('dialog'));

  await dialog.findByRole('checkbox', { name: 'Glazing' });

  reconnectBrowser();

  await dialog.findByText(/^The choices did not load\./u);

  expect(dialog.getByRole('checkbox', { name: 'Glazing' })).toBeVisible();
  expect(page.getAllByText('Default (skylark)', { ignore: 'option' })).toHaveLength(1);
});
