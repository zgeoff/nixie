import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { buildStubMicrophone } from '../../../system/test-utils/build-stub-microphone.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { buildStubSockets } from '../../../system/test-utils/build-stub-sockets.ts';
import { buildStubTimer } from '../../../system/test-utils/build-stub-timer.ts';
import { buildStubCallBrowser } from '../test-utils/build-stub-call-browser.ts';
import { createCallSession } from './create-call-session.ts';

function setupTest() {
  const stub = buildStubNixie({
    'calls.start': { callID: 'call-1', threadID: 'calls/call-1', parentThreadID: 'garden' },
    'calls.answer': { callID: 'call-7', threadID: 'calls/call-7', parentThreadID: 'garden' },
    'calls.hang-up': { endedBy: 'you' },
  });

  const timer = buildStubTimer();
  const sockets = buildStubSockets<'calls.listen'>();
  const waiting = { bytes: 0 };
  const sound = buildStubCallBrowser();
  const microphone = buildStubMicrophone({ permission: 'prompt', answer: 'allow' });

  const signedIn = new AbortController();

  const page = { isGone: false };

  const session = createCallSession({
    nixie: {
      ...stub.nixie,
      now: () => 5000 + timer.now(),
      startTimer: (onTimeout, delayMs) =>
        timer.startTimer(() => {
          if (!page.isGone) {
            onTimeout();
          }
        }, delayMs),
      startLastingTimer: timer.startTimer,
      sessionSignal: signedIn.signal,
      openSocket: (operation, input) =>
        Object.defineProperty(sockets.openSocket(operation, input), 'bufferedAmount', {
          get: () => waiting.bytes,
        }),
    },
    microphone: microphone.microphone,
    browser: sound.browser,
    tabID: 'tab-of-the-test',
  });

  return {
    stub,
    timer,
    sockets,
    waiting,
    sound,
    microphone,
    session,
    signOut: () => {
      signedIn.abort();
    },

    // takes the page down as a lock does, while the call goes on
    lockPage: () => {
      page.isGone = true;
    },
    readPhase: () => session.readSnapshot().phase,
    readHangUps: () => stub.calls.filter((call) => call.operation === 'calls.hang-up').length,
  };
}

test('#start asks for the microphone, starts the call, opens its sound and goes live', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  const phaseBefore = ctx.readPhase();
  const [socket] = ctx.sockets.opened;

  socket?.accept({ callID: 'call-1' });
  socket?.push('ready');

  expect({
    phaseBefore,
    snapshot: ctx.session.readSnapshot(),
    started: ctx.stub.calls[0]?.input,
    opened: { operation: socket?.operation, input: socket?.input },
    heard: ctx.sound.audios[0]?.heard,
    asked: ctx.microphone.readRequests(),
  }).toStrictEqual({
    phaseBefore: 'connecting',
    snapshot: {
      phase: 'live',
      callID: 'call-1',
      threadID: 'calls/call-1',
      parentThreadID: 'garden',
      agentID: 'agent-fern',
      isMuted: false,
      isUnstable: false,
      isMissed: false,
      startedAtMs: 5000,
      endedBy: null,
      refusal: null,
      hasHangUpFailed: false,
      log: {
        record: expect.toBeFunction(),
        mark: expect.toBeFunction(),
        readMarkCount: expect.toBeFunction(),
        write: expect.toBeFunction(),
      },
    },
    started: { tabID: 'tab-of-the-test', threadID: 'garden', agentID: 'agent-fern' },
    opened: {
      operation: 'calls.listen',
      input: { callID: 'call-1', tabID: 'tab-of-the-test' },
    },
    heard: ['ready'],
    asked: [{ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false } }],
  });
});

