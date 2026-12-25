import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { createTestAuthenticator } from '../test-utils/create-test-authenticator.ts';
import { startPasskeyHost } from '../test-utils/start-passkey-host.ts';

function setupTest() {
  return startPasskeyHost();
}

test('it adds a passkey with the code that signed the browser in, and names it after the browser', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const added = await ctx.addPasskey(laptop);
  const result = await ctx.call('devices.list-passkeys', {});

  expect(result).toStrictEqual([
    {
      passkeyID: added.passkeyID,
      label: 'Laptop',
      isSynced: false,
      allowedBy: 'host-code',
      addedAtMs: ctx.clock.now(),
      lastUsedAtMs: null,
      endedAtMs: null,
      neededFor: [],
    },
  ]);
});

test('it keeps the label you give, and says that a passkey is synced', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const authenticator = await createTestAuthenticator();
  const options = await ctx.beginNew(laptop);
  const response = await authenticator.register(options, { isBackedUp: true });

  await ctx.finish(laptop, response, ' Key ring ');

  const result = await ctx.call('devices.list-passkeys', {});

  expect(result).toMatchObject([{ label: 'Key ring', isSynced: true }]);
});

test('it names the session as copied by a passkey named after the browser', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const authenticator = await createTestAuthenticator();
  const options = await ctx.beginNew(laptop);
  const response = await authenticator.register(options);

  await ctx.finish(laptop, response);

  const copies = await ctx.readLastAddedCopies();

  expect(copies).toStrictEqual([{ type: 'devices.session', id: laptop }]);
});

test('it names nothing as copied by a passkey with a label of your own', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const authenticator = await createTestAuthenticator();
  const options = await ctx.beginNew(laptop);
  const response = await authenticator.register(options);

  await ctx.finish(laptop, response, 'Key ring');

  const copies = await ctx.readLastAddedCopies();

  expect(copies).toStrictEqual([]);
});

test('it asks for a passkey that finds itself, checks the person and gives no attestation', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const first = await ctx.beginNew(laptop);
  const second = await ctx.beginNew(laptop);

  expect(first).toMatchObject({
    rp: { id: 'nixie.example', name: 'nixie' },
    attestation: 'none',
    timeout: 300_000,
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });

  // one handle for every passkey, and a new challenge each time
  expect({
    isSameUser: first.user.id === second.user.id,
    isSameChallenge: first.challenge === second.challenge,
  }).toStrictEqual({ isSameUser: true, isSameChallenge: false });
});

test('it lists each live passkey as excluded', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const added = await ctx.addPasskey(laptop);
  const code = await ctx.issueHostCode();
  const options = await ctx.beginNew(laptop, { kind: 'host-code', code });

  expect(options.excludeCredentials?.map((excluded) => excluded.id)).toStrictEqual([
    added.authenticator.credentialID,
  ]);
});

test('it adds one passkey for one host code, whether it was typed or signed the browser in', async () => {
  const ctx = await setupTest();
  const code = await ctx.issueHostCode();
  const laptop = await ctx.enrol('Laptop', code);

  await ctx.addPasskey(laptop);

  expect([
    await ctx.begin(laptop),
    await ctx.begin(laptop, { kind: 'host-code', code }),
  ]).toStrictEqual([
    { kind: 'refused', why: 'code-used' },
    { kind: 'refused', why: 'code-used' },
  ]);
});

test('it spends a code only when the passkey is stored, and the first one to finish takes it', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const first = await createTestAuthenticator();
  const second = await createTestAuthenticator();
  const options = await ctx.beginNew(laptop);
  const slow = await first.register(options);
  const secondOptions = await ctx.beginNew(laptop);
  const quick = await second.register(secondOptions);

  expect([await ctx.finish(laptop, quick), await ctx.finish(laptop, slow)]).toStrictEqual([
    { kind: 'added', passkeyID: expect.any(String), ended: [] },
    { kind: 'refused', why: 'code-used' },
  ]);
});

