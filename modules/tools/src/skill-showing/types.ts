import type { WriteTransaction } from '@heynixie/log/records';

// A skill version that a call shows the model before the call runs.
export interface SkillToShow {
  readonly name: string;
  readonly skillHash: string;

  // the SKILL.md text without its frontmatter
  readonly body: string;
}

export interface ShownMarks {
  readonly skillHashes: readonly string[];

  // the tool_result record that delivered the bodies
  readonly resultSequence: number;
}

export interface SkillShowing {
  // in name order, and never empty
  readonly skills: readonly SkillToShow[];

  // marks the skills it is given shown in the call's context, in the transaction of the result that
  // shows them
  readonly writeShown: (tx: WriteTransaction, marks: ShownMarks) => Promise<void>;
}
