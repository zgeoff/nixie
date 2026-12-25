type PlaybackSignal = 'overlap' | 'quiet' | 'drained';

type Command =
  | {
      readonly type: 'session.update';
      readonly session: { readonly turn_detection: { readonly type: 'server_vad' } | null };
    }
  | {
      readonly type: 'response.create';
      readonly response?: { readonly instructions: string };
    }
  | {
      readonly type: 'response.cancel' | 'input_audio_buffer.commit' | 'input_audio_buffer.clear';
    };

export type Turns = ReturnType<typeof createTurns>;

// Whose turn it is to speak. The service can drop short speech that comes during a reply, so while a
// reply plays, the browser finds the speech and nixie says when a turn is over. Between replies the
// service does.
export function createTurns(send: (command: Command) => void, heard: () => void) {
  let mode: 'automatic' | 'playing' | 'speaking' | 'committing' = 'automatic';
  let reply: 'idle' | 'requested' | 'active' = 'idle';
  let waitingForEnd = false;
  let streaming = false;
  let discarded = false;

  const automatic = () => {
    mode = 'automatic';

    send({ type: 'session.update', session: { turn_detection: { type: 'server_vad' } } });
  };

  const commit = () => {
    mode = 'committing';
    waitingForEnd = false;

    send({ type: 'input_audio_buffer.commit' });
  };

  return {
    // Asks for one more reply, with instructions for it alone or with none.
    requestReply(instructions: string | null) {
      reply = 'requested';

      send({
        type: 'response.create',
        ...(instructions === null ? {} : { response: { instructions } }),
      });
    },
    speechStarted() {
      if (mode !== 'automatic') {
        return;
      }

      discarded = false;

      heard();
    },
    startReply() {
      if (discarded) {
        return false;
      }

      reply = 'active';

      if (mode === 'speaking') {
        send({ type: 'response.cancel' });

        return false;
      }

      return mode !== 'committing';
    },
    playAudio() {
      if (discarded) {
        return false;
      }

      streaming = true;

      if (mode === 'automatic') {
        mode = 'playing';

        send({ type: 'session.update', session: { turn_detection: null } });
      }

      return mode === 'playing';
    },
    finishReply() {
      if (discarded) {
        return false;
      }

      streaming = false;
      reply = 'idle';

      if (waitingForEnd) {
        commit();
      }

      return mode === 'automatic' || mode === 'playing';
    },
    signal(event: PlaybackSignal) {
      if (event === 'overlap' && mode === 'playing') {
        mode = 'speaking';

        heard();

        if (reply === 'active') {
          send({ type: 'response.cancel' });
        }
      } else if (event === 'quiet' && mode === 'speaking') {
        if (reply === 'idle') {
          commit();
        } else {
          waitingForEnd = true;
        }

        return true;
      } else if (event === 'drained' && mode === 'playing' && !streaming) {
        automatic();
      }

      return false;
    },
    committed() {
      if (mode !== 'committing') {
        return false;
      }

      automatic();
      send({ type: 'response.create' });

      return true;
    },
    cancelInactive() {
      if (mode !== 'speaking' || reply !== 'active') {
        return;
      }

      streaming = false;
      reply = 'idle';

      if (waitingForEnd) {
        commit();
      }
    },
    recover() {
      if (mode !== 'committing' && mode !== 'speaking') {
        return null;
      }

      const stage = waitingForEnd ? 'cancel' : 'commit';

      waitingForEnd = false;
      streaming = false;
      discarded = true;
      reply = 'idle';

      send({ type: 'input_audio_buffer.clear' });
      automatic();

      return stage;
    },
    acceptsTranscript() {
      return !discarded;
    },
    acceptsTools() {
      return !discarded && (mode === 'automatic' || mode === 'playing');
    },
    isAutomatic() {
      return mode === 'automatic';
    },

    // Nothing is asked for, and nothing plays.
    isIdle() {
      return mode === 'automatic' && reply === 'idle';
    },
    hasReply() {
      return reply !== 'idle';
    },
    isInterrupted() {
      return mode === 'speaking' || mode === 'committing';
    },
  };
}
