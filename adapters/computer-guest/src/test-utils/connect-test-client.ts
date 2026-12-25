import { onTestFinished } from 'bun:test';
import { connect } from 'node:net';
import type { AnswerQuestion, WireClient } from './create-wire-client.ts';
import { createWireClient } from './create-wire-client.ts';

export interface ConnectedClient extends WireClient {
  readonly close: () => void;
  readonly isClosed: () => boolean;
}

// nixie's side of a connection straight to the guest's socket, with no bridge between.
export function connectTestClient(
  socketPath: string,
  answerQuestion?: AnswerQuestion,
): ConnectedClient {
  const socket = connect({ path: socketPath });
  const state = { isClosed: false };

  const client = createWireClient((bytes) => {
    socket.write(bytes);
  }, answerQuestion);

  socket.on('data', client.receive);
  socket.on('error', () => {});

  socket.on('close', () => {
    state.isClosed = true;
  });

  onTestFinished(() => {
    socket.destroy();
  });

  return {
    ...client,
    close: () => {
      socket.destroy();
    },
    isClosed: () => state.isClosed,
  };
}
