// The shapes the design gives the wire library and the records, as the spike builds them.
export type JSONObject = { [key: string]: unknown };

export type InputBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mediaType: string; sha256: string };

export type FrameBlock = { type: 'text'; text: string } | { type: 'image'; mediaType: string; data: string };

export type AnswerBlock =
  | { type: 'text'; text: string; signature?: string }
  | { type: 'reasoning'; text: string; signature?: string; isRedacted?: true }
  | { type: 'call'; id: string; name: string; input: JSONObject };

export type InputMessage<Block = InputBlock> =
  | { role: 'user'; content: Block[] }
  | { role: 'result'; call: number; isError: boolean; content: Block[] };

export interface AnswerMessage {
  role: 'assistant';
  content: AnswerBlock[];
}

export interface ToolDeclaration {
  name: string;
  description: string;
  inputSchema: JSONObject;
}

export interface ModelInput<Block = InputBlock> {
  cacheKey: string;
  system: string;
  tools: ToolDeclaration[];
  messages: (InputMessage<Block> | AnswerMessage)[];
}

export type FrameInput = ModelInput<FrameBlock>;

export interface ModelCallUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export type Stop = 'end' | 'calls' | 'output_cap' | 'refusal';

export type ModelAnswer =
  | { type: 'answer'; message: AnswerMessage; stop: Stop; usage: ModelCallUsage }
  | { type: 'failed'; error: string; detail: string; usage?: ModelCallUsage };

export interface LoopTurnProfile {
  harness: 'loop';
  api: 'anthropic-messages' | 'openai-responses';
  model: string;
  baseURL: string;
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  cacheLifetime: 'short' | 'long';
  credential: { kind: 'api_key' } | { kind: 'claude_plan' } | { kind: 'chatgpt_plan'; accountID: string; planType: string };
}

export type LoopHostFrame =
  | { type: 'request'; request: number; profile: LoopTurnProfile; input: FrameInput }
  | { type: 'abort'; request: number };

export type LoopGuestFrame = { request: number } & ModelAnswer;

// One record of the spike's log. `payload` stands for a record's plain fields and `erasable` for
// the fields under its key. `attachments` maps the SHA-256 of an image to its bytes in base64.
export interface LogRecord {
  readonly seq: number;
  readonly kind: string;
  readonly key: string | null;
  readonly payload: JSONObject;
  readonly erasable: JSONObject;
  readonly attachments: Record<string, string>;
  readonly atMs: number;
}

// The marker of one image that an `images` record leaves out: the record that holds the image, the
// image's place among that record's images, and the text the model reads in its place.
export interface ImageMarker {
  record: number;
  image: number;
  text: string;
}

export interface StepCall {
  callKey: string;
  intent: number | null;
  result: number | null;
}

export type StepState =
  | { kind: 'open_round'; message: number; calls: StepCall[] }
  | { kind: 'needs_commit'; message: number }
  | { kind: 'needs_request'; openRequest: number | null };

// The 2 ways a tool reaches its effect: a direct tool runs inside the call, and a queued tool's
// call queues an action that the action queue runs once.
export interface SpikeTool extends ToolDeclaration {
  readonly route: 'direct' | 'queued';
}
