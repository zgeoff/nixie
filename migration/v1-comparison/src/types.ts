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