test('it signs no browser in with a code that added a passkey', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const code = await ctx.issueHostCode();

  await ctx.addPasskey(laptop, { kind: 'host-code', code });

  const checked = await ctx.device().sessions.checkCode(code);

  const enrolled = await ctx.call('devices.enrol', {
    clientActionID: 'enrol-phone',
    code,
    deviceName: 'Phone',
  });

  expect({ checked, enrolled }).toStrictEqual({
    checked: 'closed',
    enrolled: { kind: 'invalid-code' },
  });
});

test('it adds none for a code that a browser made, for one that lapsed, or for a wrong one', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const made = await ctx.call('devices.issue-code', { clientActionID: 'issue-1' }, laptop);

  invariant(made.kind === 'issued', 'the browser makes a code');

  const phone = await ctx.enrol('Phone', made.code);
  const byMade = await ctx.begin(phone);
  const byGuess = await ctx.begin(laptop, { kind: 'host-code', code: 'AAAAA-AAAAA' });

  ctx.clock.advance(900_000);

  const byLapsed = await ctx.begin(laptop);

  expect([byMade, byGuess, byLapsed]).toStrictEqual([
    { kind: 'refused', why: 'bad-code' },
    { kind: 'refused', why: 'bad-code' },
    { kind: 'refused', why: 'bad-code' },
  ]);
});

test('it adds a later passkey for a tap of a live one, and says so', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const first = await ctx.addPasskey(laptop);
  const asked = await ctx.ask(laptop, { kind: 'add-passkey' });
  const evidence = await first.authenticator.assert(asked);

  await ctx.addPasskey(laptop, { kind: 'tap', evidence });

  const passkeys = await ctx.call('devices.list-passkeys', {});

  expect(passkeys.map((passkey) => passkey.allowedBy)).toStrictEqual(['host-code', 'passkey']);
});

test('it adds none for a tap that was asked for an act', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const first = await ctx.addPasskey(laptop);

  const asked = await ctx.ask(laptop, {
    kind: 'act',
    operation: 'garden.sow',
    inputDigest: 'digest',
  });

  const evidence = await first.authenticator.assert(asked);
  const result = await ctx.begin(laptop, { kind: 'tap', evidence });

  expect(result).toStrictEqual({
    kind: 'refused',
    why: 'no-proof',
  });
});

test('it adds none for a tap whose passkey was removed before the new one was stored', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const first = await ctx.addPasskey(laptop);
  const asked = await ctx.ask(laptop, { kind: 'add-passkey' });
  const evidence = await first.authenticator.assert(asked);
  const second = await createTestAuthenticator();
  const options = await ctx.beginNew(laptop, { kind: 'tap', evidence });
  const response = await second.register(options);

  await ctx.call('devices.revoke-passkey', { passkeyID: first.passkeyID });

  const result = await ctx.finish(laptop, response);

  expect(result).toStrictEqual({ kind: 'refused', why: 'no-proof' });
});

test('it refuses an 11th live passkey, and spends no code on it', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');

  await Array.from({ length: 10 }).reduce<Promise<unknown>>(
    (added) =>
      added.then(async () =>
        ctx.addPasskey(laptop, { kind: 'host-code', code: await ctx.issueHostCode() }),
      ),
    Promise.resolve(),
  );

  const code = await ctx.issueHostCode();
  const refused = await ctx.begin(laptop, { kind: 'host-code', code });
  const replacing = await ctx.begin(laptop, { kind: 'host-code', code }, true);

  expect({ refused, replacing: replacing.kind }).toStrictEqual({
    refused: { kind: 'refused', why: 'too-many' },
    replacing: 'begun',
  });
});

test('it ends every other passkey in the write that adds one with a host code', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');

  await ctx.addPasskey(laptop);

  const code = await ctx.issueHostCode();
  const authenticator = await createTestAuthenticator();
  const options = await ctx.beginNew(laptop, { kind: 'host-code', code }, true);
  const response = await authenticator.register(options);
  const added = await ctx.finish(laptop, response, 'New key');
  const passkeys = await ctx.call('devices.list-passkeys', {});

  expect({
    excluded: options.excludeCredentials,
    added,
    passkeys: passkeys.map((passkey) => [passkey.label, passkey.endedAtMs !== null]),
  }).toStrictEqual({
    excluded: [],
    added: { kind: 'added', passkeyID: expect.any(String), ended: ['Laptop'] },
    passkeys: [
      ['Laptop', true],
      ['New key', false],
    ],
  });
});

