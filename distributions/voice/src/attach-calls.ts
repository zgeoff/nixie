import type { Actor, Execute, Life } from '@heynixie/core';
import type { Call, Listener } from '@heynixie/voice';

export interface Calls {
  listen: (onCall: (call: Call) => Promise<unknown>, signal: AbortSignal) => Listener;
}

export interface Assistant {
  forActor: (actor: Actor, only?: readonly string[]) => { execute: Execute };
}

// The distribution decides what a caller on the phone may reach; core knows nothing about calls.
export async function attachCalls(
  life: Life,
  calls: Calls,
  app: Assistant,
  only: readonly string[],
) {
  await life.take((signal) =>
    calls.listen((call) => {
      const scoped = app.forActor({ id: call.id, role: 'call' }, only);

      return life.run((stop) => call.talk(scoped.execute, stop));
    }, signal),
  );
}
