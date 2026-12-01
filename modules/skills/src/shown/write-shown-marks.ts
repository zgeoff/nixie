import type { WriteTransaction } from '@heynixie/log/records';
import type { ShownMarks } from '@heynixie/tools/definition';
import type { ShownContext } from './find-shown-context';
import type { SkillShownTables } from './skill-shown-tables';

// Runs in the transaction of the result that delivered the bodies, so a mark commits only with it.
export async function writeShownMarks(
  tx: WriteTransaction,
  context: ShownContext,
  marks: ShownMarks,
): Promise<void> {
  if (marks.skillHashes.length === 0) {
    return;
  }

  await tx
    .$extendTables<SkillShownTables>()
    .insertInto('skill_shown')
    .values(
      marks.skillHashes.map((skillHash) => ({
        context_key: context.contextKey,
        skill_hash: skillHash,
        thread: context.thread,
        step_key: context.step?.stepKey ?? null,
        generation: context.step?.generation ?? null,
        result_sequence: marks.resultSequence,
      })),
    )
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}
