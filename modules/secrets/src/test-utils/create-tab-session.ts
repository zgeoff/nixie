import { z } from 'zod';

type RunCommand = (method: string, params: Record<string, unknown>) => Promise<unknown>;

type HearEvent = (method: string, params: unknown) => void;

export interface TabSession {
  readonly run: (method: string, params?: Record<string, unknown>) => Promise<unknown>;

  // Runs a command in a target attached to this one, and hears what that target says.
  readonly runInside: (
    sessionID: string,
    method: string,
    params: Record<string, unknown>,
  ) => Promise<unknown>;
  readonly noteInside: (sessionID: string, hear: HearEvent) => void;
  readonly receive: (sessionID: string, message: string) => void;
}

const MESSAGE = z.object({
  id: z.number().optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
  result: z.unknown().optional(),
});

// One target of a Chrome tab: the tab itself, or a frame of another site. What a target attached to
// this one says arrives as text, which this one gives to whoever hears that target.
export function createTabSession(run: RunCommand): TabSession {
  const waiting = new Map<number, PromiseWithResolvers<unknown>>();
  const heard = new Map<string, HearEvent>();

  const ids = { next: 1 };

  return {
    run: (method, params = {}) => run(method, params),
    runInside: async (sessionID, method, params) => {
      const id = ids.next;
      const answered = Promise.withResolvers<unknown>();

      ids.next += 1;

      waiting.set(id, answered);

      await run('Target.sendMessageToTarget', {
        sessionId: sessionID,
        message: JSON.stringify({ id, method, params }),
      });

      return answered.promise;
    },
    noteInside: (sessionID, hear) => {
      heard.set(sessionID, hear);
    },
    receive: (sessionID, message) => {
      const parsed = MESSAGE.parse(JSON.parse(message));

      if (parsed.id === undefined) {
        heard.get(sessionID)?.(parsed.method ?? '', parsed.params);

        return;
      }

      waiting.get(parsed.id)?.resolve(parsed.result);
      waiting.delete(parsed.id);
    },
  };
}
