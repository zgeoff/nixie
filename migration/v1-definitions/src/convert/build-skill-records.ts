import type { ImportRecord } from '@heynixie/events/import';
import { SKILL_VERSIONS } from '@heynixie/skills/import';
import { buildImportRecords } from '@heynixie/versions/import';
import invariant from 'tiny-invariant';
import type { ImportedSkill } from '../types.ts';

export interface RecordIdentity {
  // who wrote the skill, the assistant or the owner
  readonly writerID: string;

  // the imported history event that holds a v1 record
  readonly eventIDOf: (sequence: number) => string;
  readonly newID: () => string;
  readonly newShortID: () => string;
}

// v1's record of the action isn't an action of v2, so the version names none.
const IMPORTED_CLEAR = {
  actionID: null,
  isUserWorded: false,
  isAsked: false,
  isRevival: false,
  follows: null,
} as const;

// A written skill becomes a skill in the layer of who wrote it, written at v1's approval time and retired after it when v1 retired it, so the assistant can restore it. It names each v1
// record of the skill as copied from, so forgetting the skill erases them too.
export function buildSkillRecords(
  skill: ImportedSkill,
  identity: RecordIdentity,
): readonly ImportRecord[] {
  const built = buildImportRecords(SKILL_VERSIONS, {
    itemID: identity.newID(),
    shortID: identity.newShortID(),
    firstVersion: 1,
    versions: [
      {
        eventID: identity.newID(),
        atMs: skill.writtenAtMs,
        actorID: identity.writerID,
        content: { kind: 'present', body: { name: skill.name, files: { ...skill.files } } },
        clear: IMPORTED_CLEAR,
        references: skill.sourceSequences.map((sequence) => ({
          role: 'copied-from',
          target: { type: 'event', id: identity.eventIDOf(sequence) },
        })),
      },
    ],
    flags: [],
    retired:
      skill.retiredAtMs === null
        ? null
        : { eventID: identity.newID(), atMs: skill.retiredAtMs, actorID: identity.writerID },
  });

  invariant(built.kind === 'records', `the planned skill ${skill.name} builds its records`);

  return built.records;
}
