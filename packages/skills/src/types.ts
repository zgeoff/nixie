import type { Feature, Operation, Ref } from '@heynixie/core';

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
  readonly skills: readonly Skill[];
}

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
  readonly name: string;
  readonly seen: readonly Ref[];
}

export type GateDecision =
  | { readonly kind: 'run' }
  | { readonly kind: 'stop'; readonly text: string; readonly sources: readonly Ref[] };
