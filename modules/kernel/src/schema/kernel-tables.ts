// The kernel's own tables. Each is a projection of kernel events, except the installation and its
// actors, which start, staging and activation write directly, because staging appends no event.
import type { ActionState } from '../act/types.ts';
import type { HoldsTables } from '../holds/types.ts';
import type { NoticesTables } from '../notices/types.ts';
import type { QuestionsTables } from '../questions/types.ts';
import type { ReachTables } from '../reach/types.ts';
import type { SendsTables } from '../sends/types.ts';

export type KernelSubjectType =
  | 'kernel.action'
  | 'kernel.question'
  | 'kernel.send'
  | 'kernel.notice'
  | 'kernel.stop'
  | 'kernel.hold'
  | 'kernel.tool-use'
  | 'kernel.worker';

export interface KernelTables
  extends QuestionsTables, NoticesTables, SendsTables, HoldsTables, ReachTables {
  readonly kernel_actions: {
    action_id: string;
    short_id: string;
    operation: string;
    actor_id: string;
    cause: string;
    input_digest: string;
    asked_at_ms: number;
    state: ActionState;

    // The caller's key, unique for each operation, under which the action acts at most once.
    once_key: string | null;
    started_event_id: string;

    // The seq of the start, which orders an action that nothing settled yet.
    started_seq: number;

    // The settle that keeps what the caller could ask for, while a card or a send leaves the action
    // unfinished, or null.
    reach_event_id: string | null;
    settled_event_id: string | null;
    settled_at_ms: number | null;

    // 1 for what activity leaves out: the user's own routine read, and an action refused in a way
    // that better evidence may lift.
    routine: 0 | 1;

    // The seq of the latest settle, so activity lists an action again when its result changes.
    settled_seq: number | null;

    // The event that holds the input an approval edited the action to, which is the input it ran with.
    input_event_id: string | null;

    // The event that keeps the words the action was described with, so they outlive its operation.
    described_event_id: string | null;

    // 1 when only the actor who asked may read the summary those words give.
    is_summary_private: 0 | 1;

    // 1 while the log still holds what the action returned, so expiry finds old results by age.
    holds_result: 0 | 1;

    // 1 once a line of the action's card was private, as asked or as approved.
    has_private_line: 0 | 1;

    // When the user last opened the action's private words, or null.
    private_opened_at_ms: number | null;
  };

  // What an action with private words used or wrote.
  readonly kernel_private_subjects: {
    action_id: string;
    subject_type: string;
    subject_id: string;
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

  // The newest time each item decided a ruling, such as a rule.
  readonly kernel_credits: { subject_type: string; subject_id: string; last_at_ms: number };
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

  // The subject types that only their own feature can end, also while a start leaves it out.
  readonly kernel_never_forgotten: { subject_type: string };
  readonly kernel_actors: {
    role: string;
    actor_id: string;
    label: string;
    created_at_ms: number;
  };
}
