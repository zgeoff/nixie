import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { SkillNotice } from './skill-notice.tsx';
import { buildMockOpenedSkill } from './test-utils/build-mock-opened-skill.ts';
import { buildMockSkillNotice } from './test-utils/build-mock-skill-notice.ts';

function setupTest() {
  return buildStubNixie({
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
    'skills.open': buildMockOpenedSkill({
      contents: [{ path: 'SKILL.md', text: 'Check the gusts.' }],
      yours: [{ path: 'SKILL.md', text: 'Check the wind.' }],
    }),
    'skills.retire': { name: 'kites', retired: true },
  });
}

test.each([
  ['a new skill', true, 'the new skill'],
  ['a new version', false, 'a new version of the skill'],
])('it names %s, its version and the rule that let it', async (_case, isNew, what) => {
  const stub = setupTest();

  const rendered = renderWithRouter(<SkillNotice notice={buildMockSkillNotice({ isNew })} />, {
    nixie: stub.nixie,
    modules: [
      {
        name: 'rules',
        nav: [],
        subjects: { types: ['rules.rule'], name: () => Promise.resolve('the rule “allow-skills”') },
      },
    ],
  });

  await rendered.findByText(/allow-skills/u);

  expect(stub.calls).toContainEqual({
    operation: 'kernel.activity',
    input: { actionID: 'action-2' },
  });

  expect(rendered.getByRole('note')).toHaveTextContent(
    `nixie saved ${what} kites, version 9c1f02ab41d0, under the rule “allow-skills”. · View`,
  );
});

test('it shows every word of a skill when you have none of that name', async () => {
  const stub = setupTest();

  stub.updateValue('skills.open', buildMockOpenedSkill({ yours: null }));

  const user = userEvent.setup();

  const rendered = renderWithRouter(<SkillNotice notice={buildMockSkillNotice()} />, {
    nixie: stub.nixie,
  });

  const opener = await rendered.findByRole('button', { name: 'View' });

  await user.click(opener);

  const changed = await rendered.findByRole('listitem', { name: 'SKILL.md' });

  expect({
    removed: changed.querySelector('del'),
    added: changed.querySelector('ins')?.textContent,
  }).toStrictEqual({ removed: null, added: 'Check the wind.' });
});

test('it shows the words that differ from your version when the view opens', async () => {
  const stub = setupTest();
  const user = userEvent.setup();

  const rendered = renderWithRouter(<SkillNotice notice={buildMockSkillNotice()} />, {
    nixie: stub.nixie,
  });

  const opener = await rendered.findByRole('button', { name: 'View' });

  await user.click(opener);

  const changed = await rendered.findByRole('listitem', { name: 'SKILL.md' });

  expect({
    removed: changed.querySelector('del')?.textContent,
    added: changed.querySelector('ins')?.textContent,
  }).toStrictEqual({ removed: 'wind.', added: 'gusts.' });
});

test.each([
  ['puts back your version', true, 'Undo puts back your version. Undo'],
  ['removes the skill', false, 'Undo removes the skill. Undo'],
])('it says that Undo %s, retires the skill and says so', async (_case, hasYours, sentence) => {
  const stub = setupTest();
  const user = userEvent.setup();

  const rendered = renderWithRouter(<SkillNotice notice={buildMockSkillNotice({ hasYours })} />, {
    nixie: stub.nixie,
  });

  const opener = await rendered.findByRole('button', { name: 'View' });

  await user.click(opener);

  const undo = rendered.getByRole('button', { name: 'Undo' });

  expect(undo.parentElement).toHaveTextContent(sentence);

  await user.click(undo);

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent('Undone.');

  expect(stub.calls).toContainEqual({
    operation: 'skills.retire',
    input: { name: 'kites' },
    clientActionID: expect.any(String),
  });
});

test('it offers no Undo for a version that is no longer in force', async () => {
  const stub = setupTest();
  const user = userEvent.setup();

  const rendered = renderWithRouter(
    <SkillNotice notice={buildMockSkillNotice({ isInForce: false })} />,
    { nixie: stub.nixie },
  );

  const opener = await rendered.findByRole('button', { name: 'View' });

  await user.click(opener);
  await rendered.findByText('This version is no longer in force.');

  expect(rendered.queryByRole('button', { name: 'Undo' })).toBeNull();
});

test('it keeps Undo and says why when the undo is refused', async () => {
  const stub = setupTest();

  stub.updateResult('skills.retire', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'refused', reason: 'No skill in force has that name.' },
  });

  const user = userEvent.setup();

  const rendered = renderWithRouter(<SkillNotice notice={buildMockSkillNotice()} />, {
    nixie: stub.nixie,
  });

  const opener = await rendered.findByRole('button', { name: 'View' });

  await user.click(opener);
  await user.click(rendered.getByRole('button', { name: 'Undo' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The undo did not finish.');
  expect(rendered.getByRole('button', { name: 'Undo' })).toBeEnabled();
});
