import type { SubjectRef } from '@heynixie/kernel';

// One skill, checked: its instructions, its files and the content hash that names its version.
export interface Skill {
  readonly name: string;
  readonly description: string;

  // the content hash of the skill's files, which names this version
  readonly version: string;

  // the SKILL.md text without its frontmatter
  readonly body: string;

  // every file of the skill, SKILL.md too, by its path inside the skill's folder
  readonly files: ReadonlyMap<string, string>;
  readonly coveredTools: readonly string[];
}

// The owner's skills, and the skills the assistant writes. An active skill of the assistant's
// layer stands in for the owner's skill of the same name, so retiring it brings the owner's back.
export type SkillLayer = 'owner' | 'assistant';

// A skill as the gate, the catalog and the list see it: its instructions and the paths of its
// other files, never their text.
export interface ListedSkill {
  readonly item: SubjectRef;
  readonly layer: SkillLayer;
  readonly state: 'active' | 'retired';

  // the item's version number, which a change through the versions helpers names
  readonly number: number;
  readonly name: string;
  readonly description: string;
  readonly version: string;
  readonly coveredTools: readonly string[];
  readonly body: string;

  // every file but SKILL.md, sorted
  readonly files: readonly string[];
}

// retired false asks to restore the skill
export interface RetirementRequest {
  readonly name: string;
  readonly retired: boolean;
}

export interface SkillsOptions {
  // Reads the assistant's actor ID, which the installation binds after the feature is built. A
  // change the assistant asks for lands in the assistant's layer, and every other actor's in the
  // owner's.
  readonly readAssistantActorID: () => string;

  // Fences a skill the gate shows, as the tool surface fences text from outside nixie, with the
  // surface's tag and a fresh fence each call.
  readonly renderOutsideText: (text: string) => string;

  // v1 gave the skills to the conversation's model only; every other thread has none.
  readonly conversationThreadID: string;

  // The context window in tokens of the model the conversation's next request goes to, read on each
  // catalog call. The catalog gets 2% of it, as in v1.
  readonly readContextWindow: () => number;
}

// What the model loop asks the catalog, and the blocks it gives back.
export interface CatalogQuery {
  readonly threadID: string;

  // the marks of every block the model's next request still carries
  readonly givenMarks: readonly string[];
}

export interface CatalogBlock {
  readonly title: string;
  readonly text: string;
  readonly sources: readonly SubjectRef[];
  readonly marks: readonly string[];
}

// What the model loop asks the gate before a call runs, and the decision it gets back.
export interface GateQuery {
  readonly threadID: string;

  // the name the model calls the tool by
  readonly name: string;

  // the marks of every result the model's next request still carries
  readonly seenMarks: readonly string[];
}

export type GateDecision =
  | { readonly kind: 'run' }
  | {
      readonly kind: 'stop';
      readonly text: string;
      readonly sources: readonly SubjectRef[];
      readonly marks: readonly string[];
    };