test('#answer answers the ringing call, and starts none', async () => {
  const ctx = setupTest();

  await ctx.session.answer('call-7', 'garden', 'agent-orchid');

  expect({
    callID: ctx.session.readSnapshot().callID,
    agentID: ctx.session.readSnapshot().agentID,
    calls: ctx.stub.calls.map((call) => [call.operation, call.input]),
  }).toStrictEqual({
    callID: 'call-7',
    agentID: 'agent-orchid',
    calls: [['calls.answer', { callID: 'call-7', tabID: 'tab-of-the-test' }]],
  });
});

test('#start plays a tone from the press until the call connects', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('calls.start');
  const starting = ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });
  const atPress = ctx.sound.isTonePlaying();

  gate.resolve();

  await starting;

  expect({ atPress, connecting: ctx.sound.isTonePlaying() }).toStrictEqual({
    atPress: true,
    connecting: false,
  });
});

test('#start starts no call without a microphone', async () => {
  const ctx = setupTest();

  ctx.microphone.setPermission('denied');

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  expect({
    phase: ctx.readPhase(),
    refusal: ctx.session.readSnapshot().refusal,
    calls: ctx.stub.calls,
    isTonePlaying: ctx.sound.isTonePlaying(),
  }).toStrictEqual({
    phase: 'refused',
    refusal:
      'nixie cannot use the microphone. Allow it for this site in the browser settings, then try again.',
    calls: [],
    isTonePlaying: false,
  });
});

test('#answer lets go of the microphone when the ring is over, and hangs nothing up', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('calls.answer', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'ring-over' },
  });

  await ctx.session.answer('call-7', 'garden', null);

  expect({
    phase: ctx.readPhase(),
    refusal: ctx.session.readSnapshot().refusal,
    track: ctx.microphone.readTracks()[0]?.readyState,
    hangUps: ctx.readHangUps(),
  }).toStrictEqual({
    phase: 'refused',
    refusal: 'This call is no longer ringing. Another device answered it, or it ended.',
    track: 'ended',
    hangUps: 0,
  });
});

test('#start ends a call whose sound does not open here', async () => {
  const ctx = setupTest();

  ctx.sound.breakAudio();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  expect({
    phase: ctx.readPhase(),
    refusal: ctx.session.readSnapshot().refusal,
    hangUps: ctx.readHangUps(),
    track: ctx.microphone.readTracks()[0]?.readyState,
  }).toStrictEqual({
    phase: 'refused',
    refusal: 'The call did not start. Try again.',
    hangUps: 1,
    track: 'ended',
  });
});

test('it passes sound both ways, and the signals of the playback to nixie', async () => {
  const ctx = setupTest();

  const frame = new Int16Array([4, 5]).buffer;
  const reply = new Int16Array([6, 7]).buffer;

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  const [socket] = ctx.sockets.opened;
  const [audio] = ctx.sound.audios;

  socket?.accept({ callID: 'call-1' });
  socket?.push('ready');
  socket?.push('response:3');
  socket?.push(reply);
  audio?.onFrame(frame);
  audio?.onSignal('drained:3');

  expect({ sent: socket?.sent, played: audio?.played, heard: audio?.heard }).toStrictEqual({
    sent: [new Uint8Array(frame), 'drained:3'],
    played: [reply],
    heard: ['ready', 'response:3'],
  });
});

test('it sends none of the microphone before nixie is ready to hear', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.sound.audios[0]?.onFrame(new ArrayBuffer(960));
  expect(ctx.sockets.opened[0]?.sent).toStrictEqual([]);
});

test('it says that nixie missed what you said until the next reply begins', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  const [socket] = ctx.sockets.opened;

  socket?.accept({ callID: 'call-1' });
  socket?.push('ready');
  socket?.push('retry');
  const missed = ctx.session.readSnapshot().isMissed;

  socket?.push('response:2');

  expect({ missed, after: ctx.session.readSnapshot().isMissed }).toStrictEqual({
    missed: true,
    after: false,
  });
});

