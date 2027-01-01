import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { collectNotices } from '../operations/collect-notices.ts';
import { buildMockSkillEvent } from '../test-utils/build-mock-skill-event.ts';
import { createHeldSkills } from './create-held-skills.ts';

function setupTest() {
  return createHeldSkills();
}

test('it keeps a version with no recorded action without announcing a new assistant edit', () => {
  const held = setupTest();

  const written = buildMockSkillEvent({
    seq: 1,
    actorID: 'assistant',
    change: 'written',
    version: 1,
    body: {
      name: 'weave',
      files: {
        'SKILL.md': '---\nname: weave\ndescription: Repairs a mat.\n---\nWeave the reeds.\n',
      },
    },
  });

  held.projection.apply({ ...written, clear: { ...written.clear, actionID: null } });

  const entries = held.listWithChanges();
  const notices = collectNotices(entries, () => false, 10);

  expect({ entries, notices }).toStrictEqual({
    entries: [
      {
        skill: {
          item: { type: 'skills.skill', id: 'skill-1' },
          state: 'active',
          number: 1,
          name: 'weave',
          description: 'Repairs a mat.',
          version: expect.any(String),
          coveredTools: [],
          body: 'Weave the reeds.\n',
          files: [],
          isOn: true,
        },
        changes: [
          {
            changeID: 'event-1',
            seq: 1,
            atMs: 1,
            actorID: 'assistant',
            kind: 'write',
            number: 1,
            version: expect.any(String),
            actionID: null,
            isAsked: false,
            isNew: false,
          },
        ],
      },
    ],
    notices: [],
  });
});

test.each([
  ['approval', { isAsked: true }],
  ['creation', { isNew: true }],
])('it refuses a claim of %s without the action that made the change', (_label, mark) => {
  const held = setupTest();

  const written = buildMockSkillEvent({
    seq: 1,
    actorID: 'assistant',
    change: 'written',
    version: 1,
    body: {
      name: 'weave',
      files: {
        'SKILL.md': '---\nname: weave\ndescription: Repairs a mat.\n---\nWeave the reeds.\n',
      },
    },
  });

  const clear = { ...written.clear, actionID: null, ...mark };

  expect(() => held.projection.apply({ ...written, clear })).toThrowWithMessage(
    UnreadableEventError,
    'skills.skill-written has no usable actionID',
  );
});

test('it drops a skill when the replay feeds its erased current version after the older one', () => {
  const held = setupTest();

  held.projection.apply(
    buildMockSkillEvent({
      seq: 1,
      change: 'written',
      version: 1,
      body: {
        name: 'garden',
        files: { 'SKILL.md': '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
      },
    }),
  );

  held.projection.forget(buildMockSkillEvent({ seq: 2, change: 'edited', version: 2 }));

  expect(held.list()).toStrictEqual([]);
});

test.each([
  ['no files', { name: 'garden' }],
  ['files that fail the checks of a skill', { name: 'garden', files: { 'SKILL.md': 'Water.' } }],
])(
  'it leaves out a skill whose current version holds %s, and keeps the index going',
  (_case, body) => {
    const held = setupTest();

    held.projection.apply(
      buildMockSkillEvent({
        seq: 1,
        change: 'written',
        version: 1,
        body: {
          name: 'garden',
          files: { 'SKILL.md': '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
        },
      }),
    );

    held.projection.apply(buildMockSkillEvent({ seq: 2, change: 'edited', version: 2, body }));

    expect(held.list()).toStrictEqual([]);
  },
);

test('it keeps a skill when an older version is erased', () => {
  const held = setupTest();

  held.projection.apply(
    buildMockSkillEvent({
      seq: 1,
      change: 'written',
      version: 1,
      body: {
        name: 'garden',
        files: { 'SKILL.md': '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
      },
    }),
  );

  held.projection.apply(
    buildMockSkillEvent({
      seq: 2,
      change: 'edited',
      version: 2,
      body: {
        name: 'garden',
        files: { 'SKILL.md': '---\nname: garden\ndescription: Plans a bed.\n---\nWater daily.\n' },
      },
    }),
  );

  held.projection.forget(buildMockSkillEvent({ seq: 1, change: 'written', version: 1 }));

  expect(held.list().map((skill) => skill.body)).toStrictEqual(['Water daily.\n']);
});

test('it holds no skill once cleared', () => {
  const held = setupTest();

  held.projection.apply(
    buildMockSkillEvent({
      seq: 1,
      change: 'written',
      version: 1,
      body: {
        name: 'garden',
        files: { 'SKILL.md': '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
      },
    }),
  );

  held.projection.clear();

  expect(held.list()).toStrictEqual([]);
});
