import { expect, onTestFinished, test } from 'bun:test';
import { createTestClient } from '@heynixie/server/test-utils';
import type { ScriptedModelRequest } from '@heynixie/testing';
import {
  buildFakeMicrophoneScript,
  buildLoopbackPeerScript,
  clickPageButton,
  setupBrowserPush,
  setupSignedInBrowser,
  waitForPage,
} from '@heynixie/web/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { isConversationTurn } from '../src/test-utils/is-conversation-turn';
import { isRingTurn } from '../src/test-utils/is-ring-turn';
import { startWebJourney } from '../src/test-utils/start-web-journey';

type ScriptedBody = NonNullable<ScriptedModelRequest['body']>;

async function setupTest(answer: 'allow' | 'block' = 'allow') {
  const journey = await startWebJourney({
    voicePricePerMinute: 0.05,
    headScript: `${buildFakeMicrophoneScript({ answer })}\n${buildLoopbackPeerScript()}`,
    isPushOn: true,

    // memory writes apply at once under the starter rules, so this rule holds each one as a card
    extraRulesText: [
      'ask-memory-writes:',
      '  outcome: ask',
      '  tools: [memory.remember]',
      '  note: A memory write waits for your approval.',
    ].join('\n'),
  });

  const api = await createTestClient(journey.server);

  await setupSignedInBrowser(journey.view, { appURL: journey.appURL, token: api.token });

  // The conversation wakes on the call's records, each time with a turn of its own. Only the replies
  // a test queues for the turn that rings answer that turn.
  journey.nixie.model.addReplies(
    ...Array.from({ length: 8 }, () => ({
      text: 'Noted.',
      when: (body: ScriptedBody) => isConversationTurn(body) && !isRingTurn(body),
    })),
  );

  return {
    ...journey,
    api,

    // the browser's notices, which only the test that rings the browser turns on
    setupPush: () => setupBrowserPush(journey.view, journey.appURL),
    isCallTurn: (body: ScriptedBody) => !isConversationTurn(body) && (body.tools?.length ?? 0) > 0,
    startCall: async () => {
      await journey.view.navigate(`${journey.appURL}/call`);

      await waitForPage(
        journey.view,
        'document.querySelector(\'button[name="start-call"]:not([disabled])\') !== null',
      );

      await journey.view.click('button[name="start-call"]');
    },

    // A second device of the same user, on its own page of its own host name, because the browser's
    // views share one cookie jar per host. Its observer is in place before the page loads.
    openSecondDevice: async () => {
      const code = await api.client.sessions.issueCode({
        clientActionID: crypto.randomUUID(),
        scope: 'full',
      });

      const second = await api.signedOut.sessions.enrol({
        clientActionID: crypto.randomUUID(),
        code: code.code,
        deviceName: 'tablet',
        tokenDelivery: 'bearer',
      });

      const otherURL = new URL(journey.appURL);

      otherURL.hostname = 'localhost';

      const other = new Bun.WebView({ backend: 'chrome' });

      onTestFinished(() => {
        other.close();
      });

      await other.navigate('about:blank');

      await setupSignedInBrowser(other, { appURL: otherURL.origin, token: second.token ?? '' });

      await other.navigate(`${otherURL.origin}/call`);

      await waitForPage(
        other,
        'document.querySelector(\'button[name="start-call"]:not([disabled])\') !== null',
      );

      return other;
    },
    waitForConnected: () =>
      waitForPage(
        journey.view,
        "document.querySelector('[role=status]')?.textContent === 'Connected'",
        8000,
      ),
  };
}

test('it starts a call from the call screen, connects it over WebRTC with echo cancellation on, and hangs it up as the user', async () => {
  const ctx = await setupTest();

  await ctx.startCall();
  await ctx.waitForConnected();

  const requests: unknown = await ctx.view.evaluate('window.microphoneRequests');
  const speech = await ctx.server.request('readSpeechCalls', null);

  const speechMethods = z
    .array(z.object({ method: z.string() }))
    .parse(speech)
    .map((call) => call.method);

  await ctx.view.click('button[name="hang-up"]');

  await waitForPage(ctx.view, "document.body.innerText.includes('You hung up.')");

  const ended = await ctx.nixie.waitForRecord((record) => record.kind === 'call.ended');

  expect({
    requests,
    speechMethods,
    endedBy: ended.payload['endedBy'],
  }).toStrictEqual({
    requests: [
      '{"audio":{"echoCancellation":true,"noiseSuppression":true,"autoGainControl":true}}',
    ],
    speechMethods: ['open'],
    endedBy: 'you',
  });
});

