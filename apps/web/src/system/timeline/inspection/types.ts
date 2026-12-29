export type InspectionSelection =
  | { readonly kind: 'reply'; readonly messageID: string }
  | { readonly kind: 'request'; readonly turnID: string; readonly requestID: string };

interface InspectedRequest {
  readonly turnID: string;
  readonly requestID: string;
  readonly purpose: 'turn' | 'compaction';
  readonly outcome: 'answered' | 'failed' | 'interrupted' | 'unfinished';
  readonly provider: string;
  readonly model: string;
  readonly replyID: string | null;
}

export interface InspectedInput {
  readonly source: 'copy' | 'reconstructed' | 'unavailable';
  readonly requestID: string;
  readonly turnID: string;
  readonly agent: string;
  readonly requests: readonly InspectedRequest[];
  readonly body: string | null;
  readonly gaps: readonly string[];
  readonly laterPeerMessages?: {
    readonly threadID: string;
    readonly messageIDs: readonly string[];
  };
}

export interface InspectableTurn {
  readonly turnID: string;
  readonly requestID: string;
  readonly label: string;
  readonly outcome?: string;
}

export type ReadInspectedInput = (
  selection: InspectionSelection,
  signal: AbortSignal,
) => Promise<InspectedInput | null>;
