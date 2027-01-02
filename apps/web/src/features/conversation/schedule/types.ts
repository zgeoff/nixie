import type { OutputOf } from '@heynixie/contract';
import type { ReactNode } from 'react';

export type ScheduleItem = OutputOf<'conversation.list-schedules'>['items'][number];

export type ScheduleTiming = ScheduleItem['when'];

export type RepeatSchedule = Extract<ScheduleTiming, { readonly schedule: unknown }>['schedule'];

export interface ScheduleEdit {
  readonly message?: string;
  readonly when?: ScheduleTiming;
}

export interface SchedulePageProps {
  readonly zone: string | null;
  readonly backLink?: ReactNode;
  readonly focusScheduleID?: string;
  readonly readPage: (cursor: string | undefined) => Promise<{
    readonly items: readonly ScheduleItem[];
    readonly next: string | null;
  }>;
  readonly useActions: (item: ScheduleItem) => {
    readonly edit: (input: ScheduleEdit) => Promise<void>;
    readonly cancel: () => Promise<void>;
    readonly wait?: ReactNode;
    readonly isDisabled?: boolean;

    // while a press waits for you to open the passkey sheet, so its dialog can be left
    readonly canLeave?: boolean;
  };
  readonly formatAgent: (agentID: string) => string;
  readonly renderOrigin: (threadID: string) => ReactNode;
}

// The repeat as the form holds it, each field as text.
export interface RepeatDraft {
  readonly frequency: string;
  readonly interval: string;

  // weekdays from Monday on, separated by commas, such as mon,fri
  readonly days: string;
  readonly times: string;
  readonly starts: string;
}

export interface RepeatIssue {
  readonly field: keyof RepeatDraft;
  readonly message: string;
}