test('#toggleMute mutes the sound and unmutes it', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.session.toggleMute();

  const muted = [ctx.sound.audios[0]?.isMuted(), ctx.session.readSnapshot().isMuted];

  ctx.session.toggleMute();

  expect([
    muted,
    [ctx.sound.audios[0]?.isMuted(), ctx.session.readSnapshot().isMuted],
  ]).toStrictEqual([
    [true, true],
    [false, false],
  ]);
});

test('it opens the sound again after a drop, forgets what waited to play and keeps the call time', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[0]?.push('ready');
  ctx.sockets.opened[0]?.drop(1006);
  const waiting = ctx.readPhase();

  ctx.timer.advance(1000);
  ctx.sockets.opened[1]?.accept({ callID: 'call-1' });
  const opened = ctx.readPhase();

  ctx.sockets.opened[1]?.push('ready');

  expect({
    waiting,
    opened,
    phase: ctx.readPhase(),
    startedAtMs: ctx.session.readSnapshot().startedAtMs,
    input: ctx.sockets.opened[1]?.input,
    heard: ctx.sound.audios[0]?.heard,
  }).toStrictEqual({
    waiting: 'reconnecting',
    opened: 'reconnecting',
    phase: 'live',
    startedAtMs: 5000,
    input: { callID: 'call-1', tabID: 'tab-of-the-test' },
    heard: ['ready', 'reset', 'reset', 'ready'],
  });
});

test('it says that the call reconnects while only the speech service is away', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  const [socket] = ctx.sockets.opened;

  socket?.accept({ callID: 'call-1' });
  socket?.push('ready');
  socket?.push('reconnecting');
  const waiting = ctx.readPhase();

  socket?.push('ready');

  expect({ waiting, after: ctx.readPhase(), opened: ctx.sockets.opened.length }).toStrictEqual({
    waiting: 'reconnecting',
    after: 'live',
    opened: 1,
  });
});

test('it gives up 30 seconds after the first drop, however often the connection came and went', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[0]?.push('ready');
  ctx.sockets.opened[0]?.drop(1006);
  ctx.timer.advance(1000);
  ctx.sockets.opened[1]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[1]?.drop(1006);
  ctx.timer.advance(28_999);

  const justBefore = ctx.readPhase();

  ctx.timer.advance(1);

  await waitFor(() => {
    expect(ctx.readHangUps()).toBe(1);
  });

  expect({
    justBefore,
    phase: ctx.readPhase(),
    endedBy: ctx.session.readSnapshot().endedBy,
    isClosed: ctx.sound.audios[0]?.isClosed(),
    track: ctx.microphone.readTracks()[0]?.readyState,
  }).toStrictEqual({
    justBefore: 'reconnecting',
    phase: 'ended',
    endedBy: 'dropped',
    isClosed: true,
    track: 'ended',
  });
});

test('it gives up a call that is not ready within 30 seconds', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.timer.advance(30_000);

  await waitFor(() => {
    expect(ctx.readHangUps()).toBe(1);
  });

  expect({
    phase: ctx.readPhase(),
    endedBy: ctx.session.readSnapshot().endedBy,
  }).toStrictEqual({ phase: 'ended', endedBy: 'dropped' });
});

test('it refuses a call whose sound does not open within 12 seconds, and ends it', async () => {
  const ctx = setupTest();

  ctx.sound.holdAudio();

  const starting = ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  await waitFor(() => {
    expect(ctx.sound.audios).toHaveLength(1);
  });

  ctx.timer.advance(11_999);

  const justBefore = ctx.readPhase();

  ctx.timer.advance(1);

  await starting;

  expect({
    justBefore,
    phase: ctx.readPhase(),
    refusal: ctx.session.readSnapshot().refusal,
    hangUps: ctx.readHangUps(),
    track: ctx.microphone.readTracks()[0]?.readyState,
  }).toStrictEqual({
    justBefore: 'connecting',
    phase: 'refused',
    refusal: 'The call did not start. Try again.',
    hangUps: 1,
    track: 'ended',
  });
});

