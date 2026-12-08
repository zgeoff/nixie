import { expect, onTestFinished, test } from 'bun:test';
import { createEnrolmentCode, runComputerAction, verifySessionToken } from '@heynixie/api';
import { buildTestClient, createDeviceSession, startTestAPI } from '@heynixie/api/test-utils';
import { readRecords } from '@heynixie/log/records';
import { registerFaultPointAction } from '@heynixie/memory/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startCall } from '../start/start-call';
import { seedRingingCall } from '../test-utils/seed-ringing-call';
import type { TestCallsOptions } from '../test-utils/start-test-calls';
import { startTestCallsAPI } from '../test-utils/start-test-calls-api';
import { readCall } from '../utils/read-call';

type DeviceClient = ReturnType<typeof buildTestClient>;

async function setupTest(options: TestCallsOptions = {}) {
  const api = await startTestCallsAPI(options);
  const owner = await createDeviceSession(api.context, 'phone');

  return { ...api, owner, client: buildTestClient(api.url, owner.token) };
}

test('#calls.start opens a call that the calling session carries', async () => {
  const ctx = await setupTest();
  const started = await ctx.client.calls.start({ clientActionID: crypto.randomUUID() });

  expect(started).toStrictEqual({
    callID: expect.any(String),
    state: 'connecting',
    thread: expect.any(String),
  });
});

test('#calls.start answers a retry of one action ID with the same call', async () => {
  const ctx = await setupTest();

  const clientActionID = crypto.randomUUID();

  const first = await ctx.client.calls.start({ clientActionID });
  const retry = await ctx.client.calls.start({ clientActionID });

  expect(retry).toStrictEqual(first);
});

test('#calls.start refuses a second call while one runs', async () => {
  const ctx = await setupTest();

  await ctx.client.calls.start({ clientActionID: crypto.randomUUID() });

  const second = ctx.client.calls.start({ clientActionID: crypto.randomUUID() });

  await Promise.allSettled([second]);

  expect(second).rejects.toMatchObject({ code: 'CALL_RUNNING' });
});

test('#calls.start answers FEATURE_OFF when the server holds no calls module', async () => {
  const api = await startTestAPI();
  const owner = await createDeviceSession(api.context, 'phone');

  const client = buildTestClient(api.url, owner.token);
  const refused = client.calls.start({ clientActionID: crypto.randomUUID() });

  await Promise.allSettled([refused]);

  expect(refused).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'voice' } });
});

test('#calls.start answers VOICE_OFF when the voice config is left out', async () => {
  const api = await startTestCallsAPI({ voice: 'off' });
  const owner = await createDeviceSession(api.context, 'phone');

  const client = buildTestClient(api.url, owner.token);
  const refused = client.calls.start({ clientActionID: crypto.randomUUID() });

  await Promise.allSettled([refused]);

  expect(refused).rejects.toMatchObject({ code: 'VOICE_OFF' });
});

test('#calls.start answers SPEECH_UNAVAILABLE when no speech layer is wired', async () => {
  const api = await startTestCallsAPI({ speech: 'absent' });
  const owner = await createDeviceSession(api.context, 'phone');

  const client = buildTestClient(api.url, owner.token);
  const refused = client.calls.start({ clientActionID: crypto.randomUUID() });

  await Promise.allSettled([refused]);

  expect(refused).rejects.toMatchObject({ code: 'SPEECH_UNAVAILABLE' });
});

test('#calls.start names voice/voice.yaml when the definitions hold no price', async () => {
  const api = await startTestCallsAPI({ pricePerMinuteMicros: null });
  const owner = await createDeviceSession(api.context, 'phone');

  const client = buildTestClient(api.url, owner.token);
  const refused = client.calls.start({ clientActionID: crypto.randomUUID() });

  await Promise.allSettled([refused]);

  expect(refused).rejects.toMatchObject({
    code: 'VOICE_PRICE_MISSING',
    message: expect.stringContaining('voice/voice.yaml'),
  });
});

test('#calls.start refuses a caller that has no session', async () => {
  const ctx = await setupTest();

  const anonymous = buildTestClient(ctx.url);
  const refused = anonymous.calls.start({ clientActionID: crypto.randomUUID() });

  await Promise.allSettled([refused]);

  expect(refused).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
});

