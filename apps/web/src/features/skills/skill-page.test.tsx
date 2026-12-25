import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { SkillPage } from './skill-page.tsx';
import { buildMockListedSkill } from './test-utils/build-mock-listed-skill.ts';
import { buildMockOpenedSkill } from './test-utils/build-mock-opened-skill.ts';

function setupTest(overrides: Parameters<typeof buildMockOpenedSkill>[0] = {}) {
  const stub = buildStubNixie({
    'kernel.actors': [{ id: 'actor-assistant', role: 'assistant', label: 'the assistant' }],
    'skills.list': { skills: [buildMockListedSkill()] },
    'skills.open': buildMockOpenedSkill(overrides),
    'skills.write': { kind: 'applied', name: 'kites', version: 'aaaabbbbccccdddd' },
    'skills.undo': { state: 'in-force' },
    'skills.retire': { kind: 'retired', name: 'kites' },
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
  await rendered.findByText(/your text can not be saved here/u);

  expect(rendered.getByRole('textbox', { name: 'Text of SKILL.md' })).toHaveValue(
    'Check the wind. Twice.',
  );
});

test.each([
  {
    label: 'Retire',
    state: 'in-force',
    kind: 'edit',
    call: { operation: 'skills.retire', input: { name: 'kites' } },
  },
  {
    label: 'Undo the last change',
    state: 'in-force',
    kind: 'edit',
    call: { operation: 'skills.undo', input: { changeID: 'change-2' } },
  },
  {
    label: 'Bring back',
    state: 'retired',
    kind: 'retire',
    call: { operation: 'skills.undo', input: { changeID: 'change-2' } },
  },
] as const)('it runs the change that $label names', async (row) => {
  const ctx = setupTest({
    state: row.state,
    history: [
      {
        changeID: 'change-2',
        kind: row.kind,
        version: 2,
        atMs: 1_800_000_000_000,
        actorID: 'actor-assistant',
      },
    ],
  });

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  const opener = await rendered.findByRole('button', { name: row.label });

  await ctx.user.click(opener);

  expect(ctx.stub.calls).toContainEqual({ ...row.call, clientActionID: expect.any(String) });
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

test('it marks the changed words of a version against the one before, or against yours', async () => {
  const ctx = setupTest({
    layer: 'assistant',
    contents: [{ path: 'SKILL.md', text: 'Check the gusts.' }],
    before: [{ path: 'SKILL.md', text: 'Check the wind.' }],
    yours: [{ path: 'SKILL.md', text: 'Check the sky.' }],
  });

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

test('it shows the files with no editor for a skill that another stands in for', async () => {
  const ctx = setupTest({ state: 'stood-in-for' });

  const rendered = renderWithRouter(<SkillPage skillID="skill-kites" />, {
    nixie: ctx.stub.nixie,
  });

  await rendered.findByText("To edit this skill, retire the assistant's skill of this name first.");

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

  await ctx.user.click(rendered.getByRole('button', { name: 'Retire' }));
  await rendered.findByText('No skill has this ID. It may be forgotten.');

  expect(rendered.queryByDisplayValue('Check the wind.')).toBeNull();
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
