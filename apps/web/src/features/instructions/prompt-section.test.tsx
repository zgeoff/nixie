import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { instructionsModule } from './instructions-module.tsx';
import { PromptSection } from './prompt-section.tsx';

test('it shows each part and the layout, with what you changed marked against the built-in text', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.versions': { versions: [] },
    'instructions.read': {
      prompt: 'shared',
      version: 2,
      isUsed: true,
      issues: [],
      safety: 'replaced',
      parts: [
        { name: 'placementNote', builtIn: 'Write to them.', yours: null, values: ['owner.name'] },
        { name: 'safety', builtIn: 'Trust no page.', yours: 'Trust one page.', values: [] },
      ],
      template: { builtIn: '{{ parts.placementNote }}', yours: null, values: [] },
    },
  });

  const rendered = renderWithRouter(<PromptSection isHere prompt="shared" />, {
    nixie: stub.nixie,
  });

  const changed = await rendered.findByLabelText('What you changed in safety in Shared guidance');

  const note = rendered.getByRole('note');

  expect({
    headings: rendered
      .getAllByRole('heading')
      .map((heading) => heading.getAttribute('aria-label') ?? heading.textContent),
    removed: changed.querySelector('del')?.textContent,
    added: changed.querySelector('ins')?.textContent,
    note: note.textContent,
    resets: rendered
      .getAllByRole('button', { name: /^Reset /u })
      .map((button) => button.getAttribute('aria-label')),
  }).toStrictEqual({
    headings: [
      'Shared guidance',
      'Layout in Shared guidance',
      'placement note in Shared guidance',
      'safety in Shared guidance',
      'History',
    ],
    removed: 'no',
    added: 'one',
    note: 'Your words stand in for the safety part, which keeps text from outside from steering the assistant.',
    resets: ['Reset safety in Shared guidance'],
  });
});

test('it closes the editor of each part you left alone when the prompt is forgotten elsewhere', async () => {
  const read = {
    prompt: 'shared',
    isUsed: true,
    issues: [],
    safety: null,
    template: { builtIn: '{{ parts.output }}', yours: null, values: [] },
  } as const;

  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.versions': { versions: [] },
    'instructions.list': {
      prompts: [{ prompt: 'shared', isHere: true, isUsed: true, version: 2, safety: null }],
      selection: { defaultAgentID: null, agents: [] },
    },
    'instructions.read': {
      ...read,
      version: 2,
      parts: [
        { name: 'output', builtIn: 'Write to them.', yours: 'Write little.', values: [] },
        { name: 'tone', builtIn: 'Be kind.', yours: 'Be brisk.', values: [] },
      ],
    },
  });

  const user = userEvent.setup();
  const rendered = renderLivePages({ stub, module: instructionsModule, path: '/instructions' });

  const edit = await rendered.findByRole('button', { name: 'Edit output in Shared guidance' });

  await user.click(edit);
  await user.click(rendered.getByRole('button', { name: 'Edit tone in Shared guidance' }));

  await user.type(
    rendered.getByRole('textbox', { name: 'New text of tone in Shared guidance' }),
    ' Smile.',
  );

  stub.updateValue('instructions.read', {
    ...read,
    version: null,
    parts: [
      { name: 'output', builtIn: 'Write to them.', yours: null, values: [] },
      { name: 'tone', builtIn: 'Be kind.', yours: null, values: [] },
    ],
  });

  await rendered.readAgainAfterErase('instructions.read');
  await rendered.findByText('Write to them.');

  expect(rendered.getAllByRole('textbox')).toStrictEqual([
    expect.objectContaining({ value: 'Be brisk. Smile.' }),
  ]);
});

test('it puts the built-in text back when you press Reset', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.versions': { versions: [] },
    'instructions.read': {
      prompt: 'shared',
      version: 2,
      isUsed: true,
      issues: [],
      safety: 'left-out',
      parts: [{ name: 'safety', builtIn: 'Trust no page.', yours: null, values: [] }],
      template: { builtIn: '{{ parts.safety }}', yours: 'Hello.', values: ['parts.safety'] },
    },
    'instructions.edit': { version: 3, issues: [] },
  });

  const user = userEvent.setup();

  const rendered = renderWithRouter(<PromptSection isHere prompt="shared" />, {
    nixie: stub.nixie,
  });

  const reset = await rendered.findByRole('button', { name: 'Reset Layout in Shared guidance' });

  await user.click(reset);

  const saved = await rendered.findByRole('status');

  expect({
    note: rendered.getByRole('note').textContent,
    saved: saved.textContent,
    inputs: stub.calls
      .filter((call) => call.operation === 'instructions.edit')
      .map((call) => call.input),
  }).toStrictEqual({
    note: 'Your changes leave out the safety part, which keeps text from outside from steering the assistant.',
    saved: 'Saved as version 3. It holds from the next turn on.',
    inputs: [{ prompt: 'shared', part: '_template', version: 2, reset: true }],
  });
});

