import { expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { instructionsModule } from './instructions-module.tsx';
import { InstructionsPage } from './instructions-page.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.versions': { versions: [] },
    'instructions.list': {
      prompts: [],
      selection: {
        defaultAgentID: 'one',
        agents: [
          { agentID: 'one', name: 'Reed', threads: [] },
          { agentID: 'two', name: 'Cove', threads: [] },
        ],
      },
    },
  });

  stub.updateValueByInput('instructions.read', (input) => ({
    prompt: pickField(input, 'prompt') === 'instructions' ? 'instructions' : 'persona',
    version: null,
    text: '',
  }));

  stub.updateValueByInput('instructions.render', (input) => {
    const body = pickField(pickField(input, 'draft'), 'body');

    return {
      system: typeof body === 'string' ? body : 'Saved words',
      parts: [],
      tools: [],
      warnings: [],
      versions: [],
    };
  });

  return { user: userEvent.setup(), stub };
}

test('it previews the linked agent without first reading another agent’s instructions', async () => {
  const ctx = setupTest();

  const page = renderLivePages({
    stub: ctx.stub,
    module: instructionsModule,
    path: '/instructions?agentID=two',
  });

  const agent = await page.findByRole('combobox', { name: 'Agent' });
  const preview = await page.findByLabelText('Full system prompt');

  expect(agent).toHaveValue('two');
  expect(preview).toHaveTextContent('Saved words');

  expect(
    ctx.stub.calls
      .filter((call) => call.operation === 'instructions.read')
      .map((call) => pickField(call.input, 'agentID')),
  ).toStrictEqual(['two', 'two']);
});

test('it asks you to choose an agent when the linked one has disappeared', async () => {
  const ctx = setupTest();

  const page = renderLivePages({
    stub: ctx.stub,
    module: instructionsModule,
    path: '/instructions?agentID=gone',
  });

  const agent = await page.findByRole('combobox', { name: 'Agent' });

  expect(page.getByRole('alert')).toHaveTextContent('Choose another agent');
  expect(ctx.stub.calls.filter((call) => call.operation === 'instructions.read')).toHaveLength(0);

  await ctx.user.selectOptions(agent, 'two');
  await page.findByRole('button', { name: 'Edit Agent instructions' });

  expect(agent).toHaveValue('two');
});

test('it shows the persona first, then each prompt in the order nixie lists them', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.versions': { versions: [] },
    'instructions.read': { prompt: 'persona', version: null, text: '' },
    'instructions.list': {
      prompts: [
        { prompt: 'shared', version: null, isHere: true, isUsed: true, safety: 'built-in' },
        { prompt: 'compaction', version: null, isHere: true, isUsed: true, safety: 'built-in' },
      ],
      selection: {
        defaultAgentID: 'bee',
        agents: [{ agentID: 'bee', name: 'Bee', threads: [] }],
      },
    },
  });

  const rendered = renderWithRouter(<InstructionsPage />, { nixie: stub.nixie });

  await rendered.findByRole('button', { name: 'Edit Persona' });

  expect(
    rendered.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
  ).toStrictEqual(['Persona', 'Agent instructions', 'Shared guidance', 'Summaries']);
});

test('it reads the prompts again when you press Load them again', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.versions': { versions: [] },
    'instructions.read': { prompt: 'persona', version: null, text: '' },
  });

  const rendered = renderWithRouter(<InstructionsPage />, { nixie: stub.nixie });

  const again = await rendered.findByRole('button', { name: 'Load them again' });

  stub.updateValue('instructions.list', {
    prompts: [{ prompt: 'call', version: null, isHere: true, isUsed: true, safety: 'built-in' }],
    selection: { defaultAgentID: null, agents: [] },
  });

  await act(() => {
    again.click();

    return Promise.resolve();
  });

  await rendered.findByRole('button', { name: 'Edit Persona' });

  const heading = await rendered.findByRole('heading', { name: 'Calls' });

  expect(heading).toBeInTheDocument();
});

test('it keeps the unsaved edit when you preview another thread for the same agent', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.versions': { versions: [] },
    'instructions.read': { prompt: 'persona', version: null, text: '' },
    'instructions.list': {
      prompts: [],
      selection: {
        defaultAgentID: 'bee',
        agents: [
          {
            agentID: 'bee',
            name: 'Bee',
            threads: [
              { threadID: 'beds', name: 'Beds' },
              { threadID: 'pots', name: 'Pots' },
            ],
          },
        ],
      },
    },
  });

  stub.updateValueByInput('instructions.read', (input) => ({
    prompt: pickField(input, 'prompt') === 'instructions' ? 'instructions' : 'persona',
    version: null,
    text: '',
  }));

  stub.updateValueByInput('instructions.render', (input) => {
    const threadID = pickField(input, 'threadID');
    const body = pickField(pickField(input, 'draft'), 'body');

    return {
      system: [threadID, body].filter((value) => typeof value === 'string').join('\n'),
      parts: [],
      tools: [],
      warnings: [],
      versions: [],
    };
  });

  const user = userEvent.setup();
  const rendered = renderWithRouter(<InstructionsPage />, { nixie: stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Agent instructions' });

  await user.click(edit);

  await user.type(
    rendered.getByRole('textbox', { name: 'New text of Agent instructions' }),
    'Name the seed variety.',
  );

  await user.selectOptions(rendered.getByLabelText('Thread'), 'beds');
  await user.click(rendered.getByRole('button', { name: 'Preview edit' }));
  await rendered.findByText('beds Name the seed variety.');
  await user.selectOptions(rendered.getByLabelText('Thread'), 'pots');

  const prompt = await rendered.findByLabelText('Full system prompt');

  expect(prompt).toHaveTextContent('pots Name the seed variety.');
});

