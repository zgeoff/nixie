import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { nameSkillSubject } from './name-skill-subject.ts';
import { buildMockListedSkill } from './test-utils/build-mock-listed-skill.ts';

test.each([
  ['its name', 'skill-kites', 'the skill “kites”'],
  ['nothing once it is forgotten', 'skill-gone', null],
])('#nameSkillSubject gives a skill %s', async (_case, id, name) => {
  const stub = buildStubNixie({ 'skills.list': { skills: [buildMockListedSkill()] } });
  const read: ReadAct = (operation, input) => runRead(stub.nixie, operation, input);

  const named = await nameSkillSubject({ type: 'skills.skill', id }, read);

  expect(named).toBe(name);
});
