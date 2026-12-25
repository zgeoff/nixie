import type { UseLimit } from '@heynixie/kernel';
import type { LimitSettings, TaskTool } from '../../types.ts';
import type { ReportMode } from '../state/stored-definition.ts';
import type { NamedModel, PickedSkills, TaskAccount } from '../types.ts';

// What a call asks a task to be given. A field left out keeps what the task has, and null goes back to
// what a task has that names nothing.
export interface AskedSettings {
  readonly actions?: readonly string[] | null | undefined;

  // Each in the one form that rules compare.
  readonly places?: readonly string[] | undefined;
  readonly context?:
    | { readonly persona?: boolean | undefined; readonly memory?: boolean | undefined }
    | undefined;
  readonly limits?:
    | {
        readonly turns?: number | null | undefined;
        readonly dollars?: number | null | undefined;
        readonly uses?: Readonly<Record<string, number>> | null | undefined;
      }
    | undefined;
  readonly report?: ReportMode | undefined;
  readonly model?: string | null | undefined;
  readonly skills?: readonly string[] | null | undefined;
  readonly accounts?: readonly string[] | undefined;
  readonly ownNotes?: boolean | undefined;

  // The trigger that starts it.
  readonly startsOn?: string | null | undefined;
}

// What nixie has now that a task can be given.
export interface SettingFacts {
  readonly tools: readonly TaskTool[];
  readonly triggers: readonly string[];
  readonly models: readonly NamedModel[];
  readonly accounts: readonly TaskAccount[];

  // What was found of the skills asked for.
  readonly skills: PickedSkills;

  // null while the user's stored limits can't be read.
  readonly limits: LimitSettings | null;

  // What whoever asks is held to.
  readonly onlyUses: readonly UseLimit[];
}

export type ChangedField =
  | 'brief'
  | 'when'
  | 'actions'
  | 'places'
  | 'persona'
  | 'memory'
  | 'turns'
  | 'dollars'
  | 'uses'
  | 'report'
  | 'model'
  | 'skills'
  | 'accounts'
  | 'ownNotes';
