import type {
  ActionOrigin,
  Operation,
  ReadTx,
  WiredRead,
  WiredTx,
  WriteTx,
} from '@heynixie/kernel';
import type { FeatureTimers, ReadZone } from '@heynixie/timers';
import type { z } from 'zod';
import type {
  SCHEDULE_SUBJECT,
  listedSchedule,
  scheduleAuthor,
  scheduleContent,
  scheduleState,
  whenField,
} from './schedule-content.ts';

export type ScheduledThread = z.infer<typeof scheduleContent>;

export type ListedSchedule = z.infer<typeof listedSchedule>;

export type ScheduleWhen = z.infer<typeof whenField>;

type ScheduleAuthor = z.infer<typeof scheduleAuthor>;

export interface ScheduleTables {
  conversation_schedules: {
    schedule_id: string;
    agent_id: string;
    content_event_id: string;
    set_seq: number;
    state: z.infer<typeof scheduleState>;
    reason: string | null;
  };
}

export interface ScheduleScope {
  readonly name: 'conversation';
  readonly tables: ScheduleTables;
  readonly subjects: typeof SCHEDULE_SUBJECT;
}

export type ScheduleRow = Readonly<ScheduleTables['conversation_schedules']>;

export type ScheduleReadTx = Pick<ReadTx<ScheduleScope>, 'db' | 'nowMs' | 'readPayload' | 'wired'>;

interface ScheduleSubject {
  readonly type: typeof SCHEDULE_SUBJECT;
  readonly id: string;
}

export type ScheduleWriteTx = ReadTx<ScheduleScope> &
  Pick<WriteTx<ScheduleScope>, 'append' | 'newSubject' | 'wired'> & {
    readonly withdrawQuestions: (subject: ScheduleSubject) => Promise<number>;
  };

export type ScheduleOperation<Input, Output, Refusal = never> = Omit<
  Operation<ScheduleScope, Input, Output, Refusal>,
  'apply' | 'send'
> & {
  readonly apply: (
    tx: ScheduleWriteTx & { readonly action: ActionOrigin },
    input: Input,
  ) => ReturnType<Operation<ScheduleScope, Input, Output, Refusal>['apply']>;
};

interface ScheduledOpening extends Omit<ScheduledThread, 'when'> {
  readonly scheduleID: string;
  readonly dueAtMs: number;
  readonly key: string;
}

interface HeldScheduleNotice {
  readonly scheduleID: string;
  readonly agentID: string;
  readonly reason: string;
  readonly key: string;
}

export interface SchedulePorts {
  readonly agentSubjectType?: `${string}.${string}`;
  readonly timers: Pick<FeatureTimers, 'at' | 'repeat' | 'readNext' | 'cancel'>;
  readonly readZone: ReadZone;

  // Use ordinary conversation's authenticated author and origin lookup.
  readonly readAuthor: (
    wired: WiredRead,
    action: ActionOrigin,
  ) => Promise<{ readonly author: ScheduleAuthor; readonly originThreadID: string | null } | null>;

  // Resolve the named agent or ordinary creation's default, for this authenticated author.
  readonly resolveAgent: (
    wired: WiredRead,
    author: ScheduleAuthor,
    agentID: string | undefined,
    action?: ActionOrigin,
  ) => Promise<string | null>;

  // Resolve the stored agent inside ordinary creation. Report unavailable before writing any
  // thread, and throw on a failed write. The writer keys its receipt by opening.key.
  readonly open: (
    wired: WiredTx,
    opening: ScheduledOpening,
  ) => Promise<
    { readonly kind: 'opened' } | { readonly kind: 'unavailable'; readonly reason: string }
  >;

  // Record a user-visible notice, with no model delivery, in the caller's transaction.
  readonly writeHeldNotice: (wired: WiredTx, notice: HeldScheduleNotice) => Promise<void>;
}