test('it ends no other passkey for a tap', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const first = await ctx.addPasskey(laptop);
  const asked = await ctx.ask(laptop, { kind: 'add-passkey' });
  const evidence = await first.authenticator.assert(asked);
  const result = await ctx.begin(laptop, { kind: 'tap', evidence }, true);

  expect(result).toStrictEqual({
    kind: 'refused',
    why: 'bad-code',
  });
});

test('it refuses another address while a passkey is live, until that one is replaced', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');

  await ctx.addPasskey(laptop);
  await ctx.restart('https://garden.example');

  const by = { kind: 'host-code', code: await ctx.issueHostCode() } as const;

  const refused = await ctx.begin(laptop, by);
  const replacing = await ctx.begin(laptop, by, true);

  expect({ refused, replacing: replacing.kind }).toStrictEqual({
    refused: { kind: 'refused', why: 'other-address' },
    replacing: 'begun',
  });
});

test('it adds none at an address with no host name', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');

  await ctx.restart('http://127.0.0.1:4310');

  const result = await ctx.begin(laptop);

  expect(result).toStrictEqual({ kind: 'refused', why: 'bad-address' });
});

test('it adds none for a wall screen', async () => {
  const ctx = await setupTest();
  const screen = await ctx.signIn('Hallway', 'screen');
  const result = await ctx.begin(screen);

  expect(result).toStrictEqual({ kind: 'refused', why: 'session-changed' });
});

test('it adds none once the browser was signed out', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const authenticator = await createTestAuthenticator();
  const options = await ctx.beginNew(laptop);
  const response = await authenticator.register(options);

  await ctx.call('devices.revoke', { sessionID: laptop });

  const begun = await ctx.begin(laptop);
  const finished = await ctx.finish(laptop, response);

  expect({ begun, finished }).toStrictEqual({
    begun: { kind: 'refused', why: 'session-changed' },
    finished: { kind: 'refused', why: 'lapsed' },
  });
});

test('it takes one try for a passkey whose answer lacks a part', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const authenticator = await createTestAuthenticator();
  const options = await ctx.beginNew(laptop);
  const response = await authenticator.register(options);

  const broken = await ctx.finish(laptop, {
    response: { clientDataJSON: response.response.clientDataJSON },
  });

  const second = await ctx.finish(laptop, response);

  expect([broken, second]).toStrictEqual([
    { kind: 'refused', why: 'no-proof' },
    { kind: 'refused', why: 'lapsed' },
  ]);
});

test('it adds none for a browser that is locked, or that was locked since it began', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const first = await ctx.addPasskey(laptop);
  const code = await ctx.issueHostCode();
  const authenticator = await createTestAuthenticator();
  const options = await ctx.beginNew(laptop, { kind: 'host-code', code });
  const response = await authenticator.register(options);

  await ctx.call('devices.lock', {}, laptop);

  const whileLocked = await ctx.begin(laptop, { kind: 'host-code', code });

  await ctx.unlock(laptop, first.authenticator, 1);

  const afterUnlock = await ctx.finish(laptop, response);

  expect([whileLocked, afterUnlock]).toStrictEqual([
    { kind: 'refused', why: 'session-changed' },
    { kind: 'refused', why: 'session-changed' },
  ]);
});

test('it refuses a passkey once its options lapse after 5 minutes', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const authenticator = await createTestAuthenticator();
  const secondOptions = await ctx.beginNew(laptop);
  const response = await authenticator.register(secondOptions);

  ctx.clock.advance(300_000);

  const result = await ctx.finish(laptop, response);

  expect(result).toStrictEqual({ kind: 'refused', why: 'lapsed' });
});

test.each([
  { title: 'made at another address', flags: { origin: 'https://nixie.example.net' } },
  { title: 'made with nobody verified', flags: { isUserVerified: false } },
])('it refuses a passkey $title, and leaves the code unspent', async (row) => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const authenticator = await createTestAuthenticator();
  const options = await ctx.beginNew(laptop);
  const response = await authenticator.register(options, row.flags);
  const finished = await ctx.finish(laptop, response);
  const again = await ctx.begin(laptop);

  expect({ finished, again: again.kind }).toStrictEqual({
    finished: { kind: 'refused', why: 'no-proof' },
    again: 'begun',
  });
});

