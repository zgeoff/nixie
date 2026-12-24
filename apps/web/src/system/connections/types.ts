import type { InputOf, OperationName, OutputOf, ResultOf } from '@heynixie/contract';

// The part of a browser's WebSocket that a connection uses.
export type ConnectionSocket = Pick<
  WebSocket,
  'addEventListener' | 'binaryType' | 'bufferedAmount' | 'close' | 'send'
>;

// Opens the connection of an operation, on the session of this browser.
export type OpenSocket = <Name extends OperationName>(
  operation: Name,
  input: InputOf<Name>,
) => ConnectionSocket;

// Why a connection stays closed. nixie ran no operation again after any of these, and only a new
// connection does. It is refused when the operation ended in anything but done, such as in a question
// for you.
export type ConnectionEnd<Name extends OperationName> =
  | { readonly kind: 'refused'; readonly result: Exclude<ResultOf<Name>, { kind: 'done' }> }

  // the feature closed it
  | { readonly kind: 'finished' }

  // a message was too long, or the feature's own code failed
  | { readonly kind: 'failed' }
  | { readonly kind: 'locked' }
  | { readonly kind: 'signed-out' };

export type ConnectionChange<Name extends OperationName> =
  | { readonly kind: 'open'; readonly value: OutputOf<Name> }

  // the connection dropped or nixie is away, and it opens again by itself
  | { readonly kind: 'waiting' }
  | { readonly kind: 'ended'; readonly end: ConnectionEnd<Name> };
