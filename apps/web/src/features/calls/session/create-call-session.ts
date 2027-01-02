import { match } from 'ts-pattern';
import { readDone } from '../../../system/act/read-done.ts';
import { runPress } from '../../../system/act/run-press.ts';
import { startConnection } from '../../../system/connections/start-connection.ts';
import type { Connection } from '../../../system/connections/start-connection.ts';
import type { ConnectionChange, ConnectionEnd } from '../../../system/connections/types.ts';
import type { Microphone, MicrophoneStream } from '../../../system/microphone/types.ts';
import type { NixieClient } from '../../../system/types.ts';
import type { CallAudio, CallBrowser, CallEnd, CallSnapshot } from '../types.ts';
import { createCallLog } from './create-call-log.ts';
import { describeStartError } from './describe-start-error.ts';
import { pickMicrophoneRefusal } from './pick-microphone-refusal.ts';

// The thread to call, and the agent to ring there.
interface CallTarget {
  readonly threadID: string;
  readonly agentID: string;
}

export interface CallSession {
  readonly subscribe: (onChange: () => void) => () => void;
  readonly readSnapshot: () => CallSnapshot;
  readonly start: (target: CallTarget) => Promise<void>;

  // Answers a ring of the thread with that ID.
  readonly answer: (callID: string, threadID: string, agentID: string | null) => Promise<void>;

  // Starts the refused call again, or answers the same ring again.
  readonly retry: () => Promise<void>;

  readonly hangUp: () => Promise<void>;
  readonly toggleMute: () => void;

  // Forgets a call that ended or did not start, so the page offers a new one.
  readonly dismiss: () => void;
}

export interface CallSessionOptions {
  readonly nixie: NixieClient;
  readonly microphone: Microphone;
  readonly browser: CallBrowser;
  readonly tabID: string;
}

interface Opened {
  readonly callID: string;
  readonly threadID: string;
  readonly parentThreadID: string;
}

// How long a call may take to connect, or to come back.
const CONNECT_LIMIT_MS = 30_000;

// How long the browser's sound may take to open, and how soon the call tries again after it failed.
const SOUND_LIMIT_MS = 12_000;
const REOPEN_EVERY_MS = 2000;

// With more of the microphone than this waiting, nixie hears you late, so the page says so. With the
// most, the connection is as good as gone, and the call opens another.
const UNSTABLE_BYTES = 12_000;
const MOST_WAITING_BYTES = 48_000;

const IDLE: CallSnapshot = {
  phase: 'idle',
  callID: null,
  threadID: null,
  parentThreadID: null,
  agentID: null,
  isMuted: false,
  isUnstable: false,
  isMissed: false,
  startedAtMs: null,
  endedBy: null,
  refusal: null,
  hasHangUpFailed: false,
  log: null,
};

const CALL_ENDS = [
  'you',
  'nixie',
  'missed',
  'declined',
  'dropped',
] as const satisfies readonly CallEnd[];

