import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { SkillNotice } from './skill-notice.tsx';
import { buildMockOpenedSkill } from './test-utils/build-mock-opened-skill.ts';
import { buildMockSkillNotice } from './test-utils/build-mock-skill-notice.ts';

function setupTest() {
  const stub = buildStubNixie({
    'kernel.activity': {
      records: [
        buildMockActionRecord({
          id: 'action-2',
          rulings: [
            {
              check: 'new',
              phase: 'commit',
              atMs: 1_800_000_000_000,
              ruling: {
                kind: 'allow',
                reason: {
                  text: 'allowed',
                  credits: [{ item: { type: 'rules.rule', id: 'rule-1' }, version: 1 }],
                },
              },
            },
          ],
        }),
      ],
      nextAfterSeq: 0,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
    'skills.retire': { name: 'kites', retired: true },
    'skills.write': { kind: 'applied', name: 'kites', version: 'restored' },
  });

  stub.updateValueByInput('skills.open', (input) =>
    buildMockOpenedSkill({
      contents: [
        {
          path: 'SKILL.md',
          text: pickField(input, 'version') === 1 ? 'Check the wind.' : 'Check the gusts.',
        },
      ],
    }),
  );

  return stub;
}

test.each([
  ['a new skill', true, 'Added'],
  ['a new version', false, 'Updated'],
])('it names %s and its rule and keeps the version with the files', async (_case, isNew, verb) => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const rendered = renderWithRouter(
    <SkillNotice notice={buildMockSkillNotice({ isNew, number: 4 })} />,
    {
      nixie: ctx.nixie,
      modules: [
        {
          name: 'rules',
          nav: [],
          subjects: {
            types: ['rules.rule'],
            name: () => Promise.resolve('the rule “allow-skills”'),
          },
        },
      ],
    },
  );

  await rendered.findByText(/allow-skills/u);

  expect(ctx.calls).toContainEqual({
    operation: 'kernel.activity',
    input: { actionID: 'action-2' },
  });

  const note = rendered.getByRole('note');

  expect(note).toHaveTextContent(`${verb} skill “kites” under the rule “allow-skills”`);
  expect(note).not.toHaveTextContent('Version');

  await user.click(rendered.getByRole('button', { name: 'View' }));

  expect(note).toHaveTextContent('Version 4');
});

test('it shows the skill change and its undo directly inside the expanded tool', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(<SkillNotice notice={buildMockSkillNotice()} isInTool />, {
    nixie: ctx.nixie,
  });

  const undo = await rendered.findByRole('button', { name: 'Undo' });

  expect(undo).toBeEnabled();

  expect(rendered.getByRole('link', { name: 'Open the skill' })).toHaveAttribute(
    'href',
    '/skills/skill-kites',
  );

  expect(rendered.queryByRole('button', { name: 'View' })).toBeNull();
  expect(rendered.getByText(/Allowed by .*rule-1/u)).toBeVisible();
});

test('it identifies the open change and links to the saved skill', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const notice = buildMockSkillNotice();
  const rendered = renderWithRouter(<SkillNotice notice={notice} />, { nixie: ctx.nixie });

  const view = await rendered.findByRole('button', {
    name: 'View',
    expanded: false,
    description: /rule-1/u,
  });

  await user.click(view);
  await rendered.findByRole('listitem', { name: 'SKILL.md' });

  expect(
    rendered.getByRole('button', { name: 'Hide', expanded: true }),
  ).toHaveAccessibleDescription(/skill “kites”/u);

  expect(rendered.getByRole('link', { name: 'Open the skill' })).toHaveAttribute(
    'href',
    `/skills/${notice.skillID}`,
  );
});

test('it shows every word of a new skill', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const rendered = renderWithRouter(
    <SkillNotice notice={buildMockSkillNotice({ isNew: true, number: 1 })} />,
    {
      nixie: ctx.nixie,
    },
  );

  const opener = await rendered.findByRole('button', { name: 'View', description: /rule-1/u });

  await user.click(opener);

  const changed = await rendered.findByRole('listitem', { name: 'SKILL.md' });

  expect({
    removed: changed.querySelector('del'),
    added: changed.querySelector('ins')?.textContent,
  }).toStrictEqual({ removed: null, added: 'Check the wind.' });
});

