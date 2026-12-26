import { expect, test } from 'bun:test';
import { buildStubNixie } from './build-stub-nixie.ts';

test('it answers an operation with its value, and keeps the call', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [{ id: 'actor-1', role: 'assistant', label: 'the gardener' }],
  });

  const result = await stub.nixie.client.act('kernel.actors', {});

  expect({ result, calls: stub.calls }).toStrictEqual({
    result: {
      kind: 'done',
      actionID: 'action-stub',
      value: [{ id: 'actor-1', role: 'assistant', label: 'the gardener' }],
    },
    calls: [{ operation: 'kernel.actors', input: {} }],
  });
});

test('it answers an operation with the whole result given for it', async () => {
  const stub = buildStubNixie(
    {},
    { 'kernel.actors': { kind: 'failed', actionID: 'action-1', reason: 'the shed is locked' } },
  );

  const result = await stub.nixie.client.act('kernel.actors', {});

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the shed is locked',
  });
});

test('it answers an operation that has no value as unreachable', async () => {
  const stub = buildStubNixie({});

  const result = await stub.nixie.client.act('kernel.actors', {});

  expect(result).toStrictEqual({ kind: 'unreachable', operation: 'kernel.actors' });
});

test('it answers with the new value of an operation after a change', async () => {
  const stub = buildStubNixie({ 'kernel.actors': [] });

  stub.updateValue('kernel.actors', [{ id: 'actor-1', role: 'assistant', label: 'the gardener' }]);

  const result = await stub.nixie.client.act('kernel.actors', {});

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: 'action-stub',
    value: [{ id: 'actor-1', role: 'assistant', label: 'the gardener' }],
  });
});

test('it answers each input with the value built from it, until the test gives one value', async () => {
  const stub = buildStubNixie({});

  stub.updateValueByInput('kernel.actors', (input) => [
    { id: JSON.stringify(input), role: 'assistant', label: 'the gardener' },
  ]);

  const built = await stub.nixie.client.act('kernel.actors', {});

  stub.updateValue('kernel.actors', []);

  const given = await stub.nixie.client.act('kernel.actors', {});

  expect({ built, given }).toStrictEqual({
    built: {
      kind: 'done',
      actionID: 'action-stub',
      value: [{ id: '{}', role: 'assistant', label: 'the gardener' }],
    },
    given: { kind: 'done', actionID: 'action-stub', value: [] },
  });
});

test('it answers a held operation once the test resolves its gate', async () => {
  const stub = buildStubNixie({ 'kernel.actors': [], 'kernel.questions': [] });
  const gate = stub.hold('kernel.actors');
  const answered: string[] = [];

  const readActors = async (): Promise<void> => {
    await stub.nixie.client.act('kernel.actors', {});

    answered.push('actors');
  };

  const held = readActors();

  await stub.nixie.client.act('kernel.questions', {});

  answered.push('questions');
  gate.resolve();

  await held;

  expect(answered).toStrictEqual(['questions', 'actors']);
});

test('it loses the answer of a held operation once the test rejects its gate', async () => {
  const stub = buildStubNixie({ 'kernel.actors': [] });
  const gate = stub.hold('kernel.actors');
  const held = stub.nixie.client.act('kernel.actors', {});

  gate.reject(new TypeError('Failed to fetch'));

  await expect(held).rejects.toThrow('Failed to fetch');
});

test('it answers an operation at once again after the test releases it', async () => {
  const stub = buildStubNixie({ 'kernel.actors': [] });

  stub.hold('kernel.actors');
  stub.release('kernel.actors');

  const result = await stub.nixie.client.act('kernel.actors', {});

  expect(result).toStrictEqual({ kind: 'done', actionID: 'action-stub', value: [] });
});

test('it acts once under one client action ID, and finds what the press became', async () => {
  const stub = buildStubNixie({ 'conversation.post': { messageID: 'message-1' } });

  stub.loseAnswer('conversation.post');

  const post = () =>
    stub.nixie.client.act(
      'conversation.post',
      { text: 'Water the ferns.' },
      { clientActionID: 'press-1' },
    );

  await expect(post()).rejects.toThrow('Failed to fetch');

  const found = await stub.nixie.client.find('conversation.post', 'press-1');
  const unknown = await stub.nixie.client.find('conversation.post', 'press-2');
  const again = await post();

  expect({ isSame: Bun.deepEquals(found, again), unknown, finds: stub.finds }).toStrictEqual({
    isSame: true,
    unknown: null,
    finds: ['press-1', 'press-2'],
  });
});

test('it takes each uploaded file under an ID of its own', async () => {
  const stub = buildStubNixie({});

  const first = await stub.nixie.client.uploadFile(new File(['a'], 'leaf.png'));
  const second = await stub.nixie.client.uploadFile(new File(['b'], 'bed.png'));

  expect({ first, second, uploads: stub.uploads }).toStrictEqual({
    first: { kind: 'uploaded', fileID: 'file-1' },
    second: { kind: 'uploaded', fileID: 'file-2' },
    uploads: ['leaf.png', 'bed.png'],
  });
});

