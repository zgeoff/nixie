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
      erasedResults: 0,
      withdrawnQuestions: 0,
      abandonedSends: 0,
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
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Text of beaches.md' }), ' South.');

  ctx.stub.updateValue(
    'skills.open',
    buildMockOpenedSkill({
      version: 'aaaabbbbccccdddd',
      contents: [{ path: 'SKILL.md', text: 'Check the wind. Twice.' }],
    }),
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  const saved = await rendered.findByText(/Saved as version/u);

  expect({
    saved: saved.textContent,
    writes: ctx.stub.calls.filter((call) => call.operation === 'skills.write'),
  }).toStrictEqual({
    saved: 'Saved as version aaaabbbbcccc.',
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

  expect(newer).toHaveTextContent('version ffffeeeedddd');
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

test.each([
  ['you have none of the name', [], {}],
  [
    'you have one behind it',
    [buildMockListedSkill({ state: 'stood-in-for', version: 'v-yours' })],
    { version: 'v-yours' },
  ],
])("it saves your edit of the assistant's skill as your own when %s", async (_case, own, base) => {
  const ctx = setupTest({ layer: 'assistant', version: 'v-theirs' });

  ctx.stub.updateValue('skills.list', {
    skills: [
      buildMockListedSkill({ skillID: 'skill-theirs', layer: 'assistant', version: 'v-theirs' }),
      ...own,
    ],
  });

  const rendered = renderWithRouter(<SkillPage skillID="skill-theirs" />, {
    nixie: ctx.stub.nixie,
  });

  await rendered.findByText(/The assistant's stays in front until you retire it/u);

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Edit' })).toBeEnabled();
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Text of SKILL.md' }), ' Twice.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  const saved = await rendered.findByText(/Saved as/u);

  expect({
    saved: saved.textContent,
    input: ctx.stub.calls.find((call) => call.operation === 'skills.write')?.input,
  }).toStrictEqual({
    saved: 'Saved as your own skill, version aaaabbbbcccc.',
    input: {
      name: 'kites',
      files: [{ path: 'SKILL.md', text: 'Check the wind. Twice.' }],
      ...base,
    },
  });
});

test.each([
  ['Retire', 'in-force', 'skills.retire'],
  ['Bring back', 'retired', 'skills.restore'],
] as const)('it runs the change that %s names', async (label, state, operation) => {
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

test("it sends you to your own retired skill before the assistant's comes back", async () => {
  const ctx = setupTest({ layer: 'assistant', state: 'retired' });

  ctx.stub.updateValue('skills.list', {
    skills: [buildMockListedSkill({ skillID: 'skill-yours', state: 'retired' })],
  });

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  const link = await rendered.findByRole('link', { name: 'Bring yours back' });

  expect(link).toHaveAttribute('href', '/skills/skill-yours');
  expect(rendered.queryByRole('button', { name: 'Bring back' })).toBeNull();
});

test('it forgets the skill after it says which one then comes back', async () => {
  const ctx = setupTest({
    layer: 'assistant',
    yours: [{ path: 'SKILL.md', text: 'Check the sky.' }],
  });

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  const opener = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(opener);

  const asked = rendered.getByRole('group', { name: 'Forget this skill' });

  expect(asked).toHaveTextContent('Your own skill kites then comes back into force.');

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

test("it shows each module's line once a skill is forgotten, and not before", async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
    modules: [{ name: 'shed', AfterForget: () => <p>The shed keeps a copy for a week.</p> }],
  });

  const ask = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(ask);

  const forget = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(forget).toBeEnabled();
  });

  const early = rendered.queryByText('The shed keeps a copy for a week.');

  await ctx.user.click(forget);

  const line = await rendered.findByText('The shed keeps a copy for a week.');

  expect(early).toBeNull();
  expect(line).toBeInTheDocument();
});

test('it marks the changed words of a version against the one before, or against yours', async () => {
  const ctx = setupTest();

  ctx.stub.updateValueByInput('skills.open', (input) =>
    buildMockOpenedSkill({
      layer: 'assistant',
      contents: [
        {
          path: 'SKILL.md',
          text: pickField(input, 'version') === 1 ? 'Check the wind.' : 'Check the gusts.',
        },
      ],
      yours: [{ path: 'SKILL.md', text: 'Check the sky.' }],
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

  const againstBefore = changed.querySelector('del')?.textContent;

  await ctx.user.click(rendered.getByRole('checkbox', { name: 'Compare with your skill' }));

  const againstYours = rendered
    .getByRole('list', { name: 'Changed words' })
    .querySelector('del')?.textContent;

  expect({ againstBefore, againstYours }).toStrictEqual({
    againstBefore: 'wind.',
    againstYours: 'sky.',
  });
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

test("it edits yours while the assistant's stands in for it, and says which is in front", async () => {
  const ctx = setupTest({ state: 'stood-in-for' });

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  await rendered.findByText(
    "The assistant's skill of this name stays in front of yours until you retire it.",
  );

  expect(rendered.getByRole('textbox', { name: 'Text of SKILL.md' })).toBeEnabled();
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

  await ctx.user.click(rendered.getByRole('button', { name: 'Retire' }));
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
    'SkillsNo skill has this ID. It may be forgotten.',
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

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Retire' })).toBeEnabled();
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
    expect(rendered.getByRole('main').textContent).toBe('SkillsLoading the skill…');
  });
});

test('it opens a skill that comes with nixie by its name, to read and not to edit', async () => {
  const ctx = setupTest({
    skillID: null,
    number: null,
    name: 'screens:widgets',
    layer: 'included',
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
