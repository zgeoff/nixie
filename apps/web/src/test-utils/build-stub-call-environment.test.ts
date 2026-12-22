import { expect, test } from 'bun:test';
import { buildStubCallEnvironment } from './build-stub-call-environment';

test('#buildStubCallEnvironment opens a microphone with one live track', async () => {
  const stub = buildStubCallEnvironment({ microphoneError: null });

  const microphone = await stub.environment.openMicrophone();

  expect([microphone.getTracks().length, stub.microphoneRequests()]).toStrictEqual([1, 1]);
});

test('#buildStubCallEnvironment refuses the microphone with the error it is given', async () => {
  const stub = buildStubCallEnvironment({ microphoneError: new Error('blocked') });

  await expect(stub.environment.openMicrophone()).rejects.toThrow('blocked');
});

test('#buildStubCallEnvironment records the ticket supplied to a new relay', async () => {
  const stub = buildStubCallEnvironment({ microphoneError: null });

  const peer = stub.environment.createRelayPeer(
    () => {},
    () => {},
  );

  await peer.prepare();
  await peer.connect('ticket');

  expect(stub.peers[0]?.answers).toStrictEqual(['ticket']);
});

test('#buildStubCallEnvironment tells a peer connection listener of a new state', () => {
  const stub = buildStubCallEnvironment({ microphoneError: null });

  const peer = stub.environment.createRelayPeer(
    () => {},
    () => {},
  );

  const seen: string[] = [];

  peer.onConnectionState((state) => {
    seen.push(state);
  });

  stub.peers[0]?.emitConnectionState('failed');
  expect([seen, peer.readConnectionState()]).toStrictEqual([['failed'], 'failed']);
});