test('it shows the words that differ from the previous version', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const rendered = renderWithRouter(<SkillNotice notice={buildMockSkillNotice()} />, {
    nixie: ctx.nixie,
  });

  const opener = await rendered.findByRole('button', { name: 'View', description: /rule-1/u });

  await user.click(opener);

  const changed = await rendered.findByRole('listitem', { name: 'SKILL.md' });

  expect({
    removed: changed.querySelector('del')?.textContent,
    added: changed.querySelector('ins')?.textContent,
  }).toStrictEqual({ removed: 'wind.', added: 'gusts.' });
});

test('it undoes an edit by saving the preceding files against the version in the notice', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const notice = buildMockSkillNotice();
  const rendered = renderWithRouter(<SkillNotice notice={notice} />, { nixie: ctx.nixie });

  const opener = await rendered.findByRole('button', { name: 'View', description: /rule-1/u });

  await user.click(opener);

  const undo = await rendered.findByRole('button', { name: 'Undo' });

  await user.click(undo);

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent('Undone.');

  expect(ctx.calls).toContainEqual({
    operation: 'skills.write',
    input: {
      name: 'kites',
      version: notice.version,
      changeID: notice.changeID,
      files: [{ path: 'SKILL.md', text: 'Check the wind.' }],
    },
    clientActionID: expect.any(String),
  });
});

test.each([
  ['a new skill', buildMockSkillNotice({ isNew: true, number: 1 }), 'write'],
  ['a restored skill', buildMockSkillNotice({ isNew: false, number: 1 }), 'restore'],
] as const)('it undoes %s by retiring it', async (_case, notice, kind) => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.updateValue(
    'skills.open',
    buildMockOpenedSkill({
      history: [
        {
          changeID: notice.changeID,
          kind,
          version: 1,
          atMs: notice.atMs,
          actorID: 'actor-assistant',
        },
      ],
    }),
  );

  const rendered = renderWithRouter(<SkillNotice notice={notice} />, { nixie: ctx.nixie });

  const opener = await rendered.findByRole('button', { name: 'View', description: /rule-1/u });

  await user.click(opener);

  const undo = await rendered.findByRole('button', { name: 'Undo' });

  expect(undo.parentElement).toHaveTextContent('Undo retires the skill. Undo');

  expect(
    ctx.calls.filter((call) => call.operation === 'skills.open').map((call) => call.input),
  ).toStrictEqual([{ skillID: notice.skillID, version: 1 }]);

  await user.click(undo);

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent('Undone.');

  expect(ctx.calls).toContainEqual({
    operation: 'skills.retire',
    input: { name: 'kites', changeID: notice.changeID },
    clientActionID: expect.any(String),
  });
});

test('it offers no Undo for a version that is no longer in force', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const rendered = renderWithRouter(
    <SkillNotice notice={buildMockSkillNotice({ isInForce: false })} />,
    { nixie: ctx.nixie },
  );

  const opener = await rendered.findByRole('button', { name: 'View', description: /rule-1/u });

  await user.click(opener);
  await rendered.findByText('The skill has changed since then.');

  expect(rendered.queryByRole('button', { name: 'Undo' })).toBeNull();
});

test('it tells you when the skill changed between opening its notice and pressing Undo', async () => {
  const ctx = setupTest();

  ctx.updateResult('skills.retire', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'refused', reason: 'The skill has changed since then. Nothing was undone.' },
    sentence: 'The skill has changed since then. Nothing was undone.',
  });

  const user = userEvent.setup();

  const rendered = renderWithRouter(
    <SkillNotice notice={buildMockSkillNotice({ isNew: true, number: 1 })} />,
    {
      nixie: ctx.nixie,
    },
  );

  const opener = await rendered.findByRole('button', { name: 'View', description: /rule-1/u });

  await user.click(opener);

  const undo = await rendered.findByRole('button', { name: 'Undo' });

  await user.click(undo);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The skill has changed since then. Nothing was undone.');
  expect(rendered.queryByText('Undone.')).toBeNull();
  expect(rendered.getByRole('button', { name: 'Undo' })).toBeEnabled();
});
