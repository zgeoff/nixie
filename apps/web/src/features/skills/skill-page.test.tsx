import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { SkillPage } from './skill-page.tsx';
import { skillsModule } from './skills-module.tsx';
import { buildMockListedSkill } from './test-utils/build-mock-listed-skill.ts';
import { buildMockOpenedSkill } from './test-utils/build-mock-opened-skill.ts';

function setupTest(overrides: Parameters<typeof buildMockOpenedSkill>[0] = {}) {
  const stub = buildStubNixie({
    'kernel.actors': [{ id: 'actor-assistant', role: 'assistant', label: 'the assistant' }],
    'skills.list': { skills: [buildMockListedSkill()] },
    'skills.open': buildMockOpenedSkill(overrides),
    'skills.write': { kind: 'applied', name: 'kites', version: 'aaaabbbbccccdddd' },
    'skills.retire': { name: 'kites', retired: true },
    'skills.restore': { name: 'kites', retired: false },
    'kernel.forget': {
      erasedEvents: 1,
    },
  });

  return { stub, user: userEvent.setup() };
}

test('it saves every file with one write, against the version you opened', async () => {
  const ctx = setupTest({
    contents: [
      { path: 'SKILL.md', text: 'Check the wind.' },
      { path: 'beaches.md', text: 'North.' },
    ],
  });

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  const box = await rendered.findByRole('textbox', { name: 'Text of SKILL.md' });

  await ctx.user.type(box, ' Twice.');
  await ctx.user.selectOptions(rendered.getByRole('combobox', { name: 'File' }), 'beaches.md');
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Text of beaches.md' }), ' South.');

  ctx.stub.updateValue(
    'skills.open',
    buildMockOpenedSkill({
      version: 'aaaabbbbccccdddd',
      number: 2,
      contents: [{ path: 'SKILL.md', text: 'Check the wind. Twice.' }],
    }),
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  const saved = await rendered.findByText(/Saved as version/u);

  expect({
    saved: saved.textContent,
    writes: ctx.stub.calls.filter((call) => call.operation === 'skills.write'),
  }).toStrictEqual({
    saved: 'Saved as version 2.',
    writes: [
      {
        operation: 'skills.write',
        clientActionID: expect.any(String),
        input: {
          name: 'kites',
          version: '9c1f02ab41d0e5b7',
          files: [
            { path: 'SKILL.md', text: 'Check the wind. Twice.' },
            { path: 'beaches.md', text: 'North. South.' },
          ],
        },
      },
    ],
  });
});

test('it keeps your text when the skill changed meanwhile, and saves it over the new version', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  const box = await rendered.findByRole('textbox', { name: 'Text of SKILL.md' });

  await ctx.user.type(box, ' Twice.');

  ctx.stub.updateValue(
    'skills.open',
    buildMockOpenedSkill({
      version: 'ffffeeeeddddcccc',
      number: 3,
      contents: [{ path: 'SKILL.md', text: 'Check the gusts.' }],
    }),
  );

  ctx.stub.updateResult('skills.write', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'stale', name: 'kites', version: 'ffffeeeeddddcccc' },
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  const newer = await rendered.findByRole('group', { name: 'A newer version' });

  const kept = rendered.getByRole('textbox', { name: 'Text of SKILL.md' });

  expect(newer).toHaveTextContent('version 3 while');
  expect(kept).toHaveValue('Check the wind. Twice.');

  ctx.stub.updateValue('skills.write', {
    kind: 'applied',
    name: 'kites',
    version: 'aaaabbbbccccdddd',
  });

  ctx.stub.updateValue(
    'skills.open',
    buildMockOpenedSkill({
      version: 'aaaabbbbccccdddd',
      contents: [{ path: 'SKILL.md', text: 'Check the wind. Twice.' }],
    }),
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Save yours over it' }));
  await rendered.findByText(/Saved as version/u);

  expect(ctx.stub.calls.findLast((call) => call.operation === 'skills.write')).toMatchObject({
    input: {
      version: 'ffffeeeeddddcccc',
      files: [{ path: 'SKILL.md', text: 'Check the wind. Twice.' }],
    },
  });
});

test('it keeps your text on the page when the skill is retired while you edit', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  const box = await rendered.findByRole('textbox', { name: 'Text of SKILL.md' });

  await ctx.user.type(box, ' Twice.');

  ctx.stub.updateValue('skills.open', buildMockOpenedSkill({ state: 'retired' }));

  ctx.stub.updateResult('skills.write', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'stale', name: 'kites', version: null },
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));
  await rendered.findByText(/Bring it back to save your text/u);

  expect(rendered.getByRole('textbox', { name: 'Text of SKILL.md' })).toHaveValue(
    'Check the wind. Twice.',
  );
});

