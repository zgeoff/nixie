import type {
  InstructionGate,
  ToolHolder,
  ToolOutcome,
  ToolSpec,
  ToolSurface,
  ToolSurfaceFor,
  ToolUse,
} from '@heynixie/agent';
import type { Clock, Listing, SubjectRef } from '@heynixie/kernel';
import type { Replay } from '@heynixie/replay';
import { z } from 'zod';
import { HELP } from './constants.ts';
import { renderGuide } from './render-help.ts';
import { runDry } from './run-dry.ts';
import type { Scripts } from './scripts.ts';
import type { ScriptWords } from './types.ts';

export interface ScriptsSurface {
  readonly clock: Pick<Clock, 'now' | 'sleep'>;
  readonly words: ScriptWords;

  // The same gate as the regular tools have, or null when nothing has instructions.
  readonly gate: InstructionGate | null;

  // The model gets this one tool, and no regular ones.
  readonly isAlone?: boolean;
}

const RUN_TOOL = 'scripts_run';
const RESULT_TOOL = 'scripts_result';
const END_TOOL = 'turn_end_silently';

// Puts the typed client beside the regular tools, or in their place: one tool that runs a script. A
// thread that may not run scripts sees no change.
export function withScripts(
  tools: ToolSurfaceFor<ToolHolder>,
  scripts: Scripts,
  options: ScriptsSurface,
): ToolSurfaceFor<ToolHolder> {
  scripts.useWords(options.words);

  return (thread) => {
    const surface = tools(thread);

    return {
      specs: async (listing) => {
        const specs = await surface.specs(listing);

        const shown = specs.filter((spec) => spec.name !== RESULT_TOOL);

        if (!shown.some((spec) => spec.name === RUN_TOOL)) {
          return shown;
        }

        return shown
          .filter((spec) => options.isAlone !== true || [RUN_TOOL, END_TOOL].includes(spec.name))
          .map((spec) => (spec.name === RUN_TOOL ? buildRunSpec(thread) : spec));
      },
      use: makeRunner(surface, thread, scripts, options),
    };
  };
}

function buildRunSpec(thread: ToolHolder): ToolSpec {
  return {
    name: RUN_TOOL,
    description: renderGuide(listUsable(thread).map((listing) => listing.operation)),
    inputSchema: {
      type: 'object',
      properties: { code: { type: 'string' } },
      required: ['code'],
    },
  };
}

function listUsable(thread: ToolHolder): readonly Listing[] {
  return thread.capability.list().filter((listing) => !listing.operation.startsWith('scripts.'));
}

const RUN = 'scripts.run';
const CODE = z.object({ code: z.string() });
const STARTED = z.object({ scriptID: z.string() });

// How long a turn waits for a script before it goes on, and hears the rest as a message.
const WAIT_MS = 30_000;

function makeRunner(
  surface: ToolSurface,
  thread: ToolHolder,
  scripts: Scripts,
  options: ScriptsSurface,
): ToolSurface['use'] {
  return async (use) => {
    if (use.name !== RUN_TOOL) {
      return surface.use(use);
    }

    const code = CODE.safeParse(use.input).data?.code;

    if (code === undefined || scripts.replay === null) {
      return surface.use(use);
    }

    const read = await readInstructions(scripts.replay, code, { thread, use, options });

    if (read.stop !== null) {
      return read.stop;
    }

    const input = { code, unread: [...read.unread] };

    const started = await thread.capability.actUnchecked(RUN, input, { signal: use.signal });

    // The key of the use returns the same answer again, worded.
    if (started.kind !== 'done') {
      return surface.use({ ...use, input });
    }

    const script = STARTED.parse(started.value);

    const over = new AbortController();

    await Promise.race([
      scripts.whenSettled(script.scriptID),
      options.clock.sleep(WAIT_MS, AbortSignal.any([use.signal, over.signal])),
    ]);

    over.abort();

    return surface.use({ ...use, name: RESULT_TOOL, input: script });
  };
}

interface GateParts {
  readonly thread: ToolHolder;
  readonly use: ToolUse;
  readonly options: ScriptsSurface;
}

interface Instructions {
  // What the model reads in place of a run.
  readonly stop: ToolOutcome | null;

  // What the script may still reach without the model having read how, which the dry run missed.
  readonly unread: readonly string[];
}

// Finds what the script would use, with a dry run, and gives the model the instructions it lacks.
async function readInstructions(
  replay: Replay,
  code: string,
  parts: GateParts,
): Promise<Instructions> {
  const gate = parts.options.gate;

  if (gate === null) {
    return { stop: null, unread: [] };
  }

  const listings = listUsable(parts.thread);

  const script = {
    code,
    operations: [...listings.map((listing) => listing.operation), HELP],
    atMs: parts.options.clock.now(),
    zone: parts.options.words.zone(),
  };

  const asked = await runDry(replay, script, listings);

  const marks = [...parts.use.seenMarks];
  const texts: string[] = [];
  const sources: SubjectRef[] = [];
  const unread: string[] = [];

  // One skill may cover several, so what the first brings counts for the next.
  const ask = (listing: Listing) =>
    gate(
      {
        threadID: parts.use.threadID,
        operation: listing.operation,
        name: listing.toolName,
        seen: parts.use.seen,
        seenMarks: marks,
      },
      parts.use.signal,
    );

  for (const listing of listings) {
    const decision = await ask(listing);

    if (decision.kind === 'stop' && asked.includes(listing.operation)) {
      texts.push(decision.text);
      sources.push(...decision.sources);
      marks.push(...decision.marks);
    } else if (decision.kind === 'stop') {
      unread.push(listing.operation);
    }
  }

  return {
    unread,
    stop:
      texts.length === 0
        ? null
        : {
            kind: 'gated',
            text: `None of this script ran. Read the instructions for what it uses, then send it again.\n\n${texts.join('\n\n')}`,
            isError: true,
            sources,
            isPrivate: false,
            marks: marks.slice(parts.use.seenMarks.length),
          },
  };
}
