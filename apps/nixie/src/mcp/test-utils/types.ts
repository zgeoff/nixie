import type { JsonSchema } from './to-input-schema.ts';

export interface ServerTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonSchema;

  // What the server says the tool does. The user trusts the server by adding it, so nixie believes it,
  // and takes the protocol's own default for what it leaves out.
  readonly annotations?: {
    readonly readOnlyHint?: boolean;
    readonly destructiveHint?: boolean;
    readonly idempotentHint?: boolean;
  };
}

export interface ServerEvent {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonSchema;
}

// What a server gives back for one request of a tool: the answer, or what it needs from the user
// before it can go on, with a state it wants back beside the answers.
export type ToolReply =
  | { readonly kind: 'complete'; readonly text: string }
  | {
      readonly kind: 'input-required';
      readonly message: string;
      readonly requestedSchema: { readonly properties: Readonly<Record<string, JsonSchema>> };
      readonly requestState: string;
    };

export interface ToolRequest {
  readonly server: string;
  readonly tool: string;
  readonly input: unknown;

  // Beside the same request again, once the user answered.
  readonly answered: { readonly requestState: string; readonly inputResponses: unknown } | null;
}

export interface EventPage {
  readonly events: readonly {
    readonly eventId: string;
    readonly timestamp: string;
    readonly data: Readonly<Record<string, unknown>>;
  }[];
  readonly cursor: string | null;
  readonly truncated: boolean;
  readonly hasMore: boolean;
}

export interface EventsRequest {
  readonly server: string;
  readonly name: string;
  readonly arguments: JsonSchema;
  readonly cursor: string | null;
}

// The client of the protocol, as the feature sees it.
export interface McpClient {
  readonly callTool: (request: ToolRequest) => Promise<ToolReply>;
  readonly pollEvents: (request: EventsRequest) => Promise<EventPage>;
}
