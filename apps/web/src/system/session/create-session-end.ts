export interface SessionEnd {
  // Aborts when the session the browser holds now ends. A lock ends no session. Whatever outlives a
  // page, such as a live connection behind a lock, keeps the signal of the session it began in.
  readonly readSignal: () => AbortSignal;

  // Says which session the browser holds. Another one than before means that the last one ended.
  readonly begin: (sessionID: string) => void;
  readonly end: () => void;
}

export function createSessionEnd(): SessionEnd {
  const held: { sessionID: string | null; controller: AbortController } = {
    sessionID: null,
    controller: new AbortController(),
  };

  const end = (): void => {
    const ended = held.controller;

    held.sessionID = null;

    held.controller = new AbortController();

    ended.abort();
  };

  return {
    readSignal: () => held.controller.signal,
    begin: (sessionID) => {
      if (held.sessionID !== null && held.sessionID !== sessionID) {
        end();
      }

      held.sessionID = sessionID;
    },
    end,
  };
}
