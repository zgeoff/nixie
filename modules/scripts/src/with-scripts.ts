import type { ToolHolder, ToolSpec, ToolSurface, ToolSurfaceFor } from '@heynixie/agent';
import type { Clock } from '@heynixie/kernel';
import { z } from 'zod';
import { renderClient } from './render-client.ts';
import type { Scripts } from './scripts.ts';

const RUN_TOOL = 'scripts_run';
const RESULT_TOOL = 'scripts_result';

// Puts the typed client beside the regular tools: one tool that runs a script, with the operations it
// may use in its description. A thread that may not run scripts sees no change.
export function withScripts(
  tools: ToolSurfaceFor<ToolHolder>,
  scripts: Pick<Scripts, 'whenSettled'>,
  clock: Pick<Clock, 'sleep'>,
): ToolSurfaceFor<ToolHolder> {
  return (thread) => {
    const surface = tools(thread);

    return {
      specs: async (listing) => {
        const specs = await surface.specs(listing);

        return specs
          .filter((spec) => spec.name !== RESULT_TOOL)
          .map((spec) => (spec.name === RUN_TOOL ? describeClient(spec, thread) : spec));
      },
      use: makeRunner(surface, thread, scripts, clock),
    };
  };
}

function describeClient(spec: ToolSpec, thread: ToolHolder): ToolSpec {
  return { ...spec, description: `${spec.description}\n\n${renderClient(thread)}` };
}

const RUN = 'scripts.run';
const STARTED = z.object({ scriptID: z.string() });

// How long a turn waits for a script before it goes on, and hears the rest as a message.
const WAIT_MS = 30_000;

function makeRunner(
  surface: ToolSurface,
  thread: ToolHolder,
  scripts: Pick<Scripts, 'whenSettled'>,
  clock: Pick<Clock, 'sleep'>,
): ToolSurface['use'] {
  return async (use) => {
    if (use.name !== RUN_TOOL) {
      return surface.use(use);
    }

    const started = await thread.capability.actUnchecked(RUN, use.input, {
      signal: use.signal,
    });

    // The key of the use returns the same answer again, worded.
    if (started.kind !== 'done') {
      return surface.use(use);
    }

    const script = STARTED.parse(started.value);

    const over = new AbortController();

    await Promise.race([
      scripts.whenSettled(script.scriptID),
      clock.sleep(WAIT_MS, AbortSignal.any([use.signal, over.signal])),
    ]);

    over.abort();

    return surface.use({ ...use, name: RESULT_TOOL, input: script });
  };
}
