import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { instructionsModule } from './instructions-module.tsx';
import { PersonaSection } from './persona-section.tsx';

test('it saves the persona you write against the version you opened', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.read': { prompt: 'persona', version: 3, text: 'You are Wren.' },
    'instructions.versions': { versions: [] },
    'instructions.edit': { version: 4, issues: [] },
  });

  const user = userEvent.setup();
  const rendered = renderWithRouter(<PersonaSection />, { nixie: stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Persona' });

  await user.click(edit);

  const box = rendered.getByRole('textbox', { name: 'New text of Persona' });

  await user.clear(box);
  await user.type(box, 'You are Pip.');
  await user.click(rendered.getByRole('button', { name: 'Save' }));

  const saved = await rendered.findByRole('status');

  expect({
    saved: saved.textContent,
    isEditorOpen: rendered.queryByRole('textbox') !== null,
    edits: stub.calls.filter((call) => call.operation === 'instructions.edit'),
  }).toStrictEqual({
    saved: 'Saved as version 4. It holds from the next turn on.',
    isEditorOpen: false,
    edits: [
      {
        operation: 'instructions.edit',
        clientActionID: expect.any(String),
        input: { prompt: 'persona', version: 3, body: 'You are Pip.' },
      },
    ],
  });
});

test('it keeps your draft when the persona changed meanwhile, and saves it over the newer version', async () => {
  const stub = buildStubNixie(
    {
      'kernel.actors': [],
      'instructions.read': { prompt: 'persona', version: 3, text: 'You are Wren.' },
      'instructions.versions': { versions: [] },
    },
    {
      'instructions.edit': {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'stale', current: 5 },
        sentence: 'That text changed.',
      },
    },
  );

  const user = userEvent.setup();
  const rendered = renderWithRouter(<PersonaSection />, { nixie: stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Persona' });

  await user.click(edit);
  await user.type(rendered.getByRole('textbox'), ' Hum.');
  await user.click(rendered.getByRole('button', { name: 'Save' }));

  const over = await rendered.findByRole('button', { name: 'Save over it' });

  stub.updateValue('instructions.edit', { version: 6, issues: [] });

  await user.click(over);

  const saved = await rendered.findByRole('status');

  expect({
    saved: saved.textContent,
    inputs: stub.calls
      .filter((call) => call.operation === 'instructions.edit')
      .map((call) => call.input),
  }).toStrictEqual({
    saved: 'Saved as version 6. It holds from the next turn on.',
    inputs: [
      { prompt: 'persona', version: 3, body: 'You are Wren. Hum.' },
      { prompt: 'persona', version: 5, body: 'You are Wren. Hum.' },
    ],
  });
});

test('it shows why nixie refused a save, and drops your draft when you cancel', async () => {
  const stub = buildStubNixie(
    {
      'kernel.actors': [],
      'instructions.read': { prompt: 'persona', version: 3, text: 'You are Wren.' },
      'instructions.versions': { versions: [] },
    },
    {
      'instructions.edit': {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'unchanged' },
        sentence: 'The text says that already.',
      },
    },
  );

  const user = userEvent.setup();
  const rendered = renderWithRouter(<PersonaSection />, { nixie: stub.nixie });

  const edit = await rendered.findByRole('button', { name: 'Edit Persona' });

  await user.click(edit);
  await user.click(rendered.getByRole('button', { name: 'Save' }));

  const alert = await rendered.findByRole('alert');

  const said = alert.textContent;

  await user.click(rendered.getByRole('button', { name: 'Cancel' }));

  expect({ said, isEditorOpen: rendered.queryByRole('textbox') !== null }).toStrictEqual({
    said: 'The text was not saved. The text says that already.',
    isEditorOpen: false,
  });
});

