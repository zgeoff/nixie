import type { JSONObject } from '@heynixie/log/records';
import type { ServerCallOutcome } from './run-server-call';

// A refusal is nixie's own sentence, which names the server and says what to do. A call that is
// cleared carries the hash its tool's pin holds after any listing the clearance made.
type CallClearance =
  | { readonly kind: 'cleared'; readonly pinnedHash: string | null }
  | { readonly kind: 'refused'; readonly text: string };

// What a proxied tool reaches the server through. Every call passes `clear` first, so a call
// reaches the server only when the newest server listing passed and left the tool exposed.
export interface ProxyCalls {
  // the most characters of a tool's text result that the model gets
  readonly resultTextChars: number;

  // may list the server first, when its next try is due
  readonly clear: (tool: string) => Promise<CallClearance>;

  // Sends the call with the server's own name for the tool, once the session is open and the tool
  // still holds the pin whose form the input was checked against.
  readonly send: (
    tool: string,
    serverName: string,
    input: JSONObject,
    pinnedHash: string,
  ) => Promise<ServerCallOutcome>;
}
