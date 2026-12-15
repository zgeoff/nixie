import type {
  ActivityEntry,
  Actor,
  Evaluate,
  Feature,
  Life,
  Limits,
  Operation,
  Policy,
  Receipt,
  Step,
} from '../types.ts';

export interface Registered {
  feature: Feature;
  name: string;
  operation: Operation;
}

export interface Pending {
  // the journal's own copy, which no caller holds
  step: Step;
  actor: Actor;
  registered: Registered;

  // the policy's reason for asking, which approval must still match
  reason: string;
}

export interface CallerOptions {
  actor: Actor;
  visible: Map<string, Registered>;
  policy: Policy;
  evaluate: Evaluate | undefined;
  limits: Limits;
  journal: Journal;
  admit: Life['run'] | undefined;
}

export interface Bridge {
  call: (path: string, input: unknown) => Promise<unknown>;
}

export interface Journal {
  entries: ActivityEntry[];
  pending: Map<string, Pending>;

  // a settlement in progress; undefined means the host refused it and the step stays held
  settling: Map<string, Promise<Receipt | undefined>>;
  settled: Map<string, Receipt>;
  record: (entry: Omit<ActivityEntry, 'at'>) => void;
}