test('#calls.connect answers the offer of the carrying session', async () => {
  const ctx = await setupTest();
  const started = await ctx.client.calls.start({ clientActionID: crypto.randomUUID() });
  const connected = await ctx.client.calls.connect({ callID: started.callID, sdpOffer: 'offer' });

  expect(connected).toStrictEqual({ sdpAnswer: 'fake-answer-1' });
});

test('#calls.get reads a live call as one that waits for no offer', async () => {
  const ctx = await setupTest();
  const started = await ctx.client.calls.start({ clientActionID: crypto.randomUUID() });

  await ctx.client.calls.connect({ callID: started.callID, sdpOffer: 'offer' });

  const connected = await ctx.client.calls.get({ callID: started.callID });

  expect(connected).toStrictEqual({
    callID: started.callID,
    state: 'live',
    thread: started.thread,
    endedBy: null,
    reconnect: null,
  });
});

test('#calls.start answers a retry of a call started before the call screen with the thread of the call', async () => {
  const ctx = await setupTest();

  const clientActionID = crypto.randomUUID();

  const caller = await verifySessionToken(ctx.context, ctx.owner.token);

  const calls = ctx.calls.context;

  invariant(caller !== null, 'the owner session verifies');

  const earlier = await runComputerAction(
    ctx.context,
    caller,
    { procedure: 'calls.start', clientActionID, input: {} },
    async () => {
      const result = await startCall(calls, { carryingSession: caller.identityID });

      invariant(result.status === 'started', 'the test call starts');

      return { callID: result.callID };
    },
  );

  invariant(earlier.status === 'done', 'the earlier start finished');

  const call = await readCall(ctx.writer.db, z.string().parse(earlier.result['callID']));
  const retry = await ctx.client.calls.start({ clientActionID });

  invariant(call !== null, 'the earlier start made a call');

  expect(retry).toStrictEqual({ callID: call.callID, state: 'connecting', thread: call.taskID });
});

test('#calls.get reads who ended a call', async () => {
  const ctx = await setupTest();
  const started = await ctx.client.calls.start({ clientActionID: crypto.randomUUID() });

  await ctx.client.calls.hangUp({ callID: started.callID, clientActionID: crypto.randomUUID() });

  const ended = await ctx.client.calls.get({ callID: started.callID });

  expect(ended).toStrictEqual({
    callID: started.callID,
    state: 'ended',
    thread: started.thread,
    endedBy: 'you',
    reconnect: null,
  });
});

test('#calls.get refuses a call that does not exist', async () => {
  const ctx = await setupTest();

  const refused = ctx.client.calls.get({ callID: 'nothing' });

  await Promise.allSettled([refused]);

  expect(refused).rejects.toMatchObject({ code: 'CALL_NOT_FOUND' });
});

test('#calls.connect refuses a session that does not carry the call', async () => {
  const ctx = await setupTest();
  const started = await ctx.client.calls.start({ clientActionID: crypto.randomUUID() });
  const other = await createDeviceSession(ctx.context, 'laptop');

  const refused = buildTestClient(ctx.url, other.token).calls.connect({
    callID: started.callID,
    sdpOffer: 'offer',
  });

  await Promise.allSettled([refused]);

  expect(refused).rejects.toMatchObject({ code: 'NOT_CARRYING_SESSION' });
});

test('#calls.connect refuses a call that does not exist', async () => {
  const ctx = await setupTest();

  const refused = ctx.client.calls.connect({ callID: 'nothing', sdpOffer: 'offer' });

  await Promise.allSettled([refused]);

  expect(refused).rejects.toMatchObject({ code: 'CALL_NOT_FOUND' });
});

test('#calls.hangUp ends the call, and answers a retry the same way', async () => {
  const ctx = await setupTest();
  const started = await ctx.client.calls.start({ clientActionID: crypto.randomUUID() });

  await ctx.client.calls.hangUp({ callID: started.callID, clientActionID: crypto.randomUUID() });

  const again = await ctx.client.calls.hangUp({
    callID: started.callID,
    clientActionID: crypto.randomUUID(),
  });

  expect(again).toStrictEqual({ callID: started.callID, state: 'ended', endedBy: 'you' });
});