test('it closes untouched words from history when the history read after a forget fails', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.list': {
      prompts: [],
      selection: {
        defaultAgentID: 'bee',
        agents: [{ agentID: 'bee', name: 'Bee', threads: [] }],
      },
    },
    'instructions.read': { prompt: 'persona', version: 2, text: 'You are Wren.' },
  });

  stub.updateValueByInput('instructions.versions', (input) => ({
    versions:
      pickField(input, 'prompt') === 'persona'
        ? [{ version: 1, atMs: 100, actorID: 'actor-helper', reason: null, isForgotten: false }]
        : [],
  }));

  const user = userEvent.setup();
  const rendered = renderLivePages({ stub, module: instructionsModule, path: '/instructions' });

  const show = await rendered.findByRole('button', { name: 'Show what version 1 changed' });

  await user.click(show);

  const use = await rendered.findByRole('button', { name: 'Use this text of Persona' });

  await user.click(use);
  await rendered.findByRole('textbox', { name: 'New text of Persona' });

  stub.updateResult('instructions.versions', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  await rendered.readAgainAfterErase('instructions.versions');
  await rendered.findAllByText(/^The history did not load/u);

  expect(rendered.queryByRole('textbox', { name: 'New text of Persona' })).toBeNull();
});

test('it closes the editor when the persona is forgotten elsewhere and you changed nothing', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.list': {
      prompts: [],
      selection: {
        defaultAgentID: 'bee',
        agents: [{ agentID: 'bee', name: 'Bee', threads: [] }],
      },
    },
    'instructions.read': { prompt: 'persona', version: 3, text: 'You are Wren.' },
    'instructions.versions': { versions: [] },
  });

  const user = userEvent.setup();
  const rendered = renderLivePages({ stub, module: instructionsModule, path: '/instructions' });

  const edit = await rendered.findByRole('button', { name: 'Edit Persona' });

  await user.click(edit);

  stub.updateValueByInput('instructions.read', (input) =>
    pickField(input, 'prompt') === 'persona'
      ? { prompt: 'persona', version: null, text: '' }
      : { prompt: 'instructions', version: 1, text: 'Name each bird.' },
  );

  await rendered.readAgainAfterErase('instructions.read');
  await rendered.findByText('Empty.');

  expect(rendered.queryByRole('textbox')).toBeNull();
});

test('it closes an unchanged editor when the persona is forgotten and written again elsewhere', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.list': {
      prompts: [],
      selection: {
        defaultAgentID: 'bee',
        agents: [{ agentID: 'bee', name: 'Bee', threads: [] }],
      },
    },
    'instructions.read': { prompt: 'persona', version: 1, text: 'You are Wren.' },
    'instructions.versions': { versions: [] },
  });

  const user = userEvent.setup();
  const rendered = renderLivePages({ stub, module: instructionsModule, path: '/instructions' });

  const edit = await rendered.findByRole('button', { name: 'Edit Persona' });

  await user.click(edit);

  stub.updateValueByInput('instructions.read', (input) =>
    pickField(input, 'prompt') === 'persona'
      ? { prompt: 'persona', version: 1, text: 'You are Robin.' }
      : { prompt: 'instructions', version: 1, text: 'Name each bird.' },
  );

  await rendered.readAgainAfterErase('instructions.read');
  await rendered.findByText('You are Robin.');

  expect(rendered.queryByRole('textbox')).toBeNull();
});

test('it keeps what you typed when the persona is forgotten elsewhere', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.list': {
      prompts: [],
      selection: {
        defaultAgentID: 'bee',
        agents: [{ agentID: 'bee', name: 'Bee', threads: [] }],
      },
    },
    'instructions.read': { prompt: 'persona', version: 3, text: 'You are Wren.' },
    'instructions.versions': { versions: [] },
  });

  const user = userEvent.setup();
  const rendered = renderLivePages({ stub, module: instructionsModule, path: '/instructions' });

  const edit = await rendered.findByRole('button', { name: 'Edit Persona' });

  await user.click(edit);
  await user.type(rendered.getByRole('textbox'), ' Hum.');

  stub.updateValueByInput('instructions.read', (input) =>
    pickField(input, 'prompt') === 'persona'
      ? { prompt: 'persona', version: null, text: '' }
      : { prompt: 'instructions', version: 1, text: 'Name each bird.' },
  );

  await rendered.readAgainAfterErase('instructions.read');
  await rendered.findByText('Empty.');

  expect(rendered.getByRole('textbox')).toHaveValue('You are Wren. Hum.');
});

