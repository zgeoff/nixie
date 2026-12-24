import type { ContractClient } from '@heynixie/contract';

// A call of each procedure of the contract, with input that it takes.
export const procedureCalls: Readonly<
  Record<string, (client: ContractClient) => Promise<unknown>>
> = {
  'session.enrol': (client) =>
    client.session.enrol({
      clientActionID: 'enrol-9',
      code: 'code-9',
      deviceName: 'Porch',
      tokenDelivery: 'bearer',
    }),
  'session.current': (client) => client.session.current({}),
  'session.signOut': (client) => client.session.signOut({}),
  'session.askTap': (client) => client.session.askTap({ purpose: { kind: 'add-passkey' } }),
  'session.unlock': (client) => client.session.unlock({ lockNumber: 1, evidence: 'challenge-1' }),
  'session.recordInput': (client) => client.session.recordInput({ lockNumber: 1 }),
  'session.beginPasskey': (client) =>
    client.session.beginPasskey({ by: { kind: 'sign-in-code' }, endsOthers: false }),
  'session.finishPasskey': (client) =>
    client.session.finishPasskey({ clientActionID: 'press-1', response: {}, label: null }),
  'session.readLock': (client) => client.session.readLock({}),
  'session.finishSignIn': (client) =>
    client.session.finishSignIn({ state: 's1', code: 'c1', error: null, issuer: null }),
  'operations.list': (client) => client.operations.list({}),
  'operations.act': (client) =>
    client.operations.act({ operation: 'example.write', input: { text: 'hi' } }),
  'operations.find': (client) =>
    client.operations.find({ operation: 'example.write', clientActionID: 'press-1' }),
  'operations.download': (client) =>
    client.operations.download({ operation: 'example.read-file', input: { name: 'a.png' } }),
  'live.follow': async (client) => {
    const stream = await client.live.follow({});

    return stream.next();
  },
  'live.show': (client) => client.live.show({ feedID: 'feed-1', threadID: null }),
};
