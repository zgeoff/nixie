import type { ActionOrigin, Actor, SubjectRef, WiredRead, WiredReadPort } from '@heynixie/kernel';
import type { SkillBodyClear } from './schema/skill-body-clear-schema.ts';
import type { HeldSkills } from './state/create-held-skills.ts';
import type { SkillVersions } from './state/create-skill-versions.ts';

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

export interface SkillFile {
  // inside the skill's folder
  readonly path: string;
  readonly text: string;
}

// The user's skills, and the skills the assistant writes. An active skill of the assistant's layer
// stands in for the user's of the same name, so retiring it brings the user's back.
export type SkillLayer = 'yours' | 'assistant';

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

  // false once the user switched the name off for every thread with no list of its own
  readonly isOn: boolean;

  // Whether the user wrote a version of it, or changed the words of one on its card, since it was last
  // retired. The assistant can't retire such a skill.
  readonly isUserWorded: boolean;

  // whether the user made its last retirement, which the assistant can't reverse
  readonly isRetiredByYou: boolean;
}

// A skill that a feature brings, such as screens:widgets. It comes from code at each start, so it has no
// item, and nobody can change it or forget it.
export interface IncludedSkill extends Pick<
  ListedSkill,
  'name' | 'description' | 'version' | 'coveredTools' | 'body' | 'files' | 'isOn'
> {
  readonly item: null;
  readonly layer: 'included';
  readonly state: 'active';

  // the text of every file, SKILL.md too, by its path
  readonly texts: ReadonlyMap<string, string>;
}

// A skill of any layer.
export type AnySkill = ListedSkill | IncludedSkill;

// What a feature brings: the text of each file by its path, SKILL.md too. The name has the feature's in
// front, such as screens:widgets, and the header of SKILL.md holds the part behind the colon.
export interface SkillToInclude {
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
}

// One change of a skill, as the notices and an undo read it.
export interface SkillChange {
  readonly changeID: string;
  readonly seq: number;
  readonly atMs: number;
  readonly actorID: string;
  readonly kind: 'write' | 'edit' | 'retire' | 'restore';

  // the version's number, and its content hash, or null for a change that wrote no version
  readonly number: number;
  readonly version: string | null;

  // what the change says of itself, or null for a change that wrote no version
  readonly written: SkillBodyClear | null;

  // the change it reversed, or null
  readonly undoes: string | null;
}

export interface SkillWithChanges {
  readonly skill: ListedSkill;

  // oldest first
  readonly changes: readonly SkillChange[];
}

// Which skills a thread has: every skill that is in force and on, the names of a list of its own, or
// none.
export type ThreadSkills = 'all' | readonly string[] | null;

// Who asks for a skill operation, with the skills of the thread that it works for. The user has every
// skill.
export interface SkillAsker {
  readonly isYou: boolean;
  readonly listed: ThreadSkills;
}

export interface SkillsParts {
  readonly versions: SkillVersions;
  readonly held: HeldSkills;
  readonly isOwner: SkillsOptions['isOwner'];
  readonly readAsker: (tx: AskingTx) => Promise<SkillAsker>;
}

export interface AskingTx {
  readonly wired: WiredRead;
  readonly action: Pick<ActionOrigin, 'actor' | 'cause'>;
}

// What a caller that names skills gets back, such as a new task: the names nobody can give, beside
// those that the caller could have given.
export type NamedSkills =
  | { readonly kind: 'found' }
  | {
      readonly kind: 'unknown';
      readonly unknown: readonly string[];
      readonly skills: readonly string[];
    };

// Every file of one skill, SKILL.md too, for a program that reads them.
export interface SkillFolderRead {
  // null for a skill that a feature brings
  readonly subject: SubjectRef | null;
  readonly files: ReadonlyMap<string, string>;
}

// retired false asks to restore the skill
export interface RetirementRequest {
  readonly name: string;
  readonly retired: boolean;
}

export interface SkillsOptions {
  // Whether the actor is the user. What anyone else writes is the assistant's.
  readonly isOwner: (actor: Pick<Actor, 'id'>) => boolean;

  // Fences a skill the gate shows, as the tool surface fences text from outside nixie, with the
  // surface's tag and a fresh fence each call.
  readonly renderOutsideText: (text: string) => string;

  // Which skills a thread has.
  readonly readListed: WiredReadPort<[threadID: string], ThreadSkills>;

  // The skills that features bring. Left out, none does.
  readonly included?: readonly SkillToInclude[];
}

// What the model loop asks the catalog, and the blocks it gives back.
export interface CatalogQuery {
  readonly threadID: string;

  // The context window in tokens of the model the next request goes to. The catalog gets 2% of it.
  readonly contextWindow: number;

  // the shown items of every block the model's next request still carries
  readonly givenItems: readonly string[];
}

// The query once the skills of its thread are read.
export interface ListedCatalogQuery extends Omit<CatalogQuery, 'threadID'> {
  readonly listed: ThreadSkills;
}

export interface CatalogBlock {
  readonly title: string;
  readonly text: string;
  readonly sources: readonly SubjectRef[];
  readonly shownItems: readonly string[];
}

// What the model loop asks the gate before a call runs, and the decision it gets back.
export interface GateQuery {
  readonly threadID: string;

  // the use as the model wrote it: a tool's name, or a function in a script
  readonly name: string;

  // the name of the tool that it reaches, which a skill covers
  readonly toolName: string;

  // the shown items of every result the model's next request still carries
  readonly seenItems: readonly string[];
}

// The query once the skills of its thread are read.
export interface ListedGateQuery extends Omit<GateQuery, 'threadID'> {
  readonly listed: ThreadSkills;
}

// Reads a thread's skills through the host, for a caller that holds no read of its own.
export type HostRead = (work: (wired: WiredRead) => Promise<ThreadSkills>) => Promise<ThreadSkills>;

export type GateDecision =
  | { readonly kind: 'run' }
  | {
      readonly kind: 'stop';
      readonly text: string;
      readonly sources: readonly SubjectRef[];
      readonly shownItems: readonly string[];
    };