test('it signals a dropped speech session on the live stream, and a new offer sent after the signal reconnects the call', async () => {
  const ctx = await setupTest();
  const started = await ctx.client.calls.start({ clientActionID: crypto.randomUUID() });

  await ctx.client.calls.connect({ callID: started.callID, sdpOffer: 'offer' });

  const stream = await ctx.client.live.follow({});

  onTestFinished(() => stream.return(undefined));

  const opened = await stream.next();

  ctx.calls.speech.emit('fake-session-1', { kind: 'dropped' });

  let signalled = false;

  while (!signalled) {
    const event = await stream.next();

    if (event.done === true) {
      break;
    }

    signalled = event.value.kind === 'changed' && event.value.topics.includes('calls');
  }

  expect(signalled).toBe(true);

  const waiting = await ctx.client.calls.get({ callID: started.callID });
  const answer = await ctx.client.calls.connect({ callID: started.callID, sdpOffer: 'offer-2' });
  const after = await ctx.client.calls.get({ callID: started.callID });

  expect({
    opened: opened.value,
    waiting: waiting.reconnect,
    answer,
    after: after.reconnect,
  }).toStrictEqual({
    opened: { kind: 'opened' },
    waiting: 'dropped',
    answer: { sdpAnswer: 'fake-answer-2' },
    after: null,
  });
});

test('#conversation.read carries the captions of a call that its first and its reconnected speech session wrote', async () => {
  const ctx = await setupTest();
  const started = await ctx.client.calls.start({ clientActionID: crypto.randomUUID() });

  await ctx.client.calls.connect({ callID: started.callID, sdpOffer: 'offer' });

  ctx.calls.speech.emit('fake-session-1', {
    kind: 'heard',
    text: 'what is on today',
    startedAtMs: 0,
    endedAtMs: 900,
  });

  ctx.calls.speech.emit('fake-session-1', { kind: 'spoke', text: 'Let me look.', heardChars: 12 });
  ctx.calls.speech.emit('fake-session-1', { kind: 'dropped' });

  await waitFor(async () => {
    const waiting = await ctx.client.calls.get({ callID: started.callID });

    expect(waiting.reconnect).toBe('dropped');
  });

  await ctx.client.calls.connect({ callID: started.callID, sdpOffer: 'offer-2' });

  ctx.calls.speech.emit('fake-session-2', {
    kind: 'heard',
    text: 'and tomorrow',
    startedAtMs: 0,
    endedAtMs: 700,
  });

  ctx.calls.speech.emit('fake-session-2', { kind: 'spoke', text: 'Back again.', heardChars: 11 });

  const captions = await waitFor(async () => {
    const page = await ctx.client.conversation.read({ thread: started.thread });

    const lines = page.records
      .filter((record) => record.kind === 'owner_message' || record.kind === 'call.spoke')
      .map((record) => `${record.kind}: ${record.message?.text ?? ''}`);

    expect(lines).toHaveLength(4);

    return lines;
  });

  expect(captions).toStrictEqual([
    'owner_message: what is on today',
    'call.spoke: Let me look.',
    'owner_message: and tomorrow',
    'call.spoke: Back again.',
  ]);
});

test('#calls.hangUp refuses a call that does not exist', async () => {
  const ctx = await setupTest();

  const refused = ctx.client.calls.hangUp({
    callID: 'nothing',
    clientActionID: crypto.randomUUID(),
  });

  await Promise.allSettled([refused]);

  expect(refused).rejects.toMatchObject({ code: 'CALL_NOT_FOUND' });
});

test('#calls.connect refuses a session that is revoked right after its check passes, and opens no speech session', async () => {
  const ctx = await setupTest();
  const started = await ctx.client.calls.start({ clientActionID: crypto.randomUUID() });

  registerFaultPointAction('session.checked', () =>
    ctx.client.sessions.revoke({
      clientActionID: crypto.randomUUID(),
      sessionID: ctx.owner.sessionID,
    }),
  );

  const refused = ctx.client.calls.connect({ callID: started.callID, sdpOffer: 'offer' });

  await Promise.allSettled([refused]);

  expect(refused).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  expect(ctx.calls.speech.calls).toStrictEqual([]);
});

