import { expect, test } from 'bun:test';
import { secretsFor } from '../stored/secrets-for.ts';
import { createSecretsScope } from '../test-utils/create-secrets-scope.ts';
import type { SecretsTables } from './types.ts';

function setupTest() {
  return createSecretsScope('locker', (scrub) =>
    secretsFor<SecretsTables<'locker', 'secret'>>()({ owner: 'locker', type: 'secret', scrub }),
  );
}

test('it reads a secret as missing once its current version is erased, live and after a rebuild', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');
  const [subject] = await ctx.readSubjects();

  await ctx.erase({ subject: subject ?? { type: 'locker.secret', id: '' } });

  const live = await ctx.readSecret(head.ref);

  await ctx.rebuild();

  const rebuilt = await ctx.readSecret(head.ref);
  const list = await ctx.list();

  expect({ live, rebuilt, list }).toStrictEqual({
    live: { kind: 'missing' },
    rebuilt: { kind: 'missing' },
    list: [],
  });
});

test('it keeps the current value when a replaced version is erased, live and after a rebuild', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.replace(head.ref, 'trowel-token-2', 1);

  const [older] = await ctx.readSubjects();

  await ctx.erase({ subject: older ?? { type: 'locker.secret', id: '' } });

  const live = await ctx.readSecret(head.ref);

  await ctx.rebuild();

  const rebuilt = await ctx.readSecret(head.ref);

  expect({ live, rebuilt }).toStrictEqual({
    live: { kind: 'present', value: 'trowel-token-2' },
    rebuilt: { kind: 'present', value: 'trowel-token-2' },
  });
});

test('it keeps the audit lines of an erased secret', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');
  const [subject] = await ctx.readSubjects();

  await ctx.erase({ subject: subject ?? { type: 'locker.secret', id: '' } });
  await ctx.rebuild();

  const rows = await ctx.readRows();

  expect(rows.audit).toMatchObject([
    { ref: head.ref, version: 1, change: 'created', at_ms: 0, actor_id: 'owner' },
  ]);
});

test('it refuses to read a damaged secret, so nothing is sent', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');
  const [eventID] = await ctx.readEventIDs();

  await ctx.damage(eventID ?? '');

  await expect(ctx.readSecret(head.ref)).rejects.toThrow(/the stored secret is damaged/u);
});

test('it leaves no trace of an erased value in the store file once scrubbed', async () => {
  const ctx = await setupTest();

  await ctx.create('trowel-token-1', 'seed shop');

  const [subject] = await ctx.readSubjects();

  await ctx.erase({ subject: subject ?? { type: 'locker.secret', id: '' } });
  await ctx.store.scrub();

  const text = new TextDecoder('latin1').decode(ctx.store.readBytes());

  expect(text.includes('trowel-token-1')).toBe(false);
});

test('it reads the sealed value and label after a restart', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.restart();

  const read = await ctx.readSecret(head.ref);
  const list = await ctx.list();

  expect({ read, list }).toStrictEqual({
    read: { kind: 'present', value: 'trowel-token-1' },
    list: [
      {
        ref: head.ref,
        label: 'seed shop',
        version: 1,
        isEnded: false,
        isTooShortToScrub: false,
        keyID: null,
        isKeyPair: false,
        fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
      },
    ],
  });
});

test('it leaves no trace of the value or the label once forgotten, after a restart', async () => {
  const ctx = await setupTest();

  await ctx.create('trowel-token-1', 'seed shop');
  await ctx.restart();

  const [subject] = await ctx.readSubjects();

  await ctx.erase({ subject: subject ?? { type: 'locker.secret', id: '' } });
  await ctx.store.scrub();

  const text = new TextDecoder('latin1').decode(ctx.store.readBytes());

  expect({
    value: text.includes('trowel-token-1'),
    label: text.includes('seed shop'),
  }).toStrictEqual({
    value: false,
    label: false,
  });
});

test('it lists a secret whose payload is damaged with no label', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');
  const [eventID] = await ctx.readEventIDs();

  await ctx.damage(eventID ?? '');

  const list = await ctx.list();

  expect(list).toStrictEqual([
    {
      ref: head.ref,
      label: null,
      version: 1,
      isEnded: false,
      isTooShortToScrub: false,
      keyID: null,
      isKeyPair: false,
      fingerprint: null,
    },
  ]);
});

test('it lists 4 secrets, and adds them to the scrub, in as many statements as 1', async () => {
  const ctx = await setupTest();
  const first = await ctx.create('trowel-token-1', 'seed shop');

  const listOne = ctx.store.recordStatements();

  await ctx.list();

  const scrubOne = ctx.store.recordStatements();

  await ctx.readIntoScrub();

  const scrubOneCount = scrubOne.length;

  const second = await ctx.create('trowel-token-2', 'bulb shop');
  const third = await ctx.create('trowel-token-3', 'tool shop');
  const fourth = await ctx.create('trowel-token-4', 'pot shop');

  const listFour = ctx.store.recordStatements();

  const list = await ctx.list();

  const scrubFour = ctx.store.recordStatements();

  await ctx.readIntoScrub();

  expect(list).toStrictEqual([
    {
      ref: first.ref,
      label: 'seed shop',
      version: 1,
      isEnded: false,
      isTooShortToScrub: false,
      keyID: null,
      isKeyPair: false,
      fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
    },
    {
      ref: second.ref,
      label: 'bulb shop',
      version: 1,
      isEnded: false,
      isTooShortToScrub: false,
      keyID: null,
      isKeyPair: false,
      fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
    },
    {
      ref: third.ref,
      label: 'tool shop',
      version: 1,
      isEnded: false,
      isTooShortToScrub: false,
      keyID: null,
      isKeyPair: false,
      fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
    },
    {
      ref: fourth.ref,
      label: 'pot shop',
      version: 1,
      isEnded: false,
      isTooShortToScrub: false,
      keyID: null,
      isKeyPair: false,
      fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
    },
  ]);

  expect({ list: listFour.length, scrub: scrubFour.length }).toStrictEqual({
    list: listOne.length,
    scrub: scrubOneCount,
  });
});

