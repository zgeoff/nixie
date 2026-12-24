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
      before: [{ path: 'SKILL.md', text: 'Check the wind.' }],
    }),
    'skills.undo': { state: 'in-force' },
    'skills.retire': { kind: 'retired', name: 'kites' },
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

test('it shows the words each file changed when the view opens', async () => {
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
  ['Undo', false, 'skills.undo', { changeID: 'change-2' }],
  ['Remove the skill', false, 'skills.retire', { name: 'kites' }],
  ['Put yours back', true, 'skills.retire', { name: 'kites' }],
])('it runs the change that %s names', async (label, hasYours, operation, input) => {
  const stub = setupTest();
  const user = userEvent.setup();

  const rendered = renderWithRouter(<SkillNotice notice={buildMockSkillNotice({ hasYours })} />, {
    nixie: stub.nixie,
  });

  const opener = await rendered.findByRole('button', { name: 'View' });

  await user.click(opener);
  await user.click(rendered.getByRole('button', { name: label }));

  expect(stub.calls).toContainEqual({ operation, input, clientActionID: expect.any(String) });
});

test.each([
  ['undone', 'Undone.'],
  ['changed-since', 'The skill changed after this version.'],
] as const)('it offers no button for a version that is %s', async (undo, text) => {
  const stub = setupTest();
  const user = userEvent.setup();

  const rendered = renderWithRouter(<SkillNotice notice={buildMockSkillNotice({ undo })} />, {
    nixie: stub.nixie,
  });

  const opener = await rendered.findByRole('button', { name: 'View' });

  await user.click(opener);
  await rendered.findByText(text);

  expect(rendered.queryByRole('button', { name: /Undo|Remove/u })).toBeNull();
});