test('it answers a repeat of a press with the passkey that the first one added', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');

  await ctx.addPasskey(laptop);

  const code = await ctx.issueHostCode();
  const authenticator = await createTestAuthenticator();
  const options = await ctx.beginNew(laptop, { kind: 'host-code', code }, true);

  const press = {
    sessionID: laptop,
    clientActionID: 'press-1',
    response: await authenticator.register(options),
    label: null,
  };

  const first = await ctx.device().passkeys.finish(press);

  await ctx.restart();

  const second = await ctx.device().passkeys.finish(press);

  expect({ first, second }).toStrictEqual({
    first: { kind: 'added', passkeyID: expect.any(String), ended: ['Laptop'] },
    second: first,
  });
});

test('it lets a passkey be removed and leaves it in the list, and a second removal ends nothing more', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const added = await ctx.addPasskey(laptop);
  const removed = await ctx.call('devices.revoke-passkey', { passkeyID: added.passkeyID });

  ctx.clock.advance(60_000);

  const again = await ctx.call('devices.revoke-passkey', { passkeyID: added.passkeyID });
  const passkeys = await ctx.call('devices.list-passkeys', {});

  expect({ again, ended: passkeys.map((passkey) => passkey.endedAtMs) }).toStrictEqual({
    again: removed,
    ended: [removed.endedAtMs],
  });
});

test('it refuses to remove a passkey that nixie does not know', async () => {
  const ctx = await setupTest();
  const refused = await ctx.capability().act('devices.revoke-passkey', { passkeyID: 'p-9' });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'not-found' },
    sentence: 'No passkey has that ID.',
  });
});

test('it refuses to forget a passkey, and names devices as what ends it', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const added = await ctx.addPasskey(laptop);

  const subject = { type: 'devices.passkey', id: added.passkeyID };

  const result = await ctx.capability().act('kernel.forget', { subject });

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { code: 'never-forgotten', subject, endedBy: 'devices' },
  });
});

test('it asks a new passkey for the key it derives from the salt, or whether it derives one at all', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');

  const asking = { sessionID: laptop, by: { kind: 'sign-in-code' }, endsOthers: false } as const;

  const salted = await ctx.device().passkeys.begin({ ...asking, salt: 'c2FsdA' });
  const plain = await ctx.device().passkeys.begin(asking);

  expect([salted, plain]).toStrictEqual([
    {
      kind: 'begun',
      options: expect.objectContaining({ extensions: { prf: { eval: { first: 'c2FsdA' } } } }),
    },
    { kind: 'begun', options: expect.objectContaining({ extensions: { prf: {} } }) },
  ]);
});

test('it tells of a passkey in the write that stores it, with what allowed it and its copy of the key', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const first = await ctx.addPasskey(laptop);
  const asked = await ctx.ask(laptop, { kind: 'add-passkey' });
  const evidence = await first.authenticator.assert(asked);
  const second = await createTestAuthenticator();
  const options = await ctx.beginNew(laptop, { kind: 'tap', evidence });
  const response = await second.register(options);

  const keyCopy = { publicKeyDigest: 'digest-1', copy: 'copy-2' };

  const added = await ctx.device().passkeys.finish({
    sessionID: laptop,
    clientActionID: 'add-second',
    response,
    label: null,
    keyCopy,
  });

  invariant(added.kind === 'added', 'the tap allows a second passkey');

  expect(ctx.heard).toStrictEqual([
    { kind: 'added', passkeyID: first.passkeyID, allowedBy: null, isLive: true },
    {
      kind: 'added',
      passkeyID: added.passkeyID,
      allowedBy: first.passkeyID,
      keyCopy,
      isLive: true,
    },
  ]);
});

