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
  ).toMatchObject({
    eventID: 'event-2',
    kind: 'skills.skill-edited',
    subject: { type: 'skills.skill', id: 'skill-1' },
    clear: { versions: { change: 'edit', version: 2 } },
    data: { body: { name: 'garden', files: {} } },
  });
});
