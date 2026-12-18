// The kernel's own tables. Each is a projection of kernel events, except the installation and its
// actors, which start, staging and activation write directly, because staging appends no event.
import type { HoldsTables } from '../holds/types.ts';
import type { NoticesTables } from '../notices/types.ts';
import type { QuestionsTables } from '../questions/types.ts';
import type { SendsTables } from '../sends/types.ts';
import type { ActionResult } from '../types.ts';

export type KernelSubjectType =
  | 'kernel.action'
  | 'kernel.question'
  | 'kernel.send'
  | 'kernel.notice'
  | 'kernel.stop'
  | 'kernel.hold'
  | 'kernel.tool-use'
  | 'kernel.worker';

export type ActionState =
  | 'asked'
  | 'preparing'
  | Exclude<ActionResult['kind'], 'asked' | 'invalid' | 'unreachable' | 'stopped' | 'diverged'>;

export interface KernelTables extends QuestionsTables, NoticesTables, SendsTables, HoldsTables {
  readonly kernel_actions: {
    action_id: string;
    short_id: string;
    operation: string;
    actor_id: string;
    cause: string;
    input_digest: string;
    asked_at_ms: number;
    state: ActionState;
    tool_use_id: string | null;
    journal_operation: string | null;
    journal_count: number | null;
    started_event_id: string;
    settled_event_id: string | null;
    settled_at_ms: number | null;

    // 1 for the user's own routine read, which activity leaves out.
    routine: 0 | 1;

    // The seq of the latest settle, so activity lists an action again when its result changes.
    settled_seq: number | null;

    // The event that holds the input an approval edited the action to, which is the input it ran with.
    input_event_id: string | null;

    // The event that holds what the action does in its feature's words, or null when none was drawn.
    described_event_id: string | null;

    // 1 when only the actor who asked may read that account.
    is_account_private: 0 | 1;
  };
  readonly kernel_action_causes: { action_id: string; subject_type: string; subject_id: string };
  readonly kernel_rulings: {
    action_id: string;
    position: number;
    check: 'new' | 'answer' | 'attempt';
    phase: 'before-prepare' | 'commit';
    ruling: 'allow' | 'ask' | 'deny';
    at_ms: number;
    event_id: string;
  };
  readonly kernel_action_reads: { action_id: string; subject_type: string; subject_id: string };
  readonly kernel_action_sources: { action_id: string; subject_type: string; subject_id: string };
  readonly kernel_stopped_causes: {
    cause_type: string;
    cause_id: string;
    stopped_at_ms: number;
    event_id: string;
  };
  readonly kernel_installation: {
    singleton: 1;
    installation_id: string;
    state: 'staged' | 'active';

    // JSON: each actor this installation has ever stored, as { role, id }, so a lost row can only
    // come back with its recorded ID.
    actors: string;
    created_at_ms: number;
    activated_at_ms: number | null;

    // JSON: the import summary activation recorded, as the import gave it.
    summary: string | null;
  };
  readonly kernel_actors: {
    role: string;
    actor_id: string;
    label: string;
    created_at_ms: number;
  };
  readonly kernel_journal_values: {
    tool_use_id: string;
    kind: 'script' | 'clock' | 'random';
    count: number;
    digest: string | null;
    value: string | null;
    event_id: string;
  };
}
