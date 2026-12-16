import type { CallResult, Client, InputOf, OutputOf } from '../types.ts';

export type UntypedCall = (operation: string, input: unknown) => Promise<CallResult<unknown>>;

export function buildClient<Ops>(untypedCall: UntypedCall): Client<Ops> {
  const client: Client<Ops> = {
    call: (operation, input) => sendCall<Ops, typeof operation>(untypedCall, operation, input),
  };

  return Object.freeze(client);
}

// The overload states the typed shape: the grant and the operation table are keyed by the same
// names, the runtime parses each input with that operation's own parse, and each value came from
// that operation's own run.
function sendCall<Ops, Name extends keyof Ops & string>(
  untypedCall: UntypedCall,
  operation: Name,
  input: InputOf<Ops[Name]>,
): Promise<CallResult<OutputOf<Ops[Name]>>>;

function sendCall(
  untypedCall: UntypedCall,
  operation: string,
  input: unknown,
): Promise<CallResult<unknown>> {
  return untypedCall(operation, input);
}
