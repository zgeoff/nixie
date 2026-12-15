import type { ActivityEntry, Actor, Feature, Operation, Receipt, Step } from '../types.ts';

export interface Registered {
  feature: Feature;
  name: string;
  operation: Operation;
}

export interface Pending {
  step: Step;
  actor: Actor;
  registered: Registered;
}

export interface Journal {
  entries: ActivityEntry[];
  pending: Map<string, Pending>;

  // a settlement in progress; undefined means the host refused it and the step stays held
  settling: Map<string, Promise<Receipt | undefined>>;
  settled: Map<string, Receipt>;
  record: (entry: Omit<ActivityEntry, 'at'>) => void;
}
