import type { SubjectRef } from '../core-tier/types.ts';

export interface ForgetRequest {
  readonly subject: SubjectRef;
}

export interface ListProposals {
  readonly by?: 'me' | 'others';
  readonly tool?: string;
}

export interface ListProposalsResult {
  readonly proposals: readonly {
    readonly shortID: string;
    readonly tool: string;
    readonly actorID: string;
    readonly state: 'pending' | 'deferred';
    readonly lapsesAt: string | null;
    readonly seen: string;
    readonly sentence: string;
  }[];
}