test('it opens sound and a connection anew when the browser stops the sound during the call', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.session.toggleMute();
  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[0]?.push('ready');
  ctx.sound.audios[0]?.onFailed();
  const meanwhile = ctx.readPhase();

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(2);
  });

  ctx.sockets.opened[1]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[1]?.push('ready');

  expect({
    meanwhile,
    phase: ctx.readPhase(),
    old: [ctx.sound.audios[0]?.isClosed(), ctx.sockets.opened[0]?.isClosed()],
    isMuted: ctx.sound.audios[1]?.isMuted(),
    track: ctx.microphone.readTracks()[0]?.readyState,
    hangUps: ctx.readHangUps(),
  }).toStrictEqual({
    meanwhile: 'reconnecting',
    phase: 'live',
    old: [true, true],
    isMuted: true,
    track: 'live',
    hangUps: 0,
  });
});

test('it gives up a call whose sound does not come back within 30 seconds', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[0]?.push('ready');
  ctx.sound.breakAudio();
  ctx.sound.audios[0]?.onFailed();
  ctx.timer.advance(29_999);

  const justBefore = ctx.readPhase();

  ctx.timer.advance(1);

  await waitFor(() => {
    expect(ctx.readHangUps()).toBe(1);
  });

  expect({
    justBefore,
    phase: ctx.readPhase(),
    endedBy: ctx.session.readSnapshot().endedBy,
  }).toStrictEqual({
    justBefore: 'reconnecting',
    phase: 'ended',
    endedBy: 'dropped',
  });
});

test('it says that the connection is unstable while the microphone waits to go out', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[0]?.push('ready');
  ctx.waiting.bytes = 13_000;
  ctx.sound.audios[0]?.onFrame(new ArrayBuffer(960));
  const slow = ctx.session.readSnapshot().isUnstable;

  ctx.waiting.bytes = 0;
  ctx.sound.audios[0]?.onFrame(new ArrayBuffer(960));

  expect({ slow, after: ctx.session.readSnapshot().isUnstable }).toStrictEqual({
    slow: true,
    after: false,
  });
});

test('it opens another connection once over 48,000 bytes of the microphone wait', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[0]?.push('ready');
  ctx.waiting.bytes = 48_001;
  ctx.sound.audios[0]?.onFrame(new ArrayBuffer(960));

  expect({
    phase: ctx.readPhase(),
    isFirstClosed: ctx.sockets.opened[0]?.isClosed(),
    sent: ctx.sockets.opened[0]?.sent,
    opened: ctx.sockets.opened.length,
  }).toStrictEqual({ phase: 'reconnecting', isFirstClosed: true, sent: [], opened: 2 });
});

test('it says who ended a call that nixie closed', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[0]?.push('ready');
  ctx.sockets.opened[0]?.push('ended:nixie');

  expect({
    phase: ctx.readPhase(),
    endedBy: ctx.session.readSnapshot().endedBy,
    hangUps: ctx.readHangUps(),
    track: ctx.microphone.readTracks()[0]?.readyState,
  }).toStrictEqual({ phase: 'ended', endedBy: 'nixie', hangUps: 0, track: 'ended' });
});

test('it says to check the key once the speech service refused it', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[0]?.push('key-refused');
  ctx.sockets.opened[0]?.push('ended:dropped');

  expect({
    phase: ctx.readPhase(),
    refusal: ctx.session.readSnapshot().refusal,
    track: ctx.microphone.readTracks()[0]?.readyState,
  }).toStrictEqual({
    phase: 'refused',
    refusal: 'The speech service refused nixie. Check its key.',
    track: 'ended',
  });
});

test('it ends the call here when nixie refuses its sound to this tab', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.answer({
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'other-tab' },
  });

  expect({
    phase: ctx.readPhase(),
    opened: ctx.sockets.opened.length,
    pendingTimers: ctx.timer.countPending(),
  }).toStrictEqual({ phase: 'ended', opened: 1, pendingTimers: 0 });
});

