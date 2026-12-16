import { bundle } from '@heynixie/runtime';
import type { Worker } from '@heynixie/runtime';
import type { Speech } from '@heynixie/voice';
import { voice } from '@heynixie/voice';

// Phone calls on one speech line. Each call gets its own actor, so a reused line ID never
// inherits a past call's runs, and reaches only the operations in the grant and hang-up.
export function phone<S extends Speech>(speech: S, grant: readonly string[]) {
  const calls = voice(speech);
  const answering = answerCalls(calls, [...grant, 'voice.hangUp']);

  return bundle({
    features: [{ ...calls, resources: [speech], workers: [answering] }],
    exports: { speech },
  });
}

function answerCalls(calls: ReturnType<typeof voice>, grant: readonly string[]): Worker {
  return {
    name: 'calls',
    grant,
    attach: (ctx, signal) =>
      calls.listen((call) => {
        const caller = ctx.forActor({ id: call.id, role: 'call' });

        return ctx.admit((stop) => call.talk(caller.execute, stop));
      }, signal),
  };
}
