import type { Generated } from 'kysely';
import type { Sender, ThreadState, WaitBreak } from '../types.ts';

export type WaitOwner = 'waiter' | 'asker' | 'thread';

export interface ThreadsTables {
  threads_threads: {
    thread_id: string;
    feature: string;
    kind: string;

    // JSON: the thread's own cause.
    cause: string;
    started_by: string | null;

    // JSON: the operations of the starter's column that the starter was not given, which this
    // thread never gets.
    withheld: string;

    // JSON: the starter's onlyUses, which hold this thread too.
    inherited_uses: string;
    state: ThreadState;

    // The run, while one lasts.
    run_type: string | null;
    run_id: string | null;

    // JSON: the operations the run was narrowed to, or null for the whole column.
    operations: string | null;

    // JSON: the run's own onlyUses.
    only_uses: string;

    // JSON: how often the run could act, by operation, which nothing reads now.
    max_actions: string;

    // JSON: whose permissions the thread has in place of its own column's, or null for its own.
    followed: string | null;

    // Changes whenever the thread finishes or a run begins, so a step can tell that its thread still
    // stands as it began.
    epoch: number;

    // 1 from the first message a step takes, or a late result a step holds, until the step ends,
    // so a crash in between runs it again.
    is_stepping: 0 | 1;

    // 1 from an interrupt until a step hears it, so a restart still ends the turn.
    is_interrupted: 0 | 1;
    next_at_ms: number | null;

    // 1 from a step that ends with its turn unfinished, such as for a retry, until one ends with it
    // finished.
    is_turn_open: 0 | 1;
    has_user_input: 0 | 1;

    // 1 while the open turn takes no more messages, so none starts a step before next_at_ms but one of
    // the user's.
    is_turn_full: 0 | 1;

    // How many wakes in a row between threads led to the thread's step now running, or else to its
    // last step. A step fixes it as it begins, and nothing it takes later changes it.
    wakes_in_row: number;

    // The message the count came from, kept after the step ends, so a step that a crash
    // cut finds it again. Null until a message wakes the thread.
    wakes_in_row_from: string | null;

    // The type of the message that woke the step now running, or null when nothing did.
    woken_by: string | null;
    opened_at_ms: number;
  };
  threads_messages: {
    message_id: string;
    event_id: string;
    seq: number;
    thread_id: string;
    type: string;
    sender: string;

    // A digest of the sender's key, which may hold words.
    sender_key: string;

    // self: what the thread itself said.
    from_kind: Sender['kind'] | 'self';
    from_id: string;

    // The action that sent it, for a message from an actor.
    from_action_id: string | null;

    // The ID of the thread it tells of, or null when its sender named none.
    about_thread_id: string | null;
    wakes: 0 | 1;
    delivered_wake: 0 | 1;
    wake_limit_reached: 0 | 1;
    wake_chain: 'peer' | 'reset' | null;

    // The earliest time it may start a step; 0 for at once.
    wakes_at_ms: number;

    // How many wakes in a row between threads led to it: one more than its sending thread's, and 0
    // from anyone else.
    wakes_in_row: number;

    // held: a late result whose step never kept that it waits. The step runs again and learns the
    // result by repeating the call, so the thread isn't told a second time.
    // shown: only for the user's view, including a placeholder a step skipped after erasure.
    state: 'held' | 'unread' | 'taken' | 'dropped' | 'shown';

    // The action a late result tells of, so a step that hears it another way drops the message.
    action_id: string | null;
    at_ms: number;

    is_forgotten: 0 | 1;
  };

  // The zone of each message of the user's that carries one, until it is forgotten.
  threads_zones: { seq: number; event_id: string; zone: string };

  // The actions whose step kept that the answer is still to come.
  threads_awaited: { action_id: string };

  // Each action that an older store counted toward a run's limit, under a digest of its key.
  threads_counted: {
    run_type: string;
    run_id: string;
    operation: string;
    key_digest: string;
    state: 'taken' | 'kept';
  };

  // Each copy the store was restored from, with what was under way in it.
  threads_restored: {
    copy_id: string;
    seq: number;
    copied_at_ms: number;

    // JSON: the threads that were in the middle of something.
    threads: string;
  };

  // The waits that stand, and those past their end that may still hear late news. What one asks for
  // stays in its event's payload, since it may hold words.
  threads_waits: {
    wait_id: string;
    event_id: string;

    // Whose key it is: asker for one that the feature offering the trigger set for the thread that
    // asked it, thread for one a thread set, and waiter for a feature's own, from an older store.
    owner: WaitOwner;
    feature: string;
    key: string;

    // The one thread that hears it. Null for the trigger of a whole shared thread, which names that
    // thread in target_id, and for a feature's own wait, which has neither.
    thread_id: string | null;

    // The shared thread it belongs to, or null where there is none.
    target_id: Generated<string | null>;

    // The one agent it names there, or null for every agent.
    agent_id: Generated<string | null>;

    // The actor that set it.
    set_by: Generated<string | null>;
    trigger_name: string;

    // The grant it hears by: the hearing thread's kind, the narrowing, and the ceiling of the
    // thread that set it, as names, so each firing checks them against the table as it is then.
    kind: string;

    // JSON: the narrowing, or null for none.
    operations: string | null;
    ceiling_kind: string | null;

    // JSON: what the ceiling thread's column holds and it was not given.
    ceiling_withheld: string;

    // JSON: the only things of a type that a firing it hears may use.
    only_uses: string;

    // JSON: the cause it was set in.
    cause: string;
    since_ms: number;
    until_ms: number | null;
    window_ms: number;
    last_wake_at_ms: number | null;
    last_wake_set_at_ms: number | null;

    // Since when nothing offers its trigger, or null while something does.
    gone_since_ms: number | null;
    broken: WaitBreak | null;
    is_forgotten: 0 | 1;
    imported_brief_id?: string | null;
  };

  // A digest of each message key a wait heard, since a key may hold words.
  threads_heard: { wait_id: string; key_digest: string };
}

export interface ThreadsScope {
  readonly name: 'threads';
  readonly tables: ThreadsTables;
  readonly subjects: 'threads.thread' | 'threads.message' | 'threads.wait' | 'threads.restore';
}
