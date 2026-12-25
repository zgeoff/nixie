// What this process knows of a script that hasn't ended. isForUser: the user has to answer, or nixie
// can't run it for now, so whoever waits for it goes on.
export type ScriptPhase =
  | { readonly kind: 'steps' }
  | { readonly kind: 'waits'; readonly why: string | null; readonly isForUser: boolean };

interface StartedScript {
  readonly scriptID: string;
  readonly starterID: string;
  readonly startedAtMs: number;
}

interface ScriptWait {
  // Settles once the script ended or waits for the user. When the signal aborts it settles too, unless
  // a commit under way counts on the turn to tell of the end.
  readonly settled: (signal: AbortSignal) => Promise<void>;
  readonly close: () => void;
}

interface ScriptStopping {
  readonly signal: AbortSignal;
  readonly close: () => void;
}

export interface ScriptWatch {
  // A turn of the thread is about to start a script, whose ID nobody knows yet.
  readonly addStarting: (threadID: string, nowMs: number) => { readonly close: () => void };
  readonly openWait: (scriptID: string) => ScriptWait;

  // Whether a turn waits for the script, and so tells of its end. The turn then waits for the commit.
  readonly claim: (script: StartedScript) => boolean;

  // Lets whoever waits for the script read how it stands.
  readonly settle: (scriptID: string) => void;
  readonly getPhase: (scriptID: string) => ScriptPhase | null;
  readonly setPhase: (scriptID: string, phase: ScriptPhase | null) => void;

  // A turn that waited for the script was interrupted. Resolves once the script's end is stored, or
  // once the signal aborts.
  readonly addStop: (scriptID: string, signal: AbortSignal) => Promise<void>;

  // Aborts as that happens, so that a step under way starts nothing more.
  readonly openStopping: (scriptID: string) => ScriptStopping;
  readonly listStops: () => readonly string[];
  readonly removeStop: (scriptID: string) => void;
}

interface Waiting {
  readonly settled: PromiseWithResolvers<void>;
  isClaimed: boolean;
}

// Joins the turns that wait for a script with the steps that run it, in this process alone. After a
// restart nobody waits, so each end comes as a message.
export function createScriptWatch(): ScriptWatch {
  const starting = new Set<{ readonly threadID: string; readonly sinceMs: number }>();
  const waits = new Map<string, Waiting>();
  const phases = new Map<string, ScriptPhase>();
  const stops = new Map<string, PromiseWithResolvers<void>>();
  const stoppings = new Map<string, AbortController>();

  return {
    addStarting: (threadID, nowMs) => {
      const entry = { threadID, sinceMs: nowMs };

      starting.add(entry);

      return {
        close: () => {
          starting.delete(entry);
        },
      };
    },
    openWait: (scriptID) => {
      const waiting: Waiting = { settled: Promise.withResolvers(), isClaimed: false };

      waits.set(scriptID, waiting);

      return {
        settled: async (signal) => {
          await Promise.race([waiting.settled.promise, waitForAbort(signal)]);

          if (waiting.isClaimed) {
            await waiting.settled.promise;
          }
        },
        close: () => {
          if (waits.get(scriptID) === waiting) {
            waits.delete(scriptID);
          }
        },
      };
    },
    claim: (script) => {
      const waiting = waits.get(script.scriptID);

      if (waiting !== undefined) {
        waiting.isClaimed = true;

        return true;
      }

      return [...starting].some(
        (entry) => entry.threadID === script.starterID && entry.sinceMs <= script.startedAtMs,
      );
    },
    settle: (scriptID) => {
      waits.get(scriptID)?.settled.resolve();
    },
    getPhase: (scriptID) => phases.get(scriptID) ?? null,
    setPhase: (scriptID, phase) => {
      if (phase === null) {
        phases.delete(scriptID);
      } else {
        phases.set(scriptID, phase);
      }
    },
    addStop: async (scriptID, signal) => {
      const stop = stops.get(scriptID) ?? Promise.withResolvers<void>();

      stops.set(scriptID, stop);
      stoppings.get(scriptID)?.abort();

      await Promise.race([stop.promise, waitForAbort(signal)]);
    },
    openStopping: (scriptID) => {
      const stopping = new AbortController();

      stoppings.set(scriptID, stopping);

      if (stops.has(scriptID)) {
        stopping.abort();
      }

      return {
        signal: stopping.signal,
        close: () => {
          stoppings.delete(scriptID);
        },
      };
    },
    listStops: () => [...stops.keys()],
    removeStop: (scriptID) => {
      stops.get(scriptID)?.resolve();
      stops.delete(scriptID);
    },
  };
}

function waitForAbort(signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve();
  }

  const aborted = Promise.withResolvers<void>();

  signal.addEventListener(
    'abort',
    () => {
      aborted.resolve();
    },
    { once: true },
  );

  return aborted.promise;
}
