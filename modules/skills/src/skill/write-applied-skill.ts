import type { SkillVersion } from '@heynixie/definitions';
import { writeWrittenSkill } from '@heynixie/definitions';
import type { Definitions, Log, WriteTransaction } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { skillsWriteAppliedCodec } from '../write/skills-write-applied-codec';
import { readCurrentSkillHashes } from './read-current-skill-hashes';

interface AppliedSkill {
  readonly writeID: string;
  readonly skill: SkillVersion;
  readonly baseHash: string | null;

  // the rule that allowed the write, absent for a write that the user approved
  readonly rule: { readonly id: string; readonly revision: number } | null;
  readonly thread: string;
  readonly definitions: Definitions;
  readonly provenance: {
    readonly runID: string;
    readonly callID: string;
    readonly profile: string;
  };
  readonly at: number;

  // throws when the step that made the call may store nothing more
  readonly requireUncut?: (tx: WriteTransaction) => Promise<void>;
}

// Stores the skill and its record in one transaction. Returns false and writes
// nothing when the version in force moved past the base the caller read, because applying would
// replace a version the model never saw.
export function writeAppliedSkill(log: Log, applied: AppliedSkill): Promise<boolean> {
  return withWriteTransaction(log.writer, (tx) => writeAppliedSkillInTransaction(tx, log, applied));
}

export async function writeAppliedSkillInTransaction(
  tx: WriteTransaction,
  log: Log,
  applied: AppliedSkill,
): Promise<boolean> {
  await applied.requireUncut?.(tx);

  const current = await readCurrentSkillHashes(tx);

  if ((current.get(applied.skill.name) ?? null) !== applied.baseHash) {
    return false;
  }

  const approvalID = crypto.randomUUID();

  await writeWrittenSkill(tx, {
    approvalID,
    proposalID: applied.writeID,
    skill: applied.skill,
    approvedAt: applied.at,
  });

  await writeRecordsInTransaction(tx, log, [
    {
      kind: skillsWriteAppliedCodec.kind,
      thread: applied.thread,
      definitions: applied.definitions,
      payload: skillsWriteAppliedCodec.encode({
        writeID: applied.writeID,
        approvalID,
        name: applied.skill.name,
        skillHash: applied.skill.skillHash,
        baseHash: applied.baseHash,
        rule:
          applied.rule === null ? null : { id: applied.rule.id, revision: applied.rule.revision },
        provenance: applied.provenance,
      }),
    },
  ]);

  return true;
}