test('it drops your text for the new version when you take that one', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  const box = await rendered.findByRole('textbox', { name: 'Text of SKILL.md' });

  await ctx.user.type(box, ' Twice.');

  ctx.stub.updateValue(
    'skills.open',
    buildMockOpenedSkill({
      version: 'ffffeeeeddddcccc',
      contents: [{ path: 'SKILL.md', text: 'Check the gusts.' }],
    }),
  );

  ctx.stub.updateResult('skills.write', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'stale', name: 'kites', version: 'ffffeeeeddddcccc' },
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  const taker = await rendered.findByRole('button', { name: 'Take the new version' });

  await ctx.user.click(taker);

  expect(rendered.getByRole('textbox', { name: 'Text of SKILL.md' })).toHaveValue(
    'Check the gusts.',
  );

  expect(rendered.queryByRole('group', { name: 'A newer version' })).toBeNull();
});

test('it asks before retiring a skill and gives the focus back when cancelled', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, { nixie: ctx.stub.nixie });

  const actions = await rendered.findByRole('button', { name: 'Skill actions' });

  await ctx.user.click(actions);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Retire' }));

  expect(rendered.getByRole('button', { name: 'Keep active' })).toHaveFocus();

  await ctx.user.keyboard('{Escape}');

  expect(actions).toHaveFocus();
  expect(ctx.stub.calls.filter((call) => call.operation === 'skills.retire')).toStrictEqual([]);

  await ctx.user.click(actions);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Retire' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Retire skill' }));

  expect(ctx.stub.calls).toContainEqual({
    operation: 'skills.retire',
    input: { name: 'kites' },
    clientActionID: expect.any(String),
  });
});

test('it brings back a retired skill', async () => {
  const label = 'Bring back';
  const state = 'retired';
  const operation = 'skills.restore';
  const ctx = setupTest({ state });

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: label })).toBeEnabled();
  });

  await ctx.user.click(rendered.getByRole('button', { name: label }));

  expect(ctx.stub.calls).toContainEqual({
    operation,
    input: { name: 'kites' },
    clientActionID: expect.any(String),
  });
});

test('it moves the focus to a control of the skill once you bring it back', async () => {
  const ctx = setupTest({ state: 'retired' });

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  const restore = await rendered.findByRole('button', { name: 'Bring back' });

  await waitFor(() => {
    expect(restore).toBeEnabled();
  });

  ctx.stub.updateValue('skills.open', buildMockOpenedSkill({ state: 'in-force' }));

  await ctx.user.click(restore);

  await waitFor(() => {
    expect(restore).not.toBeInTheDocument();
  });

  expect(rendered.getByRole('switch', { name: 'Use kites' })).toHaveFocus();
});

test('it forgets the skill after you confirm that every version will be erased', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  const actions = await rendered.findByRole('button', { name: 'Skill actions' });

  await ctx.user.click(actions);

  const opener = rendered.getByRole('menuitem', { name: 'Forget' });

  await ctx.user.click(opener);

  const asked = rendered.getByRole('dialog', { name: 'Forget this skill?' });

  expect(asked).toHaveTextContent('nixie erases every version of it.');

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeEnabled();
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  const forgotten = await rendered.findByText('The skill is forgotten.');

  expect({
    forgotten: forgotten.textContent,
    forgets: ctx.stub.calls.filter((call) => call.operation === 'kernel.forget'),
  }).toStrictEqual({
    forgotten: 'The skill is forgotten.',
    forgets: [
      {
        operation: 'kernel.forget',
        clientActionID: expect.any(String),
        input: { subject: { type: 'skills.skill', id: 'skill-kites' } },
      },
    ],
  });
});

test('it warns of older backups once a skill is forgotten, and not before', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  const actions = await rendered.findByRole('button', { name: 'Skill actions' });

  await ctx.user.click(actions);

  const ask = rendered.getByRole('menuitem', { name: 'Forget' });

  await ctx.user.click(ask);

  const forget = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(forget).toBeEnabled();
  });

  const early = rendered.queryByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  await ctx.user.click(forget);

  const line = await rendered.findByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  expect(early).toBeNull();
  expect(line).toBeInTheDocument();
});

test('it marks the changed words of a version against the preceding version', async () => {
  const ctx = setupTest();

  ctx.stub.updateValueByInput('skills.open', (input) =>
    buildMockOpenedSkill({
      contents: [
        {
          path: 'SKILL.md',
          text: pickField(input, 'version') === 1 ? 'Check the wind.' : 'Check the gusts.',
        },
      ],
      history: [
        {
          changeID: 'change-2',
          kind: 'edit',
          version: 2,
          atMs: 1_800_000_000_000,
          actorID: 'actor-assistant',
        },
      ],
    }),
  );

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  const opener = await rendered.findByRole('button', { name: 'View' });

  await ctx.user.click(opener);

  const changed = await rendered.findByRole('list', { name: 'Changed words' });

  expect(changed.querySelector('del')?.textContent).toBe('wind.');
  expect(changed.querySelector('ins')?.textContent).toBe('gusts.');
});

