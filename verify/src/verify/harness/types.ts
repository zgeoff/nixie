// A request of the model's Messages API, as the scripted model reads it.
export interface ScriptedBody {
  readonly system?: unknown;
  readonly messages?: readonly { readonly role: string; readonly content: unknown }[];
  readonly tools?: readonly { readonly name: string }[];
}

type ToolInput = Readonly<Record<string, unknown>>;

interface ScriptedMatch {
  // limits the reply to the requests it accepts; absent, it answers any request but one for the
  // working line
  readonly when?: (body: ScriptedBody) => boolean;

  // how long the reply waits before it goes back, which keeps the turn open
  readonly holdMs?: number;
}

export type ScriptedReply = ScriptedMatch &
  (
    | {
        readonly text: string;

        // how long the answer stays open once its words have come
        readonly holdMs?: number;
      }
    | {
        // the words the model writes before the call, in the same answer
        readonly sayFirst?: string;
        readonly toolUse: {
          readonly name: string;

          // a function builds the input from the request the reply answers, when a value in the
          // input, such as an ID, is known only from an earlier tool result in that request
          readonly input: ToolInput | ((body: ScriptedBody) => ToolInput);
        };
      }
  );

// An event of nixie's log, as far as the harness reads it.
export interface FollowedEvent {
  readonly sequence: number;
  readonly kind: string;
  readonly subject: { readonly type: string; readonly id: string };

  // the thread it happened on, or null for an event of no thread
  readonly threadID: string | null;

  // the inbox of the agent that joins the thread, or null for an event that names none
  readonly inboxID: string | null;

  // the tool that a call names, or how the call or the turn ended
  readonly note: string | null;
}

// off, the stand-in tool server refuses every request; changed, it lists other tools than at first
export type ToolServerState = 'on' | 'off' | 'changed';

export interface ControlFixtureURLs {
  readonly privateURL?: string;
  readonly widgetURL: string;
}

// the model that answers nixie: the provider's own, or the script of a check
export type ModelKind = 'real' | 'scripted';

export type RouteHandler = (request: Request) => Response | Promise<Response>;

// What the stand-in for a provider's sign-in says: nobody typed the code, someone did, or the
// provider ended the sign-in.
export type SignInState = 'waiting' | 'approved' | 'ended';