test('it answers a ringing call from the link of its ring, and connects it on the answering device', async () => {
  const ctx = await setupTest();
  const rung = await ctx.server.request('ringHarnessCall', null);

  const callID = z.string().parse(rung);

  await ctx.view.navigate(`${ctx.appURL}/call?ring=${callID}`);

  await waitForPage(
    ctx.view,
    'document.querySelector(\'button[name="answer-call"]:not([disabled])\') !== null',
  );

  const startButtons: unknown = await ctx.view.evaluate(
    'document.querySelectorAll(\'button[name="start-call"]\').length',
  );

  await ctx.view.click('button[name="answer-call"]');
  await ctx.waitForConnected();

  const answered = await ctx.nixie.waitForRecord((record) => record.kind === 'call.answered');
  const listed = await ctx.api.client.sessions.list();
  const view = await ctx.api.client.calls.get({ callID });

  expect({
    startButtons,
    state: view.state,
    answeredCall: answered.payload['callID'],
    isAnsweredByThisDevice:
      answered.payload['carryingSession'] ===
      listed.sessions.find((session) => session.current)?.sessionID,
  }).toStrictEqual({
    startButtons: 0,
    state: 'live',
    answeredCall: callID,
    isAnsweredByThisDevice: true,
  });
});

test('it rings a browser that turned notices on through call.ring, and a tap on the notice it shows opens the answer screen, which connects the call', async () => {
  const ctx = await setupTest();
  const browserPush = await ctx.setupPush();

  await ctx.view.navigate(`${ctx.appURL}/notices`);
  await browserPush.stubPushService();

  await clickPageButton(ctx.view, 'Turn on notices');

  await waitForPage(
    ctx.view,
    "document.body.innerText.includes('Notices are on for this browser.')",
  );

  ctx.nixie.model.addReplies(
    {
      toolUse: {
        name: 'mcp__nixie__call_ring',
        input: { reason: 'The parcel is out for delivery and needs a signature.' },
      },
      when: isRingTurn,
    },
    { text: 'I am ringing you now.', when: isRingTurn },
  );

  await ctx.api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    images: [],
    spans: [],
    text: 'Ring me when the parcel is out for delivery.',
    thread: 'conversation',
  });

  const pushesSchema = z.array(
    z.strictObject({ sentence: z.string(), link: z.string(), payload: z.unknown() }),
  );

  // the push goes out after the ring's records commit
  const pushes = await waitFor(
    async () => {
      const read = await ctx.server.request('readHarnessPushes', null);

      const sent = pushesSchema.parse(read);

      invariant(sent.length > 0, 'the ring sent no push yet');

      return sent;
    },
    { timeoutMs: 8000 },
  );

  const [push] = pushes;

  invariant(push !== undefined, 'the ring sent a push');

  const callID = new URL(push.link).searchParams.get('ring') ?? '';

  // the bytes the server's push carries, which the push service hands the browser's worker
  await browserPush.deliverPush(push.payload);

  await waitFor(
    async () => {
      const notices = await browserPush.readNotices();

      invariant(
        typeof notices === 'string' && notices.includes(push.link),
        'the browser shows no ring yet',
      );
    },
    { timeoutMs: 8000 },
  );

  await browserPush.tapNotice(push.link);

  await waitForPage(ctx.view, `location.href === ${JSON.stringify(push.link)}`);

  await waitForPage(
    ctx.view,
    'document.querySelector(\'button[name="answer-call"]:not([disabled])\') !== null',
  );

  await ctx.view.click('button[name="answer-call"]');
  await ctx.waitForConnected();

  const view = await ctx.api.client.calls.get({ callID });

  expect({
    pushes: pushes.map((sent) => sent.sentence),
    link: push.link,
    state: view.state,
  }).toStrictEqual({
    pushes: ['ring'],
    link: `${ctx.appURL}/call?ring=${callID}`,
    state: 'live',
  });
});