test('it shows the files with no editor for a retired skill', async () => {
  const ctx = setupTest({ state: 'retired' });

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  await rendered.findByText('Bring the skill back to edit it.');

  expect(rendered.getByRole('listitem', { name: 'SKILL.md' })).toHaveTextContent('Check the wind.');
  expect(rendered.queryByRole('textbox')).toBeNull();
});

test('it says that a skill is gone when no skill has the ID', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('skills.open', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  const rendered = renderWithRouter(<SkillPage skillID="skill-none" />, {
    nixie: ctx.stub.nixie,
  });

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('No skill has this ID. It may be forgotten.');
});

test('it takes the text off the page once the skill is forgotten elsewhere', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  await rendered.findByDisplayValue('Check the wind.');

  ctx.stub.updateResult('skills.open', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Skill actions' }));
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Retire' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Retire skill' }));
  await rendered.findByText('No skill has this ID. It may be forgotten.');

  expect(rendered.queryByDisplayValue('Check the wind.')).toBeNull();
});

test('it keeps the words of a forgotten skill away when a later read of it fails', async () => {
  const ctx = setupTest();

  const rendered = renderLivePages({
    stub: ctx.stub,
    module: skillsModule,
    path: '/skills/skill-kites',
  });

  await rendered.findByRole('heading', { name: 'kites' });

  ctx.stub.updateResult('skills.open', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  await rendered.readAgainAfterErase('skills.open');
  await rendered.findByText('No skill has this ID. It may be forgotten.');

  ctx.stub.updateResult('skills.open', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  // the page has drawn the end of the first read by the time the second one starts
  await rendered.readAgainAfterErase('skills.open');
  await rendered.readAgainAfterErase('skills.open');

  expect(rendered.getByRole('main').textContent).toBe(
    'Back to skillsSkillNo skill has this ID. It may be forgotten.',
  );
});

test('it keeps the buttons of the next skill on after one was forgotten while the page was hidden', async () => {
  const ctx = setupTest();

  const rendered = renderLivePages({
    stub: ctx.stub,
    module: skillsModule,
    path: '/skills/skill-kites',
  });

  const opener = await rendered.findByRole('button', { name: 'View' });

  await ctx.user.click(opener);
  await rendered.findByRole('list', { name: 'Changed words' });

  rendered.page.hide();

  ctx.stub.updateResult('skills.open', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  rendered.page.show();

  await rendered.openStream(2);
  await rendered.findByText('No skill has this ID. It may be forgotten.');

  ctx.stub.updateValue(
    'skills.open',
    buildMockOpenedSkill({ skillID: 'skill-tides', name: 'tides' }),
  );

  await rendered.router.navigate({ to: '/skills/skill-tides' });
  await rendered.findByRole('heading', { name: 'tides' });
  await ctx.user.click(rendered.getByRole('button', { name: 'Skill actions' }));

  await waitFor(() => {
    expect(rendered.getByRole('menuitem', { name: 'Retire' })).toBeEnabled();
  });
});

test('it shows none of the words of a skill forgotten in another tab when you go back to it', async () => {
  const ctx = setupTest();

  const rendered = renderLivePages({
    stub: ctx.stub,
    module: skillsModule,
    path: '/skills/skill-kites',
  });

  await rendered.findByRole('heading', { name: 'kites' });

  ctx.stub.updateValue(
    'skills.open',
    buildMockOpenedSkill({ skillID: 'skill-tides', name: 'tides' }),
  );

  await rendered.router.navigate({ to: '/skills/skill-tides' });
  await rendered.findByRole('heading', { name: 'tides' });
  await rendered.readAgainAfterErase('skills.open');

  // nixie has not answered yet when the page draws again
  ctx.stub.hold('skills.open');

  await rendered.router.navigate({ to: '/skills/skill-kites' });

  await waitFor(() => {
    expect(rendered.getByRole('main').textContent).toBe('Back to skillsSkillLoading the skill…');
  });
});

test('it opens a skill that comes with nixie by its name, to read and not to edit', async () => {
  const ctx = setupTest({
    skillID: null,
    number: null,
    name: 'screens:widgets',
    contents: [{ path: 'SKILL.md', text: 'Draw once.' }],
    history: [],
  });

  const rendered = renderWithRouter(<SkillPage skillID="screens:widgets" />, {
    nixie: ctx.stub.nixie,
  });

  await rendered.findByText('Draw once.');

  expect({
    asked: ctx.stub.calls.find((call) => call.operation === 'skills.open')?.input,
    boxes: rendered.queryAllByRole('textbox').length,
    buttons: rendered.queryAllByRole('button').length,
    switches: rendered.getAllByRole('switch').length,
  }).toStrictEqual({ asked: { name: 'screens:widgets' }, boxes: 0, buttons: 0, switches: 1 });
});

test('it focuses the new path when you add a file', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, { nixie: ctx.stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add a file' });

  await ctx.user.click(add);

  expect(rendered.getByLabelText('Path of file 2')).toHaveFocus();
});

test('it previews changed words before you save', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, { nixie: ctx.stub.nixie });

  const box = await rendered.findByRole('textbox', { name: 'Text of SKILL.md' });

  await ctx.user.type(box, ' Twice.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Review changes' }));

  const changes = rendered.getByRole('list', { name: 'Unsaved changes' });

  expect(changes.querySelector('ins')).toHaveTextContent('Twice.');
  expect(ctx.stub.calls.filter((call) => call.operation === 'skills.write')).toStrictEqual([]);
});

