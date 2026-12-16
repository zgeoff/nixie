import type { ImportRecord } from '@heynixie/events/import';
import { SKILL_SUBJECT_TYPE } from '@heynixie/skills';
import type { ImportedSkill } from './types.ts';

export interface EventIdentity {
  readonly assistantID: string;

  // the imported history event that holds a v1 record
  readonly eventIDOf: (sequence: number) => string;
  readonly newID: () => string;
}

// A written skill becomes the skills feature's own write, by the assistant at v1's approval time,
// and a retired one is retired after it, so the assistant can restore it. The write names each v1
// record of the skill as copied from, so forgetting the skill erases them too.
export function buildSkillEvents(
  skill: ImportedSkill,
  identity: EventIdentity,
): readonly ImportRecord[] {
  const subject = { type: SKILL_SUBJECT_TYPE, id: skill.name };

  const written: ImportRecord = {
    eventID: identity.newID(),
    atMs: skill.writtenAtMs,
    actorID: identity.assistantID,
    kind: 'skills.written',
    subject,
    references: skill.sourceSequences.map((sequence) => ({
      role: 'copied-from',
      target: { type: 'event', id: identity.eventIDOf(sequence) },
    })),
    content: { kind: 'present', payload: { version: skill.version, files: { ...skill.files } } },
  };

  if (skill.retiredAtMs === null) {
    return [written];
  }

  return [
    written,
    {
      eventID: identity.newID(),
      atMs: skill.retiredAtMs,
      actorID: identity.assistantID,
      kind: 'skills.retired',
      subject,
      content: { kind: 'present', payload: { retired: true } },
    },
  ];
}