test('it offers no earlier words while you write, so your draft stays', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.read': { prompt: 'persona', version: 3, text: 'You are Wren.' },
    'instructions.versions': {
      versions: [
        {
          version: 1,
          atMs: 1_800_000_000_000,
          actorID: 'actor-helper',
          reason: null,
          isForgotten: false,
        },
      ],
    },
  });

  const user = userEvent.setup();
  const rendered = renderWithRouter(<PersonaSection />, { nixie: stub.nixie });

  const show = await rendered.findByRole('button', { name: 'Show what version 1 changed' });

  await user.click(show);
  await rendered.findByRole('button', { name: 'Use this text of Persona' });
  await user.click(rendered.getByRole('button', { name: 'Edit Persona' }));

  expect({
    use: rendered.queryByRole('button', { name: 'Use this text of Persona' }),
    note:
      rendered.queryByText('Save or cancel your edit of this text to use these words.') !== null,
  }).toStrictEqual({ use: null, note: true });
});

test('it puts the words of an earlier version into the editor when you press Use this text', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [{ id: 'actor-helper', role: 'assistant', label: 'Assistant' }],
    'instructions.read': { prompt: 'persona', version: 3, text: 'You are Wren.' },
    'instructions.versions': {
      versions: [
        {
          version: 1,
          atMs: 1_800_000_000_000,
          actorID: 'actor-helper',
          reason: 'A name helps.',
          isForgotten: false,
        },
        {
          version: 2,
          atMs: 1_800_000_060_000,
          actorID: 'actor-helper',
          reason: null,
          isForgotten: true,
        },
      ],
    },
  });

  const user = userEvent.setup();
  const rendered = renderWithRouter(<PersonaSection />, { nixie: stub.nixie });

  const show = await rendered.findByRole('button', { name: 'Show what version 1 changed' });

  await user.click(show);

  const use = await rendered.findByRole('button', { name: 'Use this text of Persona' });

  await user.click(use);
  await user.click(rendered.getByRole('button', { name: 'Hide what version 1 changed' }));

  expect({
    draft: rendered.getByRole('textbox').textContent,
    rows: rendered.getAllByRole('listitem').map((row) => row.textContent),
    read: stub.calls.find(
      (call) => JSON.stringify(call.input) === '{"prompt":"persona","version":1}',
    )?.operation,
  }).toStrictEqual({
    draft: 'You are Wren.',
    rows: [
      expect.stringMatching(/^Version 2 by Assistant.*Its words are forgotten\.$/u),
      expect.stringMatching(/^Version 1 by Assistant.*A name helps\./u),
    ],
    read: 'instructions.read',
  });
});

test('it keeps the latest version visible when you hide older changes', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.read': { prompt: 'persona', version: 3, text: 'Speak slowly.' },
    'instructions.versions': {
      versions: [1, 2, 3].map((version) => ({
        version,
        atMs: 1_800_000_000_000 + version,
        actorID: 'actor-helper',
        reason: null,
        isForgotten: false,
      })),
    },
  });

  const user = userEvent.setup();
  const rendered = renderWithRouter(<PersonaSection />, { nixie: stub.nixie });

  const more = await rendered.findByRole('button', { name: 'Show earlier versions' });

  await user.click(more);
  await user.click(rendered.getByRole('button', { name: 'Hide earlier versions' }));

  expect(rendered.getByRole('button', { name: 'Show what version 3 changed' })).toBeVisible();
  expect(rendered.queryByRole('button', { name: 'Show what version 1 changed' })).toBeNull();
});