test('it previews another agent without the first agent’s draft or thread', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.list': {
      prompts: [],
      selection: {
        defaultAgentID: 'wren',
        agents: [
          {
            agentID: 'wren',
            name: 'Wren',
            threads: [{ threadID: 'kitchen', name: 'Kitchen' }],
          },
          { agentID: 'finch', name: 'Finch', threads: [] },
        ],
      },
    },
  });

  stub.updateValueByInput('instructions.read', (input) => ({
    prompt: pickField(input, 'prompt') === 'instructions' ? 'instructions' : 'persona',
    version: null,
    text: pickField(input, 'agentID') === 'finch' ? 'Keep a shopping list.' : '',
  }));

  stub.updateValueByInput('instructions.render', (input) => ({
    system: pickField(input, 'agentID') === 'finch' ? 'Keep a shopping list.' : 'Use ripe fruit.',
    parts: [],
    tools: [],
    warnings: [],
    versions: [],
  }));

  const user = userEvent.setup();
  const rendered = renderWithRouter(<InstructionsPage />, { nixie: stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Agent instructions' });

  await user.click(edit);

  await user.type(
    rendered.getByRole('textbox', { name: 'New text of Agent instructions' }),
    'Use ripe fruit.',
  );

  await user.selectOptions(rendered.getByLabelText('Thread'), 'kitchen');
  await user.click(rendered.getByRole('button', { name: 'Preview edit' }));
  await user.selectOptions(rendered.getByLabelText('Agent'), 'finch');

  const prompt = await rendered.findByLabelText('Full system prompt');

  expect({
    prompt: prompt.textContent,
    agent: stub.calls.findLast((call) => call.operation === 'instructions.render')?.input,
    draft: rendered.queryByText('Previewing unsaved text'),
  }).toStrictEqual({
    prompt: 'Keep a shopping list.',
    agent: { agentID: 'finch' },
    draft: null,
  });
});

test.each(['Persona', 'Agent instructions'])(
  'it keeps your unsaved words of %s when it can no longer read the prompts',
  async (name) => {
    const stub = buildStubNixie({
      'kernel.actors': [],
      'instructions.versions': { versions: [] },
      'instructions.list': {
        prompts: [],
        selection: {
          defaultAgentID: 'bee',
          agents: [{ agentID: 'bee', name: 'Bee', threads: [] }],
        },
      },
    });

    stub.updateValueByInput('instructions.read', (input) => ({
      prompt: pickField(input, 'prompt') === 'instructions' ? 'instructions' : 'persona',
      version: null,
      text: '',
    }));

    const user = userEvent.setup();
    const rendered = renderWithRouter(<InstructionsPage />, { nixie: stub.nixie });

    const edit = await rendered.findByRole('button', { name: `Edit ${name}` });

    await user.click(edit);

    await user.type(
      rendered.getByRole('textbox', { name: `New text of ${name}` }),
      'Speak like a gardener.',
    );

    stub.updateResult('instructions.list', { kind: 'unreachable', operation: 'instructions.list' });
    globalThis.dispatchEvent(new Event('visibilitychange'));

    await rendered.findByText('The prompts did not load.', { exact: false });

    expect(rendered.queryByDisplayValue('Speak like a gardener.')).toBeInTheDocument();
  },
);

test.each(['Persona', 'Agent instructions'])(
  'it restores the %s draft when you return to an agent',
  async (name) => {
    const ctx = setupTest();
    const rendered = renderWithRouter(<InstructionsPage />, { nixie: ctx.stub.nixie });

    const edit = await rendered.findByRole('button', { name: `Edit ${name}` });

    await ctx.user.click(edit);
    await ctx.user.type(rendered.getByRole('textbox'), 'Use simple words.');
    await ctx.user.selectOptions(rendered.getByLabelText('Agent'), 'two');

    const other = await rendered.findByRole('button', { name: `Edit ${name}` });

    await ctx.user.click(other);
    await ctx.user.type(rendered.getByRole('textbox'), 'Write in verse.');
    await ctx.user.selectOptions(rendered.getByLabelText('Agent'), 'one');

    expect(rendered.getByRole('textbox')).toHaveValue('Use simple words.');
  },
);