// One call of this tab: its microphone, its sound, its connection to nixie and its state.
export function createCallSession(options: CallSessionOptions): CallSession {
  const listeners = new Set<() => void>();

  const nixie = options.nixie;
  const lastingNixie = buildLastingNixie(nixie);
  const state: { snapshot: CallSnapshot } = { snapshot: IDLE };

  // Another object for each call, so an answer that comes after its end finds that the call is over.
  let parts = buildParts();

  // the last start or answer, for another try
  const last: { run: (() => Promise<void>) | null } = { run: null };

  const change = (patch: Partial<CallSnapshot>): void => {
    state.snapshot = { ...state.snapshot, ...patch };

    for (const listener of listeners) {
      listener();
    }
  };

  const release = (): void => {
    const old = parts;

    parts = buildParts();

    old.stopTone();
    old.stopDeadline?.();
    old.connection?.close();
    old.audio?.close();
    stopTracks(old.stream);
  };

  const finish = (endedBy: CallEnd | null): void => {
    state.snapshot.log?.record('ended');
    release();
    change({ phase: 'ended', endedBy, isUnstable: false, isMissed: false });
  };

  // A call that this tab gives up is over here at once, and nixie hears of it, so the call goes on
  // nowhere.
  const giveUp = (): void => {
    const callID = state.snapshot.callID;

    finish('dropped');

    if (callID !== null) {
      void hangUpQuietly(lastingNixie, callID);
    }
  };

  const startDeadline = (): void => {
    parts.stopDeadline ??= nixie.startLastingTimer(giveUp, CONNECT_LIMIT_MS);
  };

  const noteReady = (): void => {
    parts.stopDeadline?.();
    parts.stopDeadline = null;

    // Another speech session counts its replies anew, and what waits to play is of the one before.
    if (parts.hasBeenReady) {
      parts.audio?.reset();
    }

    parts.hasBeenReady = true;
    parts.audio?.signal('ready');

    change({
      phase: 'live',
      isMissed: false,
      startedAtMs: state.snapshot.startedAtMs ?? nixie.now(),
    });
  };

  const takeSignal = (signal: string): void => {
    const event = signal.replace(/:\d+$/u, '');
    const endedBy = CALL_ENDS.find((end) => signal === `ended:${end}`);

    state.snapshot.log?.record(event);

    if (endedBy !== undefined) {
      finish(endedBy);
    } else if (signal === 'key-refused') {
      refuse('The speech service refused nixie. Check its key.');
    } else if (signal === 'ready') {
      noteReady();
    } else if (signal === 'reconnecting') {
      noteDrop();
    } else if (event.startsWith('retry')) {
      change({ isMissed: true });
    } else {
      if (event === 'response') {
        change({ isMissed: false });
      }

      parts.audio?.signal(signal);
    }
  };

  const takeEnd = (end: ConnectionEnd<'calls.listen'>): void => {
    match(end)
      .with({ kind: 'finished' }, { kind: 'refused' }, { kind: 'signed-out' }, () => {
        finish(null);
      })
      .with({ kind: 'failed' }, { kind: 'locked' }, giveUp)
      .exhaustive();
  };

  const takeChange = (news: ConnectionChange<'calls.listen'>): void => {
    match(news)
      .with({ kind: 'open' }, () => {})
      .with({ kind: 'waiting' }, noteDrop)
      .with({ kind: 'ended' }, (ended) => {
        takeEnd(ended.end);
      })
      .exhaustive();
  };

  const noteDrop = (): void => {
    parts.audio?.reset();
    startDeadline();

    if (parts.hasBeenReady) {
      change({ phase: 'reconnecting', isUnstable: false });
    }
  };

  const connect = (callID: string): void => {
    const mine = parts;

    mine.connection = startConnection(nixie, {
      operation: 'calls.listen',
      input: { callID, tabID: options.tabID },
      onChange: (news) => {
        if (parts === mine) {
          takeChange(news);
        }
      },
      onMessage: (data) => {
        if (parts !== mine) {
          return;
        }

        if (typeof data === 'string') {
          takeSignal(data);
        } else {
          mine.audio?.play(data);
        }
      },
    });
  };

  const sendFrame = (callID: string, frame: ArrayBuffer): void => {
    const connection = parts.connection;

    if (connection === null || state.snapshot.phase !== 'live') {
      return;
    }

    const waiting = connection.readWaitingBytes();

    if (waiting > MOST_WAITING_BYTES) {
      connection.close();

      noteDrop();
      connect(callID);

      return;
    }

    connection.send(new Uint8Array(frame));

    if (state.snapshot.isUnstable !== waiting > UNSTABLE_BYTES) {
      change({ isUnstable: waiting > UNSTABLE_BYTES });
    }
  };

  const openSound = async (callID: string, stream: MicrophoneStream): Promise<void> => {
    const mine = parts;

    const late = new AbortController();

    const stopLimit = nixie.startLastingTimer(() => {
      late.abort();
    }, SOUND_LIMIT_MS);

    const opening = options.browser.openAudio(
      stream,
      {
        onFrame: (frame) => {
          if (parts === mine) {
            sendFrame(callID, frame);
          }
        },
        onSignal: (signal) => {
          if (parts === mine) {
            mine.connection?.send(signal);
          }
        },
        onEvent: (event, levels) => {
          state.snapshot.log?.record(event, levels);
        },
        onFailed: () => {
          // Sound that fails before it is open rejects instead.
          if (parts === mine && mine.audio !== null) {
            void reopenSound(callID, stream);
          }
        },
      },
      late.signal,
    );

    const audio = await opening.finally(stopLimit);

    if (parts !== mine) {
      audio.close();

      return;
    }

    mine.audio = audio;

    audio.setMuted(state.snapshot.isMuted);

    connect(callID);
  };

  // Replaces sound that failed during the call, and the connection with it, since nixie waits to hear
  // that the old sound played. The deadline of a drop ends the tries.
  const reopenSound = async (callID: string, stream: MicrophoneStream): Promise<void> => {
    const mine = parts;

    mine.audio?.close();
    mine.audio = null;
    mine.connection?.close();
    mine.connection = null;

    noteDrop();

    await tryReopenSound(callID, stream);
  };

  const tryReopenSound = async (callID: string, stream: MicrophoneStream): Promise<void> => {
    const mine = parts;

    try {
      await openSound(callID, stream);
    } catch {
      nixie.startLastingTimer(() => {
        if (parts === mine) {
          void tryReopenSound(callID, stream);
        }
      }, REOPEN_EVERY_MS);
    }
  };

  const refuse = (refusal: string): void => {
    release();
    change({ phase: 'refused', refusal });
  };

  const run = async (
    parentThreadID: string,
    agentID: string | null,
    open: () => Promise<Opened>,
  ): Promise<void> => {
    if (state.snapshot.phase !== 'idle') {
      return;
    }

    last.run = () => run(parentThreadID, agentID, open);

    const mine = parts;

    mine.stopTone = options.browser.startTone();

    change({ phase: 'asking', parentThreadID, agentID });

    try {
      const stream = await openMicrophone(options.microphone);

      if (parts !== mine) {
        stopTracks(stream);

        return;
      }

      mine.stream = stream;
    } catch (error) {
      if (parts === mine) {
        refuse(pickMicrophoneRefusal(error));
      }

      return;
    }

    change({ phase: 'starting' });

    const opened = await openCall(open, () => parts === mine);

    if (opened === null) {
      return;
    }

    if (parts !== mine) {
      // you hung up before nixie said that the call had started
      await hangUpQuietly(lastingNixie, opened.callID);

      return;
    }

    mine.stopTone();

    change({
      phase: 'connecting',
      callID: opened.callID,
      threadID: opened.threadID,
      parentThreadID: opened.parentThreadID,
      log: createCallLog(nixie.now),
    });

    startDeadline();

    try {
      await openSound(opened.callID, mine.stream);
    } catch {
      if (parts === mine) {
        refuse(describeStartError(null));

        await hangUpQuietly(lastingNixie, opened.callID);
      }
    }
  };

  const openCall = async (
    open: () => Promise<Opened>,
    isCurrent: () => boolean,
  ): Promise<Opened | null> => {
    try {
      return await open();
    } catch (error) {
      if (isCurrent()) {
        refuse(describeStartError(error));
      }

      return null;
    }
  };

  const hangUp = async (): Promise<void> => {
    const phase = state.snapshot.phase;
    const callID = state.snapshot.callID;
    const hasHangUpFailed = state.snapshot.hasHangUpFailed;

    if (callID === null) {
      if (phase === 'asking' || phase === 'starting') {
        release();

        state.snapshot = IDLE;

        change({});
      }

      return;
    }

    if (phase === 'ended' || phase === 'refused' || (phase === 'ending' && !hasHangUpFailed)) {
      return;
    }

    // The microphone stops now, whatever becomes of the press.
    release();
    change({ phase: 'ending', hasHangUpFailed: false, isUnstable: false, isMissed: false });

    try {
      const ended = await runPress(
        lastingNixie,
        'calls.hang-up',
        { callID },
        { clientActionID: crypto.randomUUID(), onRetry: () => {} },
      );

      finish(readDone('calls.hang-up', ended).endedBy);
    } catch {
      change({ hasHangUpFailed: true });
    }
  };

  return {
    subscribe: (onChange) => {
      listeners.add(onChange);

      return () => {
        listeners.delete(onChange);
      };
    },
    readSnapshot: () => state.snapshot,
    start: (target) =>
      run(target.threadID, target.agentID, async () => {
        const ended = await runPress(
          nixie,
          'calls.start',
          { tabID: options.tabID, ...target },
          { clientActionID: crypto.randomUUID(), onRetry: () => {} },
        );

        return readDone('calls.start', ended);
      }),
    answer: (callID, threadID, agentID) =>
      run(threadID, agentID, async () => {
        const ended = await runPress(
          nixie,
          'calls.answer',
          { callID, tabID: options.tabID },
          { clientActionID: crypto.randomUUID(), onRetry: () => {} },
        );

        return readDone('calls.answer', ended);
      }),
    retry: async () => {
      if (state.snapshot.phase === 'refused') {
        state.snapshot = IDLE;

        await last.run?.();
      }
    },
    hangUp,
    toggleMute: () => {
      const isMuted = !state.snapshot.isMuted;

      parts.audio?.setMuted(isMuted);
      change({ isMuted });
    },
    dismiss: () => {
      if (state.snapshot.phase === 'ended' || state.snapshot.phase === 'refused') {
        state.snapshot = IDLE;

        change({});
      }
    },
  };
}

