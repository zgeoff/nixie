import type { CallResult, Feature, Operation, Ref } from '@heynixie/core';

// One skill of the owner's definitions folder, checked, with each covered tool by the name this
// release gives it.
export interface Skill {
  readonly name: string;
  readonly description: string;

  // the content hash of the skill's folder, which names this version
  readonly version: string;

  // the SKILL.md text without its frontmatter
  readonly body: string;

  // every file of the folder, SKILL.md too, by its path inside the folder
  readonly files: ReadonlyMap<string, string>;
  readonly coveredTools: readonly string[];
}

// A file of the definitions folder that nixie can't apply, or applies only in part, and why.
export interface SkillsProblem {
  readonly path: string;
  readonly reason: string;
}

// The definitions folder as the skills reader sees it.
export interface SkillsFolder {
  // every file path under skills/, from the folder's root, such as skills/garden/SKILL.md
  readonly listSkillFiles: () => Promise<readonly string[]>;

  // a file's bytes, or undefined when it doesn't exist
  readonly read: (path: string) => Promise<Uint8Array | undefined>;
}

export interface ReadSkillsOptions {
  // the tools this deployment offers the model, by name
  readonly tools: readonly string[];
}

export type ParsedSkills =
  | {
      readonly kind: 'parsed';

      // the skills of the conversation, in name order
      readonly skills: readonly Skill[];
      readonly warnings: readonly SkillsProblem[];
    }
  | { readonly kind: 'refused'; readonly problems: readonly SkillsProblem[] };

export interface SkillsOptions {
  // the conversation's skills from the owner's definitions folder
  readonly skills: readonly Skill[];

  // the tools this deployment offers the model, by name, which a written skill's covered-tools match
  readonly tools: readonly string[];
}

// A skill as skills.list gives it to the catalog and the gate.
export interface ListedSkill {
  readonly name: string;
  readonly description: string;
  readonly version: string;
  readonly coveredTools: readonly string[];
  readonly body: string;

  // every file but SKILL.md, sorted
  readonly files: readonly string[];
}

export interface SkillsListOutput {
  readonly skills: readonly ListedSkill[];
}

export interface SkillsWriteInput {
  readonly name: string;

  // the version read with skills_read, which the write replaces; absent for a new skill
  readonly version?: string;
  readonly files: readonly SkillFileInput[];
}

export interface SkillFileInput {
  readonly path: string;
  readonly text: string;
}

export type SkillsWriteOutput =
  | { readonly kind: 'applied'; readonly name: string; readonly version: string }
  | { readonly kind: 'unchanged'; readonly name: string; readonly version: string }
  | { readonly kind: 'stale'; readonly name: string; readonly version: string | null }
  | { readonly kind: 'refused'; readonly problems: readonly string[] };

export interface SkillsEditInput {
  readonly name: string;
  readonly version: string;
  readonly path?: string;
  readonly body?: string;
  readonly append?: string;
}

export type SkillsEditOutput =
  | SkillsWriteOutput
  | { readonly kind: 'not-listed'; readonly skill: string };

export interface SkillsRetireInput {
  readonly name: string;
  readonly retired: boolean;
}

export type SkillsRetireOutput =
  | { readonly kind: 'retired'; readonly name: string }
  | { readonly kind: 'restored'; readonly name: string }
  | { readonly kind: 'refused'; readonly reason: string };

export interface SkillsReadInput {
  readonly name: string;
  readonly path?: string;
}

export type SkillsReadOutput =
  | {
      readonly kind: 'skill';
      readonly skill: string;
      readonly version: string;
      readonly text: string;
      readonly files: readonly string[];
    }
  | {
      readonly kind: 'file';
      readonly skill: string;
      readonly version: string;
      readonly path: string;
      readonly text: string;
    }
  | { readonly kind: 'not-listed'; readonly skill: string }
  | { readonly kind: 'no-file'; readonly skill: string; readonly path: string };

export interface SkillsOperations {
  readonly 'skills.read': Operation<SkillsReadInput, SkillsReadOutput>;
  readonly 'skills.list': Operation<Readonly<Record<string, never>>, SkillsListOutput>;
  readonly 'skills.write': Operation<SkillsWriteInput, SkillsWriteOutput>;
  readonly 'skills.edit': Operation<SkillsEditInput, SkillsEditOutput>;
  readonly 'skills.retire': Operation<SkillsRetireInput, SkillsRetireOutput>;
}

export type Skills = Feature<SkillsOperations>;

// What the model loop asks a context reader, and the blocks it gives back.
export interface CatalogQuery {
  readonly threadID: string;
  readonly given: readonly Ref[];
}

export interface CatalogBlock {
  readonly title: string;
  readonly text: string;
  readonly sources: readonly Ref[];
}

// What the model loop asks a gate before a call runs, and the decision it gets back.
export interface GateQuery {
  readonly threadID: string;
  readonly name: string;
  readonly seen: readonly Ref[];
}

export type GateDecision =
  | { readonly kind: 'run' }
  | { readonly kind: 'stop'; readonly text: string; readonly sources: readonly Ref[] };

// skills.list, called through the assistant's granted client so grants and policy apply.
export interface SkillsListPorts {
  readonly callList: () => Promise<CallResult<SkillsListOutput>>;

  // v1 gave the conversation's skills to the conversation's model only; a task with no list of its
  // own, and every other thread, had none.
  readonly conversationThreadID: string;
}
