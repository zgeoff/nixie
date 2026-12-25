import { ignoreRejection } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { readDone } from '../../../system/act/read-done.ts';
import { runPress } from '../../../system/act/run-press.ts';
import { runRead } from '../../../system/act/run-read.ts';
import { startConnection } from '../../../system/connections/start-connection.ts';
import type { Connection } from '../../../system/connections/start-connection.ts';
import type { ConnectionChange, ConnectionEnd } from '../../../system/connections/types.ts';
import type { Microphone, MicrophoneStream } from '../../../system/microphone/types.ts';
import type { NixieClient } from '../../../system/types.ts';
import type { CallAudio, CallBrowser, CallEnd, CallSnapshot } from '../types.ts';
import { createCallLog } from './create-call-log.ts';
import { describeStartError } from './describe-start-error.ts';
import { pickMicrophoneRefusal } from './pick-microphone-refusal.ts';

export interface CallSession {
  readonly subscribe: (onChange: () => void) => () => void;
  readonly readSnapshot: () => CallSnapshot;
  readonly start: () => Promise<void>;
  readonly answer: (callID: string) => Promise<void>;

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
}

// How long a call may take to connect, or to come back.
const CONNECT_LIMIT_MS = 30_000;

// With more of the microphone than this waiting, nixie hears you late, so the page says so. With the
// most, the connection is as good as gone, and the call opens another.
const UNSTABLE_BYTES = 12_000;
const MOST_WAITING_BYTES = 48_000;

const IDLE: CallSnapshot = {
  phase: 'idle',
  callID: null,
  threadID: null,
  isMuted: false,
  isUnstable: false,
  isMissed: false,
  startedAtMs: null,
  endedBy: null,
  refusal: null,
  hasHangUpFailed: false,
  answeredRing: null,
  log: null,
};

// One call of this tab: its microphone, its sound, its connection to nixie and its state.
export function createCallSession(options: CallSessionOptions): CallSession {
  const listeners = new Set<() => void>();

  // What the page starts for the call goes on while the browser is locked.
  const nixie: NixieClient = { ...options.nixie, startTimer: options.browser.startTimer };
  const state: { snapshot: CallSnapshot } = { snapshot: IDLE };

  // Another object for each call, so an answer that comes after its end finds that the call is over.
  let parts = buildParts();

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

  // The call is over at this end, whatever nixie has heard of it.
  const giveUp = (callID: string): void => {
    finish('dropped');
    ignoreRejection(hangUpQuietly(nixie, callID), 'nixie ends a call with no browser by itself');
  };

  const startDeadline = (callID: string): void => {
    parts.stopDeadline ??= nixie.startTimer(() => {
      giveUp(callID);
    }, CONNECT_LIMIT_MS);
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
      answeredRing: null,
      startedAtMs: state.snapshot.startedAtMs ?? nixie.now(),
    });
  };

  const takeSignal = (callID: string, signal: string): void => {
    const event = signal.replace(/:\d+$/u, '');

    state.snapshot.log?.record(event);

    if (signal === 'ready') {
      noteReady();
    } else if (signal === 'reconnecting') {
      noteDrop(callID);
    } else if (event.startsWith('retry')) {
      change({ isMissed: true });
    } else {
      if (event === 'response') {
        change({ isMissed: false });
      }

      parts.audio?.signal(signal);
    }
  };

  // Shows at once that the call is over, and then who ended it.
  const finishAsNixieSays = async (callID: string): Promise<void> => {
    finish(null);

    const over = state.snapshot;

    const listed = await runRead(nixie, 'calls.list', { callID });

    if (state.snapshot === over) {
      change({ endedBy: listed.calls[0]?.endedBy ?? null });
    }
  };

  const takeEnd = (callID: string, end: ConnectionEnd<'calls.listen'>): void => {
    match(end)
      .with({ kind: 'finished' }, { kind: 'refused' }, () => {
        ignoreRejection(finishAsNixieSays(callID), 'the page says that the call ended either way');
      })
      .with({ kind: 'signed-out' }, () => {
        finish(null);
      })
      .with({ kind: 'failed' }, { kind: 'locked' }, () => {
        giveUp(callID);
      })
      .exhaustive();
  };

  const takeChange = (callID: string, news: ConnectionChange<'calls.listen'>): void => {
    if (news.kind === 'ended') {
      takeEnd(callID, news.end);
    } else if (news.kind === 'waiting') {
      noteDrop(callID);
    }
  };

  const noteDrop = (callID: string): void => {
    parts.audio?.reset();
    startDeadline(callID);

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
          takeChange(callID, news);
        }
      },
      onMessage: (data) => {
        if (parts !== mine) {
          return;
        }

        if (typeof data === 'string') {
          takeSignal(callID, data);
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

      noteDrop(callID);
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

    const audio = await options.browser.openAudio(stream, {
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
        if (parts === mine) {
          giveUp(callID);
        }
      },
    });

    if (parts !== mine) {
      audio.close();

      return;
    }

    mine.audio = audio;

    audio.setMuted(state.snapshot.isMuted);

    connect(callID);
  };

  const refuse = (refusal: string): void => {
    release();
    change({ phase: 'refused', refusal });
  };

  const run = async (open: () => Promise<Opened>): Promise<void> => {
    if (state.snapshot.phase !== 'idle') {
      return;
    }

    const mine = parts;

    mine.stopTone = options.browser.startTone();

    change({ phase: 'asking' });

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
      await hangUpQuietly(nixie, opened.callID);

      return;
    }

    mine.stopTone();

    change({
      phase: 'connecting',
      callID: opened.callID,
      threadID: opened.threadID,
      log: createCallLog(nixie.now),
    });

    startDeadline(opened.callID);

    try {
      await openSound(opened.callID, mine.stream);
    } catch {
      if (parts === mine) {
        refuse(describeStartError(null));

        await hangUpQuietly(nixie, opened.callID);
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
        nixie,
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
    start: () =>
      run(async () => {
        const ended = await runPress(
          nixie,
          'calls.start',
          { tabID: options.tabID },
          { clientActionID: crypto.randomUUID(), onRetry: () => {} },
        );

        return readDone('calls.start', ended);
      }),
    answer: (callID) =>
      run(async () => {
        change({ answeredRing: callID });

        const ended = await runPress(
          nixie,
          'calls.answer',
          { callID, tabID: options.tabID },
          { clientActionID: crypto.randomUUID(), onRetry: () => {} },
        );

        return readDone('calls.answer', ended);
      }),
    hangUp,
    toggleMute: () => {
      const isMuted = !state.snapshot.isMuted;

      parts.audio?.setMuted(isMuted);
      change({ isMuted });
    },
    dismiss: () => {
      if (state.snapshot.phase === 'ended' || state.snapshot.phase === 'refused') {
        // A ring that ends as hung up after this did not connect, which its screen then says.
        state.snapshot = { ...IDLE, answeredRing: state.snapshot.answeredRing };

        change({});
      }
    },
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