test('it declines a ringing call from the answer screen, and stops ringing on a second device', async () => {
  const ctx = await setupTest();
  const rung = await ctx.server.request('ringHarnessCall', null);

  const callID = z.string().parse(rung);

  const other = await ctx.openSecondDevice();

  // the router client-side navigates, so the second device keeps its session
  await other.evaluate(
    `window.__TSR_ROUTER__.navigate({ to: '/call', search: { ring: '${callID}' } })`,
  );

  await waitForPage(other, 'document.querySelector(\'button[name="answer-call"]\') !== null');

  await ctx.view.navigate(`${ctx.appURL}/call?ring=${callID}`);

  await waitForPage(
    ctx.view,
    'document.querySelector(\'button[name="decline-call"]:not([disabled])\') !== null',
  );

  await ctx.view.click('button[name="decline-call"]');

  await waitForPage(ctx.view, "document.body.innerText.includes('You declined the call.')");

  // the second device hears the end over its live stream, with no click
  await waitForPage(
    other,
    "document.querySelector('button[name=\"answer-call\"]') === null && document.body.innerText.includes('The call was declined.')",
    8000,
  );

  const ended = await ctx.nixie.waitForRecord((record) => record.kind === 'call.ended');
  const requests: unknown = await ctx.view.evaluate('window.microphoneRequests');

  expect({ endedBy: ended.payload['endedBy'], requests }).toStrictEqual({
    endedBy: 'declined',
    requests: [],
  });
});

test('it keeps do not disturb on across a reload of the call screen', async () => {
  const ctx = await setupTest();

  await ctx.view.navigate(`${ctx.appURL}/call`);

  await waitForPage(
    ctx.view,
    'document.querySelector(\'input[name="do-not-disturb"]:not([disabled])\') !== null',
  );

  await ctx.view.click('input[name="do-not-disturb"]');
  await ctx.nixie.waitForRecord((record) => record.kind === 'call.do_not_disturb_set');
  await ctx.view.navigate(`${ctx.appURL}/call`);

  await waitForPage(ctx.view, 'document.querySelector(\'input[name="do-not-disturb"]\') !== null');

  const isOn: unknown = await ctx.view.evaluate(
    'document.querySelector(\'input[name="do-not-disturb"]\').checked',
  );

  expect(isOn).toBe(true);
});

test('it tells a user who blocked the microphone how to allow it, and starts no call', async () => {
  const ctx = await setupTest('block');

  await ctx.startCall();

  await waitForPage(ctx.view, "document.body.innerText.includes('Allow it for this site')");

  const records = await ctx.nixie.readRecords();

  expect(records.filter((record) => record.kind === 'call.started')).toHaveLength(0);
});

test('it keeps the call live across a route change, shows the call bar on each route, and goes back to the call from it', async () => {
  const ctx = await setupTest();

  await ctx.startCall();
  await ctx.waitForConnected();

  // a click on a link changes the route in the page, which a new page load would not
  await ctx.view.evaluate('document.querySelector(\'nav a[href="/tasks"]\').click()');

  await waitForPage(
    ctx.view,
    'document.querySelector(\'[aria-label="Call in progress"]\') !== null',
    8000,
  );

  await ctx.view.click('[aria-label="Call in progress"] a');

  await waitForPage(
    ctx.view,
    'document.querySelector(\'[aria-label="Call in progress"]\') === null',
  );

  const status: unknown = await ctx.view.evaluate(
    "document.querySelector('[role=status]').textContent",
  );

  const records = await ctx.nixie.readRecords();

  expect([status, records.filter((record) => record.kind === 'call.ended')]).toStrictEqual([
    'Connected',
    [],
  ]);
});

test('it shows the card of a proposal made during the call on the carrying device only, and routes it to that device alone', async () => {
  const ctx = await setupTest();

  // the memory write cites an event, which log.read can open
  void ctx.server.request('sendMessage', { thread: 'conversation', text: 'I keep bees.' });

  const cited = await ctx.nixie.waitForRecord((record) => record.kind === 'owner_message');

  ctx.nixie.model.addReplies(
    {
      toolUse: {
        name: 'mcp__nixie__memory_remember',
        input: {
          text: 'The user keeps bees on the allotment.',
          gist: 'keeps bees',
          topic: 'allotment',
          eventIDs: [String(cited.sequence)],
        },
      },
      when: (body) => ctx.isCallTurn(body),
    },
    { text: 'I will ask you before I remember that.', when: (body) => ctx.isCallTurn(body) },
  );

  await ctx.startCall();
  await ctx.waitForConnected();
  await ctx.openSecondDevice();

  await ctx.server.request('emitSpeech', {
    sessionID: 'fake-session-1',
    event: { kind: 'hand_off', handOffID: 'h1', request: 'remember my bees' },
  });

  await waitForPage(
    ctx.view,
    "document.querySelector('[aria-label=\"Proposals from this call\"]')?.innerText.includes('The user keeps bees on the allotment.') === true",
    8000,
  );

  const started = await ctx.nixie.waitForRecord((record) => record.kind === 'call.started');
  const listed = await ctx.api.client.sessions.list();

  const carrying = listed.sessions.find((session) => session.current);

  invariant(
    listed.sessions.some((session) => session.deviceName === 'tablet'),
    'the second device is a listed session',
  );

  const records = await ctx.nixie.readRecords();

  // the card reaches the carrying device through the call's own thread, which the client reads by
  // `started.thread`, so no other device needs naming
  expect({
    carryingSession: started.payload['carryingSession'] === carrying?.sessionID,
    proposalOnCallThread: records.some(
      (record) =>
        record.thread === started.payload['taskID'] && record.kind === 'policy.action_proposed',
    ),
  }).toStrictEqual({
    carryingSession: true,
    proposalOnCallThread: true,
  });
});

