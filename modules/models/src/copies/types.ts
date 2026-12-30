import type {
  InspectedRequest,
  MayInspectSources,
  ReplyReference,
  RequestInspector,
  RequestOrigin,
  SentCopy,
} from '@heynixie/agent';
import type { ActionOrigin, ReadTx, WiredRead } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';
import type { CopyPorts } from './create-copy-ports.ts';

export type InspectionTx = ReadTx<ModelsScope> & { readonly action: ActionOrigin };

interface TurnAgentSelection {
  readonly kind: 'inspection' | 'download';
  readonly replyID: string | null;
}

export interface ModelInspection {
  readonly requests: RequestInspector;
  readonly messageSubjectType: `${string}.${string}`;
  readonly version: string;
  readonly resolveReply: (
    wired: WiredRead,
    asker: ActionOrigin,
    messageID: string,
  ) => Promise<{
    readonly inboxID: string;
    readonly reference: ReplyReference;
    readonly replyAuthorName?: string;
  } | null>;
  readonly readTurnAgent: (
    wired: WiredRead,
    asker: ActionOrigin,
    origin: RequestOrigin,
    selection: TurnAgentSelection,
  ) => Promise<{ readonly name: string } | null>;
  readonly mayReadRequest: (
    wired: WiredRead,
    asker: ActionOrigin,
    origin: RequestOrigin,
    kind: TurnAgentSelection['kind'],
  ) => Promise<boolean>;
  readonly mayInspectSources: MayInspectSources;
  readonly mayDeliverReference?: (
    wired: WiredRead,
    asker: ActionOrigin,
    operation: `${string}.${string}`,
    selected: RequestSelection & { readonly messageID?: string },
  ) => Promise<boolean>;
  readonly readLaterPeerMessages?: (
    wired: WiredRead,
    asker: ActionOrigin,
    origin: RequestOrigin,
    startedSeq: number,
  ) => Promise<{ readonly threadID: string; readonly messageIDs: readonly string[] } | null>;
}

export interface RequestSelection {
  readonly requestID: string;
  readonly turnID?: string;
  readonly inboxID?: string;
  readonly replyAuthorName?: string;
}

export interface InspectionLookup<Input> {
  readonly inspection: ModelInspection;
  readonly copies: CopyPorts | null;
  readonly resolve: (tx: InspectionTx, input: Input) => Promise<RequestSelection | null>;
}

export interface PreparedInspection {
  readonly selected: RequestSelection;
  readonly copy: CopyRead;
}

export interface AuthorizedRequest {
  readonly origin: RequestOrigin;
  readonly startedSeq: number;
  readonly agent: string;
  readonly requests: readonly InspectedRequest[];
}

// null until the user first says, so the deployment's setting counts.
export type CopiesKept = 'always' | 'off' | { readonly untilMs: number } | null;

export interface CopyRow {
  request_id: string;

  // staged while its bytes are written, and dropped once they have to go.
  state: 'staged' | 'kept' | 'dropped';
  thread_id: string | null;
  bytes: number | null;

  // The event that holds the key, or null until the copy is kept.
  event_id: string | null;
  kept_at_ms: number | null;
}

// What a copy says of its request.
export type CopyFacts = Pick<SentCopy, 'requestID' | 'threadID'>;

export type CopyRead =
  | {
      readonly kind: 'read';
      readonly file: { readonly name: string; readonly mediaType: string };
      readonly bytes: Uint8Array<ArrayBuffer>;
    }
  | { readonly kind: 'missing' | 'damaged' };