test('#calls.hangUp refuses an action ID that an earlier hang-up of another call used, and ends nothing', async () => {
  const ctx = await setupTest();

  const clientActionID = crypto.randomUUID();

  const first = await ctx.client.calls.start({ clientActionID: crypto.randomUUID() });

  await ctx.client.calls.hangUp({ callID: first.callID, clientActionID });

  const second = await ctx.client.calls.start({ clientActionID: crypto.randomUUID() });

  const reused = ctx.client.calls.hangUp({ callID: second.callID, clientActionID });

  await Promise.allSettled([reused]);

  const call = await readCall(ctx.writer.db, second.callID);

  expect(reused).rejects.toMatchObject({ code: 'CLIENT_ACTION_ID_REUSED' });
  expect(call?.state).toBe('connecting');
});

test('#sessions.signOut ends the call that the signing out session carries', async () => {
  const ctx = await setupTest();
  const started = await ctx.client.calls.start({ clientActionID: crypto.randomUUID() });

  await ctx.client.sessions.signOut({});

  const call = await readCall(ctx.context.log.writer.db, started.callID);

  expect(call).toMatchObject({ state: 'ended', endedBy: 'you' });
});

test('#calls.answer moves a ringing call to connecting', async () => {
  const ctx = await setupTest();
  const ringing = await seedRingingCall(ctx.calls.context);

  const answered = await ctx.client.calls.answer({
    callID: ringing.callID,
    clientActionID: crypto.randomUUID(),
  });

  expect(answered).toStrictEqual({ callID: ringing.callID, state: 'connecting' });
});

test('#calls.answer lets the answering session connect the call', async () => {
  const ctx = await setupTest();
  const ringing = await seedRingingCall(ctx.calls.context);

  await ctx.client.calls.answer({ callID: ringing.callID, clientActionID: crypto.randomUUID() });

  const connected = await ctx.client.calls.connect({ callID: ringing.callID, sdpOffer: 'offer' });

  expect(connected).toStrictEqual({ sdpAnswer: 'fake-answer-1' });
});

test('#calls.answer answers a retry of one action ID with the first result', async () => {
  const ctx = await setupTest();
  const ringing = await seedRingingCall(ctx.calls.context);

  const clientActionID = crypto.randomUUID();

  const first = await ctx.client.calls.answer({ callID: ringing.callID, clientActionID });
  const retry = await ctx.client.calls.answer({ callID: ringing.callID, clientActionID });

  expect(retry).toStrictEqual(first);
});

test('#calls.answer refuses a second device after the first answered, and the first still carries the call', async () => {
  const ctx = await setupTest();
  const ringing = await seedRingingCall(ctx.calls.context);
  const other = await createDeviceSession(ctx.context, 'laptop');

  await ctx.client.calls.answer({ callID: ringing.callID, clientActionID: crypto.randomUUID() });

  const refused = buildTestClient(ctx.url, other.token).calls.answer({
    callID: ringing.callID,
    clientActionID: crypto.randomUUID(),
  });

  await Promise.allSettled([refused]);

  const call = await readCall(ctx.writer.db, ringing.callID);

  expect(refused).rejects.toMatchObject({ code: 'WRONG_STATE' });
  expect(call?.carryingSession).toBe(ctx.owner.caller.identityID);
});

test('#calls.answer refuses a ring that has ended', async () => {
  const ctx = await setupTest();
  const ringing = await seedRingingCall(ctx.calls.context);

  await ctx.client.calls.hangUp({ callID: ringing.callID, clientActionID: crypto.randomUUID() });

  const refused = ctx.client.calls.answer({
    callID: ringing.callID,
    clientActionID: crypto.randomUUID(),
  });

  await Promise.allSettled([refused]);

  expect(refused).rejects.toMatchObject({ code: 'WRONG_STATE' });
});

test('#calls.answer refuses a call that does not exist', async () => {
  const ctx = await setupTest();

  const refused = ctx.client.calls.answer({
    callID: 'nothing',
    clientActionID: crypto.randomUUID(),
  });

  await Promise.allSettled([refused]);

  expect(refused).rejects.toMatchObject({ code: 'CALL_NOT_FOUND' });
});