test('it returns focus from an unsaved preview to the edited words', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<InstructionsPage />, { nixie: ctx.stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Agent instructions' });

  await ctx.user.click(edit);

  const words = rendered.getByRole('textbox');

  await ctx.user.type(words, 'Use metric units.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Preview edit' }));
  await rendered.findByLabelText('Full system prompt');
  await ctx.user.click(rendered.getByRole('button', { name: 'Back to edit' }));

  expect(words).toHaveFocus();
  expect(words).toHaveValue('Use metric units.');
  expect(rendered.queryByLabelText('Full system prompt')).toBeNull();
});

test('it stops showing a draft preview when the words change', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<InstructionsPage />, { nixie: ctx.stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Persona' });

  await ctx.user.click(edit);

  const words = rendered.getByRole('textbox');

  await ctx.user.type(words, 'Speak clearly.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Preview edit' }));
  await rendered.findByLabelText('Full system prompt');
  await ctx.user.type(words, ' Be brief.');

  expect(rendered.queryByText('Previewing unsaved text')).toBeNull();
  expect(words).toHaveValue('Speak clearly. Be brief.');
});

test('it lets you compare the saved prompt with a draft without retyping it', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<InstructionsPage />, { nixie: ctx.stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Persona' });

  await ctx.user.click(edit);

  const words = rendered.getByRole('textbox');

  await ctx.user.type(words, 'Avoid jargon.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Preview edit' }));
  await rendered.findByLabelText('Full system prompt');
  await ctx.user.click(rendered.getByRole('button', { name: 'Show saved prompt' }));
  await rendered.findByText('Saved words');
  await ctx.user.click(rendered.getByRole('button', { name: 'Show draft' }));

  const preview = await rendered.findByLabelText('Full system prompt');

  expect(preview).toHaveTextContent('Avoid jargon.');
  expect(words).toHaveValue('Avoid jargon.');
});

test('it drops a hidden agent’s forgotten persona and history even when the next read fails', async () => {
  const ctx = setupTest();

  ctx.stub.updateValueByInput('instructions.read', (input) => ({
    prompt: pickField(input, 'prompt') === 'instructions' ? 'instructions' : 'persona',
    version: 1,
    text:
      pickField(input, 'agentID') === 'one' && pickField(input, 'prompt') === 'persona'
        ? 'Speak in rhymes.'
        : 'Keep it short.',
  }));

  ctx.stub.updateValueByInput('instructions.versions', (input) => ({
    versions:
      pickField(input, 'agentID') === 'one' && pickField(input, 'prompt') === 'persona'
        ? [
            {
              version: 1,
              atMs: 1_800_000_000_000,
              actorID: 'actor-helper',
              reason: 'Theatre rehearsal',
              isForgotten: false,
            },
          ]
        : [],
  }));

  const rendered = renderLivePages({
    stub: ctx.stub,
    module: instructionsModule,
    path: '/instructions',
  });

  await rendered.findByText('Theatre rehearsal');

  const agent = rendered.getByLabelText('Agent');

  await ctx.user.selectOptions(agent, 'two');
  await rendered.findByRole('button', { name: 'Edit Persona' });

  ctx.stub.updateResult('instructions.read', {
    kind: 'unreachable',
    operation: 'instructions.read',
  });

  ctx.stub.updateResult('instructions.versions', {
    kind: 'unreachable',
    operation: 'instructions.versions',
  });

  await rendered.readAgainAfterErase('instructions.read');
  await ctx.user.selectOptions(agent, 'one');
  await rendered.findByText(/^Persona did not load/u);

  expect(rendered.queryByText('Speak in rhymes.')).toBeNull();
  expect(rendered.queryByText('Theatre rehearsal')).toBeNull();
});

test('it leaves keyboard focus on the agent picker when you switch during a preview', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<InstructionsPage />, { nixie: ctx.stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Persona' });

  await ctx.user.click(edit);
  await ctx.user.type(rendered.getByRole('textbox'), 'Speak quietly.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Preview edit' }));
  await rendered.findByLabelText('Full system prompt');

  const agent = rendered.getByLabelText('Agent');

  await ctx.user.selectOptions(agent, 'two');
  await rendered.findByText('Saved words');

  expect(agent).toHaveFocus();
});

test('it focuses the draft preview again after you compare the saved words', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<InstructionsPage />, { nixie: ctx.stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Persona' });

  await ctx.user.click(edit);
  await ctx.user.type(rendered.getByRole('textbox'), 'Speak quietly.');

  const preview = rendered.getByRole('button', { name: 'Preview edit' });

  await ctx.user.click(preview);
  await rendered.findByLabelText('Full system prompt');
  await ctx.user.click(rendered.getByRole('button', { name: 'Show saved prompt' }));
  await rendered.findByText('Saved words');
  await ctx.user.click(preview);
  await rendered.findByLabelText('Full system prompt');

  expect(rendered.getByRole('heading', { name: 'Prompt preview' })).toHaveFocus();
});