// The client for a hang-up, which goes on behind a lock as the call does, and ends with the session.
function buildLastingNixie(nixie: NixieClient): NixieClient {
  return {
    ...nixie,
    startTimer: (onTimeout, delayMs) =>
      nixie.startLastingTimer(() => {
        if (!nixie.sessionSignal.aborted) {
          onTimeout();
        }
      }, delayMs),
  };
}

// The parts of one call, which all go when it ends.
interface CallParts {
  stream: MicrophoneStream | null;
  audio: CallAudio | null;
  connection: Connection | null;
  stopTone: () => void;
  stopDeadline: (() => void) | null;
  hasBeenReady: boolean;
}

function buildParts(): CallParts {
  return {
    stream: null,
    audio: null,
    connection: null,
    stopTone: () => {},
    stopDeadline: null,
    hasBeenReady: false,
  };
}

function stopTracks(stream: MicrophoneStream | null): void {
  for (const track of stream?.getTracks() ?? []) {
    track.stop();
  }
}

// Ends a call that never connected here or that this tab gave up, so none waits out its limit.
async function hangUpQuietly(nixie: NixieClient, callID: string): Promise<void> {
  try {
    await runPress(
      nixie,
      'calls.hang-up',
      { callID },
      { clientActionID: crypto.randomUUID(), onRetry: () => {} },
    );
  } catch {
    // nixie's own limit ends the call
  }
}

function openMicrophone(microphone: Microphone): Promise<MicrophoneStream> {
  if (!microphone.hasMediaDevices()) {
    return Promise.reject(new Error('this page came without HTTPS'));
  }

  return microphone.openMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false },
  });
}
