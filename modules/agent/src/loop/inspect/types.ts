import type { ActionOrigin, SubjectRef, WiredRead } from '@heynixie/kernel';
import type { LoopRecord } from '../state/types.ts';

export type RequestStartedRecord = Extract<LoopRecord, { kind: 'request-started' }>;

export interface RecordedRequest {
  readonly threadID: string;
  readonly records: readonly LoopRecord[];
  readonly started: RequestStartedRecord;
}

export type RequestOutcome = 'answered' | 'failed' | 'interrupted' | 'unfinished';

export interface Reconstruction {
  readonly body: string;
  readonly gaps: readonly string[];
}

export type ReplyReference =
  | { readonly kind: 'message'; readonly messageID: string }
  | { readonly kind: 'action'; readonly actionID: string }
  | { readonly kind: 'request'; readonly requestID: string; readonly turnID: string };

export interface RequestReference {
  readonly requestID: string;
  readonly turnID: string;
}

export interface RequestOrigin extends RequestReference {
  readonly inboxID: string;
}

export interface InspectedRequest extends RequestReference {
  readonly startedAtMs: number;
  readonly purpose: RequestStartedRecord['purpose'];
  readonly outcome: RequestOutcome;
  readonly provider: string;
  readonly model: string;
  readonly replyID: string | null;
}

export interface ReconstructionSource {
  readonly eventID: string;
  readonly kind: LoopRecord['kind'];
  readonly subject: SubjectRef | null;
  readonly fileIDs: readonly string[];
  readonly sourceRefs?: readonly SubjectRef[];
  readonly shownItems?: readonly string[];
}

export type MayInspectSources = (
  wired: WiredRead,
  asker: ActionOrigin,
  origin: RequestOrigin,
  sources: readonly ReconstructionSource[],
) => Promise<boolean>;

export type ReconstructionRead =
  | ({ readonly kind: 'reconstructed' } & Reconstruction)
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'denied' };

interface RequestReport {
  readonly origin: RequestOrigin;
  readonly startedSeq: number;
  readonly requests: readonly InspectedRequest[];
}

interface ReconstructionReadOptions {
  readonly asker: ActionOrigin;
  readonly origin: RequestOrigin;
  readonly mayInspectSources: MayInspectSources;
  readonly version: string;
}

export interface RequestInspector {
  readonly readReport: (
    wired: WiredRead,
    requestID: string,
    turnID?: string,
  ) => Promise<RequestReport | null>;
  readonly readAgentName: (wired: WiredRead, origin: RequestOrigin) => Promise<string | null>;
  readonly readReply: (
    wired: WiredRead,
    inboxID: string,
    reference: ReplyReference,
  ) => Promise<RequestReference | null>;
  readonly readTurn: (
    wired: WiredRead,
    inboxID: string,
    turnID: string,
  ) => Promise<readonly InspectedRequest[]>;
  readonly reconstruct: (
    wired: WiredRead,
    options: ReconstructionReadOptions,
  ) => Promise<ReconstructionRead>;
}