test('it keeps the edited file when you cancel leaving it out', async () => {
  const ctx = setupTest({
    contents: [
      { path: 'SKILL.md', text: 'Check the wind.' },
      { path: 'flags.md', text: 'Use red.' },
    ],
  });

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, { nixie: ctx.stub.nixie });

  const picker = await rendered.findByRole('combobox', { name: 'File' });

  await ctx.user.selectOptions(picker, 'flags.md');
  await ctx.user.type(rendered.getByLabelText('Text of flags.md'), ' Or blue.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Leave out flags.md' }));

  expect(rendered.getByRole('dialog', { name: 'Leave out flags.md?' })).toBeVisible();
  expect(rendered.getByRole('button', { name: 'Keep file' })).toHaveFocus();

  await ctx.user.click(rendered.getByRole('button', { name: 'Keep file' }));

  expect(rendered.getByLabelText('Text of flags.md')).toHaveValue('Use red. Or blue.');
  expect(ctx.stub.calls.filter((call) => call.operation === 'skills.write')).toStrictEqual([]);
});

test('it retries the skill after a failed read', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('skills.open', { kind: 'unreachable', operation: 'skills.open' });

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, { nixie: ctx.stub.nixie });

  const retry = await rendered.findByRole('button', { name: 'Try again' });

  ctx.stub.updateValue('skills.open', buildMockOpenedSkill());

  await ctx.user.click(retry);

  const heading = await rendered.findByRole('heading', { name: 'kites' });

  expect(heading).toBeVisible();
  expect(rendered.queryByRole('alert')).toBeNull();
});

test('it keeps a draft through a failed save and failed refresh', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, { nixie: ctx.stub.nixie });

  const box = await rendered.findByLabelText('Text of SKILL.md');

  await ctx.user.type(box, ' Twice.');

  ctx.stub.updateResult('skills.write', { kind: 'unreachable', operation: 'skills.write' });
  ctx.stub.updateResult('skills.open', { kind: 'unreachable', operation: 'skills.open' });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  const retry = await rendered.findByRole('button', { name: 'Try again' });

  expect(rendered.getByLabelText('Text of SKILL.md')).toBeVisible();

  ctx.stub.updateValue('skills.open', buildMockOpenedSkill());

  await ctx.user.click(retry);

  await waitFor(() => {
    expect(rendered.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  expect(rendered.getByLabelText('Text of SKILL.md')).toHaveValue('Check the wind. Twice.');
});

test('it clears the draft when access is denied', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, { nixie: ctx.stub.nixie });

  const box = await rendered.findByLabelText('Text of SKILL.md');

  await ctx.user.type(box, ' Twice.');

  ctx.stub.updateResult('skills.write', { kind: 'unreachable', operation: 'skills.write' });

  ctx.stub.updateResult('skills.open', {
    kind: 'denied',
    actionID: 'action-1',
    reason: { text: 'Read denied', credits: [] },
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));
  await rendered.findByRole('button', { name: 'Try again' });

  expect(rendered.queryByDisplayValue('Check the wind. Twice.')).toBeNull();
});

test('it keeps the added file selected after the server sorts its files', async () => {
  const first = { path: 'SKILL.md', text: 'Check the wind.' };
  const last = { path: 'z.md', text: 'West.' };
  const ctx = setupTest({ contents: [first, last] });
  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, { nixie: ctx.stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add a file' });

  await ctx.user.click(add);
  await ctx.user.type(rendered.getByLabelText('Path of file 3'), 'a.md');
  await ctx.user.type(rendered.getByLabelText('Text of a.md'), 'South.');

  ctx.stub.updateValue(
    'skills.open',
    buildMockOpenedSkill({
      version: 'aaaabbbbccccdddd',
      contents: [first, { path: 'a.md', text: 'South.' }, last],
    }),
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));
  await rendered.findByText(/Saved as version/u);

  expect(rendered.getByRole('combobox', { name: 'File' })).toHaveDisplayValue('a.md');
});