test('it ends the call as dropped when a locked browser may not open its sound again', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[0]?.push('ready');
  ctx.sockets.opened[0]?.drop(1006);
  ctx.timer.advance(1000);
  ctx.sockets.opened[1]?.drop(4423);

  await waitFor(() => {
    expect(ctx.readHangUps()).toBe(1);
  });

  expect({
    phase: ctx.readPhase(),
    endedBy: ctx.session.readSnapshot().endedBy,
  }).toStrictEqual({ phase: 'ended', endedBy: 'dropped' });
});

test('#hangUp ends the call as you, and stops the microphone, the sound and the connection', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });
  await ctx.session.hangUp();

  expect({
    phase: ctx.readPhase(),
    endedBy: ctx.session.readSnapshot().endedBy,
    hangUps: ctx.readHangUps(),
    isSocketClosed: ctx.sockets.opened[0]?.isClosed(),
    isSoundClosed: ctx.sound.audios[0]?.isClosed(),
    track: ctx.microphone.readTracks()[0]?.readyState,
    pendingTimers: ctx.timer.countPending(),
  }).toStrictEqual({
    phase: 'ended',
    endedBy: 'you',
    hangUps: 1,
    isSocketClosed: true,
    isSoundClosed: true,
    track: 'ended',
    pendingTimers: 0,
  });
});

test('#hangUp keeps the reason of a call that nixie ended first', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.hang-up', { endedBy: 'nixie' });

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });
  await ctx.session.hangUp();

  expect(ctx.session.readSnapshot().endedBy).toBe('nixie');
});

test('#hangUp sends one request when you press twice', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  const gate = ctx.stub.hold('calls.hang-up');
  const first = ctx.session.hangUp();
  const second = ctx.session.hangUp();

  gate.resolve();

  await Promise.all([first, second]);

  expect(ctx.readHangUps()).toBe(1);
});

test('#hangUp that fails stops the microphone, says so and lets you try again', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('calls.hang-up', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });
  await ctx.session.hangUp();

  const failed = {
    phase: ctx.readPhase(),
    hasHangUpFailed: ctx.session.readSnapshot().hasHangUpFailed,
    track: ctx.microphone.readTracks()[0]?.readyState,
  };

  ctx.stub.updateValue('calls.hang-up', { endedBy: 'you' });

  await ctx.session.hangUp();

  expect({ failed, phase: ctx.readPhase() }).toStrictEqual({
    failed: { phase: 'ending', hasHangUpFailed: true, track: 'ended' },
    phase: 'ended',
  });
});

test('#hangUp sends a lost request again behind a lock, and ends the call', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.lockPage();

  const gate = ctx.stub.hold('calls.hang-up');
  const hangingUp = ctx.session.hangUp();

  await waitFor(() => {
    expect(ctx.readHangUps()).toBe(1);
  });

  ctx.stub.release('calls.hang-up');
  gate.reject(new TypeError('Failed to fetch'));

  await waitFor(() => {
    expect(ctx.timer.countPending()).toBe(2);
  });

  ctx.timer.advance(1000);

  await hangingUp;

  expect({ phase: ctx.readPhase(), hangUps: ctx.readHangUps() }).toStrictEqual({
    phase: 'ended',
    hangUps: 2,
  });
});

test('#hangUp offers another try behind a lock once nixie gave no answer for a minute', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.lockPage();
  ctx.stub.hold('calls.hang-up');

  const hangingUp = ctx.session.hangUp();

  ctx.timer.advance(60_000);

  await hangingUp;

  expect({
    phase: ctx.readPhase(),
    hasHangUpFailed: ctx.session.readSnapshot().hasHangUpFailed,
  }).toStrictEqual({ phase: 'ending', hasHangUpFailed: true });
});

