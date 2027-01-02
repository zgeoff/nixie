import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { InstructionsPage } from './instructions-page.tsx';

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

  await rendered.findByRole('heading', { name: 'Summaries' });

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

  const user = userEvent.setup();
  const rendered = renderWithRouter(<InstructionsPage />, { nixie: stub.nixie });

  const again = await rendered.findByRole('button', { name: 'Load them again' });

  stub.updateValue('instructions.list', {
    prompts: [{ prompt: 'call', version: null, isHere: true, isUsed: true, safety: 'built-in' }],
    selection: { defaultAgentID: null, agents: [] },
  });

  await user.click(again);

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