test('#register keeps one copy and one key when the same registration is sent twice', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const first = await ctx.addPasskey(laptop);
  const asked = await ctx.ask(laptop, { kind: 'add-passkey' });
  const evidence = await first.authenticator.assert(asked);
  const second = await createTestAuthenticator();
  const options = await ctx.beginNew(laptop, { kind: 'tap', evidence });

  const press = {
    sessionID: laptop,
    clientActionID: 'add-second',
    response: await second.register(options),
    label: null,
    keyCopy: { publicKeyDigest: 'digest-1', copy: 'copy-2' },
  };

  const added = await ctx.device().passkeys.finish(press);
  const again = await ctx.device().passkeys.finish(press);

  expect({ again, heard: ctx.heard.slice(1) }).toStrictEqual({
    again: added,
    heard: [
      {
        kind: 'added',
        passkeyID: expect.any(String),
        allowedBy: first.passkeyID,
        keyCopy: press.keyCopy,
        isLive: true,
      },
    ],
  });
});

test('it tells of the end of each passkey that a new one replaces before it tells of the new one, and asks nothing of what needs them', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const first = await ctx.addPasskey(laptop);
  const firstCode = await ctx.issueHostCode();
  const second = await ctx.addPasskey(laptop, { kind: 'host-code', code: firstCode });

  ctx.needs.set(first.passkeyID, ['2 sealed notes']);

  const code = await ctx.issueHostCode();
  const authenticator = await createTestAuthenticator();
  const options = await ctx.beginNew(laptop, { kind: 'host-code', code }, true);
  const response = await authenticator.register(options);

  ctx.heard.length = 0;

  const added = await ctx.finish(laptop, response);

  invariant(added.kind === 'added', 'the code replaces both passkeys');

  const heard = {
    ended: ctx.heard.slice(0, 2),
    added: ctx.heard.slice(2),
    askedNeeds: ctx.askedNeeds,
  };

  expect(heard).toStrictEqual({
    ended: expect.toIncludeSameMembers([
      { kind: 'ended', passkeyID: first.passkeyID, isLive: false },
      { kind: 'ended', passkeyID: second.passkeyID, isLive: false },
    ]),
    added: [{ kind: 'added', passkeyID: added.passkeyID, allowedBy: null, isLive: true }],
    askedNeeds: [],
  });
});

test('it stores no passkey, ends none and spends no code when whoever hears of the new one throws', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const first = await ctx.addPasskey(laptop);
  const code = await ctx.issueHostCode();
  const authenticator = await createTestAuthenticator();
  const options = await ctx.beginNew(laptop, { kind: 'host-code', code }, true);
  const response = await authenticator.register(options);

  ctx.failHearing('added');

  await expect(ctx.finish(laptop, response)).rejects.toThrow('the lock of the shed is stuck');

  const passkeys = await ctx.call('devices.list-passkeys', {});
  const again = await ctx.begin(laptop, { kind: 'host-code', code }, true);

  expect({
    passkeys: passkeys.map((passkey) => [passkey.passkeyID, passkey.endedAtMs]),
    again: again.kind,
  }).toStrictEqual({ passkeys: [[first.passkeyID, null]], again: 'begun' });
});

test('#isPasskeyLive says yes for a live passkey, and no for one that ended or that nixie does not know', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const ended = await ctx.addPasskey(laptop);
  const code = await ctx.issueHostCode();
  const live = await ctx.addPasskey(laptop, { kind: 'host-code', code });

  await ctx.call('devices.revoke-passkey', { passkeyID: ended.passkeyID });

  expect({
    live: await ctx.readIsPasskeyLive(live.passkeyID),
    ended: await ctx.readIsPasskeyLive(ended.passkeyID),
    unknown: await ctx.readIsPasskeyLive('passkey-unknown'),
  }).toStrictEqual({ live: true, ended: false, unknown: false });
});

test('#hasPasskeyEnded says yes for a passkey that ended, and no for a live one or one that nixie does not know', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const ended = await ctx.addPasskey(laptop);
  const code = await ctx.issueHostCode();
  const live = await ctx.addPasskey(laptop, { kind: 'host-code', code });

  await ctx.call('devices.revoke-passkey', { passkeyID: ended.passkeyID });

  expect({
    live: await ctx.readHasPasskeyEnded(live.passkeyID),
    ended: await ctx.readHasPasskeyEnded(ended.passkeyID),
    unknown: await ctx.readHasPasskeyEnded('passkey-unknown'),
  }).toStrictEqual({ live: false, ended: true, unknown: false });
});