test('#hangUp sends nothing again once you signed out', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  const gate = ctx.stub.hold('calls.hang-up');

  void ctx.session.hangUp();

  await waitFor(() => {
    expect(ctx.readHangUps()).toBe(1);
  });

  gate.reject(new TypeError('Failed to fetch'));

  await waitFor(() => {
    expect(ctx.timer.countPending()).toBe(2);
  });

  ctx.signOut();
  ctx.timer.advance(60_000);

  expect(ctx.readHangUps()).toBe(1);
});

test('#hangUp while the call starts stops the microphone, and ends the call that then opens', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('calls.start');
  const starting = ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  await waitFor(() => {
    expect(ctx.readPhase()).toBe('starting');
  });

  await ctx.session.hangUp();

  const atOnce = { phase: ctx.readPhase(), track: ctx.microphone.readTracks()[0]?.readyState };

  gate.resolve();

  await starting;

  expect({
    atOnce,
    phase: ctx.readPhase(),
    hangUps: ctx.readHangUps(),
    opened: ctx.sockets.opened.length,
  }).toStrictEqual({
    atOnce: { phase: 'idle', track: 'ended' },
    phase: 'idle',
    hangUps: 1,
    opened: 0,
  });
});

test('#hangUp while the sound opens closes that sound, and opens no connection', async () => {
  const ctx = setupTest();
  const gate = ctx.sound.holdAudio();
  const starting = ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  await waitFor(() => {
    expect(ctx.sound.audios).toHaveLength(1);
  });

  await ctx.session.hangUp();

  gate.resolve(undefined);

  await starting;

  expect({
    phase: ctx.readPhase(),
    isClosed: ctx.sound.audios[0]?.isClosed(),
    connections: ctx.sockets.opened,
  }).toStrictEqual({ phase: 'ended', isClosed: true, connections: [] });
});

test('#hangUp while the call reconnects opens no other connection', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[0]?.push('ready');
  ctx.sockets.opened[0]?.drop(1006);

  await ctx.session.hangUp();

  ctx.timer.advance(60_000);

  expect([ctx.readPhase(), ctx.sockets.opened.length]).toStrictEqual(['ended', 1]);
});

test('it keeps a call that became ready past the 30 seconds that a call may take to connect', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[0]?.push('ready');
  ctx.timer.advance(60_000);

  expect(ctx.readPhase()).toBe('live');
});

test('#start opens a new call after an answer that came too late', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('calls.answer', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'over' },
  });

  await ctx.session.answer('call-7', 'garden', null);

  ctx.session.dismiss();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  expect(ctx.session.readSnapshot()).toMatchObject({ phase: 'connecting', callID: 'call-1' });
});

test('#dismiss forgets a call that ended, and never one that goes on', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.session.dismiss();

  const goingOn = ctx.readPhase();

  await ctx.session.hangUp();

  ctx.session.dismiss();

  expect({
    goingOn,
    after: ctx.readPhase(),
    agentID: ctx.session.readSnapshot().agentID,
  }).toStrictEqual({
    goingOn: 'connecting',
    after: 'idle',
    agentID: null,
  });
});

test('it stops the microphone, the sound and the connection of a live call once you sign out', async () => {
  const ctx = setupTest();

  await ctx.session.start({ threadID: 'garden', agentID: 'agent-fern' });

  ctx.sockets.opened[0]?.accept({ callID: 'call-1' });
  ctx.sockets.opened[0]?.push('ready');
  const phaseBefore = ctx.readPhase();

  ctx.signOut();

  expect({
    phaseBefore,
    phase: ctx.readPhase(),
    isSocketClosed: ctx.sockets.opened[0]?.isClosed(),
    isSoundClosed: ctx.sound.audios[0]?.isClosed(),
    track: ctx.microphone.readTracks()[0]?.readyState,
  }).toStrictEqual({
    phaseBefore: 'live',
    phase: 'ended',
    isSocketClosed: true,
    isSoundClosed: true,
    track: 'ended',
  });
});
