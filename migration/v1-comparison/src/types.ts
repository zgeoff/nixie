// What one request to the model holds, in a shape that both v1's and v2's requests fit.

export type TranscriptBlock =
  | { readonly kind: 'text'; readonly text: string }
  | {
      readonly kind: 'image';
      readonly mediaType: string;
      readonly bytes: number;

      // the start of the bytes' SHA-256, so two pictures of one size read apart
      readonly digest: string;
    }
  | { readonly kind: 'reasoning'; readonly text: string }
  | { readonly kind: 'call'; readonly name: string; readonly input: unknown };

export type TranscriptMessage =
  | { readonly role: 'user'; readonly blocks: readonly TranscriptBlock[] }
  | { readonly role: 'assistant'; readonly blocks: readonly TranscriptBlock[] }
  | {
      readonly role: 'result';
      readonly name: string;
      readonly isError: boolean;
      readonly blocks: readonly TranscriptBlock[];
    };

export interface TranscriptTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: unknown;
}

export interface TranscriptRequest {
  // the thread that sent the request, such as the conversation or a task
  readonly thread: string;
  readonly system: string;
  readonly tools: readonly TranscriptTool[];
  readonly messages: readonly TranscriptMessage[];
}

// A step of the scripted conversation, and the index of the first request sent after it began.
interface TranscriptStep {
  readonly name: string;
  readonly firstRequest: number;
}

// Why v2 may differ from v1 in a place: a decision of the owner's, a later step of the build that
// removes the difference, a feature that v2 doesn't have yet, or a choice still open.
type ExpectedReason =
  | { readonly kind: 'decision'; readonly decision: string }
  | { readonly kind: 'step'; readonly step: string }
  | { readonly kind: 'feature'; readonly feature: string }
  | { readonly kind: 'choice'; readonly choice: string };

// One part that only one side sends, pinned to its exact text by a digest.
export interface ExpectedPart {
  readonly side: 'v1' | 'v2';
  readonly thread: string;
  readonly part: string;
  readonly digest: string;

  // the step of the script for each time the part differs, counted from 1
  readonly steps: readonly number[];
}

export interface ExpectedDifference {
  // the difference in plain words
  readonly what: string;
  readonly why: ExpectedReason;
  readonly parts: readonly ExpectedPart[];
}

// What one run of the scripted conversation sent the model, step by step.
export interface Transcript {
  readonly steps: readonly TranscriptStep[];
  readonly requests: readonly TranscriptRequest[];
}