test('it keeps the call live on the device route, which has no app shell, and shows the call bar there', async () => {
  const ctx = await setupTest();

  await ctx.startCall();
  await ctx.waitForConnected();

  // the router client-side navigates, which a new page load would not
  await ctx.view.evaluate("window.__TSR_ROUTER__.navigate({ to: '/device' })");

  await waitForPage(
    ctx.view,
    "location.pathname === '/device' && document.querySelector('[aria-label=\"Call in progress\"]') !== null",
    8000,
  );

  const recordsBefore = await ctx.nixie.readRecords();

  // The device route holds no page stream, so only the call's own stream can tell this page that
  // another client ended the call.
  const started = await ctx.nixie.waitForRecord((record) => record.kind === 'call.started');

  await ctx.api.client.calls.hangUp({
    callID: z.string().parse(started.payload['callID']),
    clientActionID: crypto.randomUUID(),
  });

  await waitForPage(
    ctx.view,
    "location.pathname === '/device' && document.querySelector('[aria-label=\"Call in progress\"]') === null",
    8000,
  );

  await ctx.view.evaluate("window.__TSR_ROUTER__.navigate({ to: '/call' })");

  await waitForPage(ctx.view, "document.body.innerText.includes('You hung up.')", 8000);

  expect(recordsBefore.filter((record) => record.kind === 'call.ended')).toStrictEqual([]);
});

test('it keeps the call live on the device view, whose size leaves room for the call bar, and ends it when another client hangs up', async () => {
  const ctx = await setupTest();

  await ctx.startCall();
  await ctx.waitForConnected();

  // the router client-side navigates, which a new page load would not
  await ctx.view.evaluate("window.__TSR_ROUTER__.navigate({ to: '/device-view' })");

  await waitForPage(
    ctx.view,
    'document.querySelector(\'[aria-label="Call in progress"]\') !== null && document.querySelector(\'[aria-label="Device view"]\') !== null',
    8000,
  );

  await waitForPage(
    ctx.view,
    'Math.round(document.querySelector(\'[aria-label="Device view"]\').getBoundingClientRect().bottom) === innerHeight',
    8000,
  );

  const requests: unknown = await ctx.view.evaluate('window.microphoneRequests');
  const started = await ctx.nixie.waitForRecord((record) => record.kind === 'call.started');

  await ctx.api.client.calls.hangUp({
    callID: z.string().parse(started.payload['callID']),
    clientActionID: crypto.randomUUID(),
  });

  await waitForPage(
    ctx.view,
    'document.querySelector(\'[aria-label="Call in progress"]\') === null',
    8000,
  );

  expect(requests).toStrictEqual([
    '{"audio":{"echoCancellation":true,"noiseSuppression":true,"autoGainControl":true}}',
  ]);
});

test('it reconnects the call with an ICE-restart offer and a fresh connect within 30 s after a server restart', async () => {
  const ctx = await setupTest();

  await ctx.startCall();
  await ctx.waitForConnected();
  await ctx.server.kill();

  const restartedAtMs = performance.now();

  await ctx.startServer();
  await ctx.nixie.waitForRecord((record) => record.kind === 'call.reconnected');

  await waitForPage(
    ctx.view,
    "document.querySelector('[role=status]')?.textContent === 'Connected'",
    30_000,
  );

  const reconnectedInMs = performance.now() - restartedAtMs;

  const records = await ctx.nixie.readRecords();

  expect({
    isWithinLimit: reconnectedInMs < 30_000,
    reconnected: records
      .filter((record) => record.kind === 'call.reconnected')
      .map((record) => record.payload['cause']),
    ended: records.filter((record) => record.kind === 'call.ended'),
  }).toStrictEqual({ isWithinLimit: true, reconnected: ['restart'], ended: [] });
});