test('it answers with the new whole result of an operation after a change', async () => {
  const stub = buildStubNixie({ 'kernel.actors': [] });

  stub.updateResult('kernel.actors', { kind: 'stopped', hasBegun: false });

  const result = await stub.nixie.client.act('kernel.actors', {});

  expect(result).toStrictEqual({ kind: 'stopped', hasBegun: false });
});

test('it answers a page that asks for a tap with what the test gives', async () => {
  const stub = buildStubNixie({});

  stub.updateAskedTap({ kind: 'no-passkey' });

  const asked = await stub.nixie.client.session.askTap({ purpose: { kind: 'add-passkey' } });

  expect(asked).toStrictEqual({ kind: 'no-passkey' });
});

test('it answers the lock the test gives, and null to an input that names an older one', async () => {
  const stub = buildStubNixie({});

  stub.updateLock({ lockNumber: 3, locksAtMs: 60_000 });

  const current = await stub.nixie.client.session.current({});
  const taken = await stub.nixie.client.session.recordInput({ lockNumber: 3 });
  const late = await stub.nixie.client.session.recordInput({ lockNumber: 2 });

  expect({ lock: current.lock, taken, late, inputs: stub.inputs }).toStrictEqual({
    lock: { isLocked: false, lockNumber: 3, afterMinutes: null, locksAtMs: 60_000, nowMs: 0 },
    taken: { locksAtMs: 60_000 },
    late: null,
    inputs: [3, 2],
  });
});

test('it opens the lock that an unlock names, and refuses one that names an older lock', async () => {
  const stub = buildStubNixie({});

  stub.updateLock({ isLocked: true, lockNumber: 3 });

  const older = await stub.nixie.client.session.unlock({ lockNumber: 2, evidence: null });
  const opened = await stub.nixie.client.session.unlock({ lockNumber: 3, evidence: null });

  const lock = { isLocked: true, lockNumber: 3, afterMinutes: null, locksAtMs: null, nowMs: 0 };

  expect({ older, opened }).toStrictEqual({
    older: { kind: 'refused', why: 'newer-lock', lock },
    opened: { kind: 'open', lock: { ...lock, isLocked: false, lockNumber: 4 } },
  });
});

test('it counts each sign-out, and each look at what the page may run', async () => {
  const stub = buildStubNixie({});

  await stub.nixie.client.list({});
  await stub.nixie.client.session.signOut({});

  expect({ lists: stub.lists, signOuts: stub.signOuts }).toStrictEqual({
    lists: { count: 1 },
    signOuts: { count: 1 },
  });
});

test('it answers a page that finishes an outside sign-in with what the test gives', async () => {
  const stub = buildStubNixie({});
  const returned = { state: 's1', code: 'c1', error: null, issuer: null };

  const before = await stub.nixie.client.session.finishSignIn(returned);

  stub.updateFinishedSignIn({ kind: 'finished', to: '/garden' });

  const after = await stub.nixie.client.session.finishSignIn(returned);

  expect({ before, after, returns: stub.returns }).toStrictEqual({
    before: { kind: 'refused', reason: 'not-found' },
    after: { kind: 'finished', to: '/garden' },
    returns: [returned, returned],
  });
});

test('it begins and finishes a new passkey, and records what the page sent for each', async () => {
  const stub = buildStubNixie({});
  const begin = { by: { kind: 'sign-in-code' as const }, endsOthers: false };
  const finish = { clientActionID: 'press-1', response: { id: 'cred-new' }, label: null };

  const begun = await stub.nixie.client.session.beginPasskey(begin);
  const added = await stub.nixie.client.session.finishPasskey(finish);

  expect({ begun: begun.kind, added, adds: stub.passkeyAdds }).toStrictEqual({
    begun: 'begun',
    added: { kind: 'added', passkeyID: 'passkey-added', ended: [] },
    adds: { begun: [begin], finished: [finish] },
  });
});

test('it answers a new passkey with the refusals the test gives', async () => {
  const stub = buildStubNixie({});

  stub.updateBegunPasskey({ kind: 'refused', why: 'too-many' });
  stub.updateAddedPasskey({ kind: 'refused', why: 'lapsed' });

  const begun = await stub.nixie.client.session.beginPasskey({
    by: { kind: 'sign-in-code' },
    endsOthers: false,
  });

  const added = await stub.nixie.client.session.finishPasskey({
    clientActionID: 'press-1',
    response: { id: 'cred-new' },
    label: null,
  });

  expect({ begun, added }).toStrictEqual({
    begun: { kind: 'refused', why: 'too-many' },
    added: { kind: 'refused', why: 'lapsed' },
  });
});

test('it keeps the text of each request that carried input', async () => {
  const stub = buildStubNixie({ 'reminders.cancel': { reminderID: 'reminder-1' } });

  await stub.nixie.client.act('reminders.cancel', { reminderID: 'reminder-1' });

  expect(stub.bodies).toStrictEqual([
    '{"json":{"operation":"reminders.cancel","input":{"reminderID":"reminder-1"}}}',
  ]);
});
