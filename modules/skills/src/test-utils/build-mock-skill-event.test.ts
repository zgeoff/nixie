import { expect, test } from 'bun:test';
import { buildMockSkillEvent } from './build-mock-skill-event.ts';

test("it builds a skill's event with the version in its clear fields and the body in its data", () => {
  expect(
    buildMockSkillEvent({
      seq: 2,
      change: 'edited',
      version: 2,
      body: { name: 'garden', files: {} },
    }),
  ).toStrictEqual({
    eventID: 'event-2',
    seq: 2,
    atMs: 2,
    actorID: 'owner',
    kind: 'skills.skill-edited',
    subject: { type: 'skills.skill', id: 'skill-1' },
    shortID: null,
    references: [],
    clear: {
      actionID: 'action-1',
      isUserWorded: false,
      isAsked: false,
      isRevival: false,
      follows: null,
      versions: { change: 'edit', version: 2 },
    },
    origin: 'native',
    payload: { kind: 'present' },
    attachments: [],
    data: { body: { name: 'garden', files: {} } },
  });
});