test('#calls.answer refuses a caller that has no session, and the call keeps ringing', async () => {
  const ctx = await setupTest();
  const ringing = await seedRingingCall(ctx.calls.context);

  const refused = buildTestClient(ctx.url).calls.answer({
    callID: ringing.callID,
    clientActionID: crypto.randomUUID(),
  });

  await Promise.allSettled([refused]);

  const call = await readCall(ctx.writer.db, ringing.callID);

  expect(refused).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  expect(call?.state).toBe('ringing');
});

test.each([
  {
    name: 'answer',
    run: (client: DeviceClient, callID: string) =>
      client.calls.answer({ callID, clientActionID: crypto.randomUUID() }),
  },
  {
    name: 'hangUp',
    run: (client: DeviceClient, callID: string) =>
      client.calls.hangUp({ callID, clientActionID: crypto.randomUUID() }),
  },
  {
    name: 'setDoNotDisturb',
    run: (client: DeviceClient) =>
      client.calls.setDoNotDisturb({ on: true, clientActionID: crypto.randomUUID() }),
  },
])(
  'it refuses calls.$name for a session of the device scope, and the call keeps ringing',
  async (row) => {
    // a session of the device scope exists only while devices are on
    const ctx = await startTestCallsAPI({}, ['devices']);
    const ringing = await seedRingingCall(ctx.calls.context);
    const code = await createEnrolmentCode(ctx.context, 'device');

    const screen = await buildTestClient(ctx.url).sessions.enrol({
      clientActionID: crypto.randomUUID(),
      code: code.code,
      deviceName: 'hallway screen',
      tokenDelivery: 'bearer',
    });

    const refused = row.run(buildTestClient(ctx.url, screen.token ?? ''), ringing.callID);

    await Promise.allSettled([refused]);

    const call = await readCall(ctx.writer.db, ringing.callID);

    expect(refused).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(call?.state).toBe('ringing');
  },
);

test('#calls.hangUp declines a ringing call from any signed-in device', async () => {
  const ctx = await setupTest();
  const ringing = await seedRingingCall(ctx.calls.context);

  const declined = await ctx.client.calls.hangUp({
    callID: ringing.callID,
    clientActionID: crypto.randomUUID(),
  });

  expect(declined).toStrictEqual({ callID: ringing.callID, state: 'ended', endedBy: 'declined' });
});

test('#calls.getDoNotDisturb reads off before the setting is made', async () => {
  const ctx = await setupTest();
  const read = await ctx.client.calls.getDoNotDisturb();

  expect(read).toStrictEqual({ on: false });
});

test('#calls.setDoNotDisturb turns the setting on for every device', async () => {
  const ctx = await setupTest();
  const other = await createDeviceSession(ctx.context, 'laptop');

  const set = await ctx.client.calls.setDoNotDisturb({
    on: true,
    clientActionID: crypto.randomUUID(),
  });

  const read = await buildTestClient(ctx.url, other.token).calls.getDoNotDisturb();

  expect([set, read]).toStrictEqual([{ on: true }, { on: true }]);
});

test('#calls.setDoNotDisturb writes one record for a retry of one action ID', async () => {
  const ctx = await setupTest();

  const clientActionID = crypto.randomUUID();

  await ctx.client.calls.setDoNotDisturb({ on: true, clientActionID });
  await ctx.client.calls.setDoNotDisturb({ on: true, clientActionID });

  const found = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['call.do_not_disturb_set'],
  });

  expect(found).toHaveLength(1);
});

test.each([
  {
    name: 'answer',
    run: (client: DeviceClient) =>
      client.calls.answer({ callID: 'c1', clientActionID: crypto.randomUUID() }),
  },
  { name: 'getDoNotDisturb', run: (client: DeviceClient) => client.calls.getDoNotDisturb() },
  {
    name: 'setDoNotDisturb',
    run: (client: DeviceClient) =>
      client.calls.setDoNotDisturb({ on: true, clientActionID: crypto.randomUUID() }),
  },
])('it answers calls.$name with FEATURE_OFF when the server holds no calls module', async (row) => {
  const api = await startTestAPI();
  const owner = await createDeviceSession(api.context, 'phone');

  const refused = row.run(buildTestClient(api.url, owner.token));

  await Promise.allSettled([refused]);

  expect(refused).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'voice' } });
});