test('it keeps the subject of each version, the same live and after a rebuild', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.replace(head.ref, 'trowel-token-2', 1);

  const [first, second] = await ctx.readSubjects();
  const live = await ctx.readRows();

  await ctx.rebuild();

  const rebuilt = await ctx.readRows();

  const expected = {
    current: [{ ref: head.ref, subject_id: second?.id, version: 2 }],
    audit: [
      { ref: head.ref, subject_id: first?.id, version: 1 },
      { ref: head.ref, subject_id: second?.id, version: 2 },
    ],
  };

  expect({ live, rebuilt }).toMatchObject({ live: expected, rebuilt: expected });
});

test('it adds to a new scrub after a restart the values the log still holds, and none it forgot', async () => {
  const ctx = await setupTest();
  const kept = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.replace(kept.ref, 'trowel-token-2', 1);
  await ctx.create('hoe-handle-key', 'tool shed');

  const subjects = await ctx.readSubjects();

  await ctx.erase({ subject: subjects.at(-1) ?? { type: 'locker.secret', id: '' } });
  await ctx.restart();
  await ctx.readIntoScrub();

  expect(ctx.getScrub().scrubText('trowel-token-1 trowel-token-2 hoe-handle-key')).toBe(
    'trowel-token-1 [secret removed] hoe-handle-key',
  );
});

test('it replaces a secret whose current payload is damaged, with no label, and erases the damaged one', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');
  const [eventID] = await ctx.readEventIDs();

  await ctx.damage(eventID ?? '');

  const replaced = await ctx.replace(head.ref, 'trowel-token-2', 1);
  const read = await ctx.readSecret(head.ref);
  const list = await ctx.list();
  const damaged = await ctx.readPayload(eventID ?? '');

  expect({ replaced, read, list, damaged: damaged.kind }).toStrictEqual({
    replaced: { kind: 'applied', version: 2 },
    read: { kind: 'present', value: 'trowel-token-2' },
    list: [
      {
        ref: head.ref,
        label: null,
        version: 2,
        isEnded: false,
        isTooShortToScrub: false,
        keyID: null,
        isKeyPair: false,
        fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
      },
    ],
    damaged: 'erased',
  });
});

test('it forgets the replaced version, so its value leaves the store file, and keeps both audit lines', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.replace(head.ref, 'trowel-token-2', 1);
  await ctx.store.scrub();

  const text = new TextDecoder('latin1').decode(ctx.store.readBytes());

  const rows = await ctx.readRows();

  expect({ old: text.includes('trowel-token-1'), audit: rows.audit }).toMatchObject({
    old: false,
    audit: [
      { ref: head.ref, version: 1, change: 'created', at_ms: 0, actor_id: 'owner' },
      { ref: head.ref, version: 2, change: 'replaced', at_ms: 0, actor_id: 'owner' },
    ],
  });
});

test('it forgets the old value when the user changes a password, and only drops it when a sign-in is renewed', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.renew(head.ref, 'trowel-token-2', 1);
  await ctx.store.scrub();

  const renewed = {
    forgotten: await ctx.countForgotten(),
    hasOld: new TextDecoder('latin1').decode(ctx.store.readBytes()).includes('trowel-token-1'),
    read: await ctx.readSecret(head.ref),
  };

  await ctx.replace(head.ref, 'trowel-token-3', 2);

  const forgotten = await ctx.countForgotten();

  expect({ renewed, forgotten }).toStrictEqual({
    renewed: {
      forgotten: 0,
      hasOld: false,
      read: { kind: 'present', value: 'trowel-token-2' },
    },
    forgotten: expect.toBePositive(),
  });
});

test('it reads the current value after a replace, a restart and a rebuild', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.replace(head.ref, 'trowel-token-2', 1);
  await ctx.restart();

  const read = await ctx.readSecret(head.ref);
  const list = await ctx.list();

  expect({ read, list }).toStrictEqual({
    read: { kind: 'present', value: 'trowel-token-2' },
    list: [
      {
        ref: head.ref,
        label: 'seed shop',
        version: 2,
        isEnded: false,
        isTooShortToScrub: false,
        keyID: null,
        isKeyPair: false,
        fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/u),
      },
    ],
  });
});

test('it keeps an unsure mark through a withdrawal, live and after a rebuild', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.mark(head.ref, 1, true);
  await ctx.withdraw(head.ref);

  const live = await ctx.readLast(head.ref);

  await ctx.rebuild();

  const rebuilt = await ctx.readLast(head.ref);

  const unsure = { kind: 'present' as const, value: 'trowel-token-1', isUnsure: true };

  expect([live, rebuilt]).toStrictEqual([unsure, unsure]);
});

test('it lets no mark for an older version land on the one that replaced it', async () => {
  const ctx = await setupTest();
  const head = await ctx.create('trowel-token-1', 'seed shop');

  await ctx.mark(head.ref, 1, true);
  await ctx.replace(head.ref, 'trowel-token-2', 1);

  const isMarked = await ctx.mark(head.ref, 1, true);

  await ctx.withdraw(head.ref);

  const last = await ctx.readLast(head.ref);

  expect(isMarked).toBe(false);
  expect(last).toStrictEqual({ kind: 'present', value: 'trowel-token-2', isUnsure: false });
});