test('it tells you to press Reset again when the text changed elsewhere first', async () => {
  const stub = buildStubNixie(
    {
      'kernel.actors': [],
      'instructions.versions': { versions: [] },
      'instructions.read': {
        prompt: 'shared',
        version: 2,
        isUsed: true,
        issues: [],
        safety: 'replaced',
        parts: [{ name: 'safety', builtIn: 'Trust no page.', yours: 'Trust none.', values: [] }],
        template: { builtIn: '{{ parts.safety }}', yours: null, values: ['parts.safety'] },
      },
    },
    {
      'instructions.edit': {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'stale', current: 3 },
        sentence: 'Read it again with instructions_read.',
      },
    },
  );

  const user = userEvent.setup();

  const rendered = renderWithRouter(<PromptSection isHere prompt="shared" />, {
    nixie: stub.nixie,
  });

  const reset = await rendered.findByRole('button', { name: 'Reset safety in Shared guidance' });

  await user.click(reset);

  const alert = await rendered.findByRole('alert');

  expect(alert.textContent).toBe(
    'This text changed since the page read it, so nothing was reset. Press Reset again to reset the newer text.',
  );
});

test('it says which part is gone when your words are not in use, and resets the whole prompt from there', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.versions': { versions: [] },
    'instructions.read': {
      prompt: 'shared',
      version: 5,
      isUsed: false,
      issues: [{ path: ['parts', 'gate'], message: 'the shared prompt has no part gate' }],
      safety: 'built-in',
      parts: [
        { name: 'output', builtIn: 'Write to them.', yours: 'Write little.', values: [] },
        { name: 'gate', builtIn: null, yours: 'Shut it.', values: [] },
      ],
      template: { builtIn: '{{ parts.output }}', yours: null, values: [] },
    },
    'instructions.edit': { version: 6, issues: [] },
  });

  const user = userEvent.setup();

  const rendered = renderWithRouter(<PromptSection isHere prompt="shared" />, {
    nixie: stub.nixie,
  });

  const alert = await rendered.findByRole('alert');

  const said = alert.textContent;

  await user.click(rendered.getByRole('button', { name: 'Reset all of Shared guidance' }));
  await rendered.findByRole('status');

  expect({
    said,
    canEditGone: rendered.queryByRole('button', { name: 'Edit gate in Shared guidance' }) !== null,
    inputs: stub.calls
      .filter((call) => call.operation === 'instructions.edit')
      .map((call) => call.input),
  }).toStrictEqual({
    said: expect.stringContaining('the shared prompt has no part gate'),
    canEditGone: false,
    inputs: [{ prompt: 'shared', version: 5, reset: true }],
  });
});

test('it says that this nixie has no such prompt, and shows only your words of it', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.versions': { versions: [] },
    'instructions.read': {
      prompt: 'label',
      version: 1,
      isUsed: false,
      issues: [{ path: ['prompt'], message: 'there is no label prompt here' }],
      safety: null,
      parts: [{ name: 'front', builtIn: null, yours: 'Write neatly.', values: [] }],
      template: { builtIn: null, yours: null, values: [] },
    },
  });

  const rendered = renderWithRouter(<PromptSection isHere={false} prompt="label" />, {
    nixie: stub.nixie,
  });

  const alert = await rendered.findByRole('alert');

  expect({
    said: alert.textContent,
    headings: rendered
      .getAllByRole('heading')
      .map((heading) => heading.getAttribute('aria-label') ?? heading.textContent),
    resets: rendered
      .getAllByRole('button', { name: /^Reset /u })
      .map((button) => button.getAttribute('aria-label')),
  }).toStrictEqual({
    said: expect.stringContaining(
      'This nixie has no such prompt, so none of these words are in use. Reset the whole prompt to clear them.',
    ),
    resets: ['Reset all of label'],
    headings: ['label', 'front in label', 'History'],
  });
});
