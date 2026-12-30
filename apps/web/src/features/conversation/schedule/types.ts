import type { ReactNode } from 'react';

export interface EditableRepeat {
  readonly repeat: {
    readonly frequency: string;
    readonly at?: readonly string[];
    readonly interval?: number;
    readonly starts?: string;
  };
  readonly zone: string;
}

export type ScheduleTiming<Repeat extends EditableRepeat> =
  | { readonly at: number }
  | { readonly schedule: Repeat };

export type ScheduleAuthor =
  | { readonly kind: 'user' }
  | { readonly kind: 'agent'; readonly agentID: string };

export interface ScheduleItem<Repeat extends EditableRepeat> {
  readonly scheduleID: string;
  readonly message: string;
  readonly agentID: string;
  readonly author: ScheduleAuthor;
  readonly setBy: ScheduleAuthor;
  readonly originThreadID: string | null;
  readonly when: ScheduleTiming<Repeat>;
  readonly timing: string;
  readonly nextAtMs: number | null;
  readonly state: 'scheduled' | 'held' | 'opened' | 'cancelled';
  readonly reason: string | null;
}

export interface ScheduleEdit<Repeat extends EditableRepeat> {
  readonly message?: string;
  readonly when?: ScheduleTiming<Repeat>;
}

export interface SchedulePageProps<Repeat extends EditableRepeat> {
  readonly zone: string | null;
  readonly backLink?: ReactNode;
  readonly focusScheduleID?: string;
  readonly readPage: (cursor: string | undefined) => Promise<{
    readonly items: readonly ScheduleItem<Repeat>[];
    readonly next: string | null;
  }>;
  readonly useActions: (item: ScheduleItem<Repeat>) => {
    readonly edit: (input: ScheduleEdit<Repeat>) => Promise<void>;
    readonly cancel: () => Promise<void>;
    readonly wait?: ReactNode;
    readonly isDisabled?: boolean;
  };
  readonly formatAgent: (agentID: string) => string;
  readonly renderOrigin: (threadID: string) => ReactNode;
}
