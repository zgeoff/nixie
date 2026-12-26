import { buildInvalidOutcome, toSentenceStart } from '@heynixie/agent';
import type { SurfaceStep, ToolOutcome, ToolUse } from '@heynixie/agent';
import type { Listing } from '@heynixie/kernel';
import { z } from 'zod';
import { CODE_LIMIT_CHARACTERS, SCRIPT_SUBJECT_TYPE } from '../constants.ts';
import { findUnknownFunction } from '../functions/find-unknown-function.ts';
import { readOutcomeText } from './read-outcome-text.ts';
import type { ExecuteParts, ReadScriptOutcome } from './types.ts';
import { wordRunListing } from './word-run-listing.ts';

const executeInput = z.object({ code: z.string() });
const started = z.object({ scriptID: z.string() });

// Runs one use of execute: the checks that cost nothing, then the script, then a wait for its end. A use
// that comes again after a restart finds the script that it started.
export async function runExecute(
  parts: ExecuteParts,
  step: SurfaceStep,
  use: ToolUse,
): Promise<ToolOutcome> {
  const code = executeInput.safeParse(use.input).data?.code;
  const readFunctions = parts.readFunctions;

  const wordShown = async (listing: Listing): Promise<Listing> => {
    const offered = await parts.host.read((wired) => step.listOperations(wired));

    return wordRunListing(parts, listing, parts.pickOffered(offered.map((one) => one.listing)));
  };

  // The operation refuses each of these, and says why.
  if (code === undefined || code.length > CODE_LIMIT_CHARACTERS || readFunctions === null) {
    return step.runToolUse(use, { wordShown });
  }

  // Stands for the wait until the script's ID is known.
  const starting: { close: () => void } = { close: () => {} };

  try {
    // The code that is checked is the code that runs.
    return await step.runToolUse(
      { ...use, input: { code } },
      {
        wordShown,
        check: async () => {
          const refused = await readRefusal({ ...parts, readFunctions }, step, use, code);

          // Only now, because the check takes a while, and another script of the thread that ended
          // meanwhile would count on this turn to tell of its end.
          if (refused === null) {
            const entry = parts.watch.addStarting(step.thread.id, parts.host.clock.now());

            starting.close = entry.close;
          }

          return refused;
        },
        wordDone: async (done) => {
          const scriptID = started.parse(done.value).scriptID;

          const read = await waitForScript(parts, step, use, { scriptID, starting });

          return resolveUseOutcome(parts, step, { scriptID, actionID: done.actionID, read });
        },
      },
    );
  } finally {
    starting.close();
  }
}

interface CheckedParts extends ExecuteParts {
  readonly readFunctions: NonNullable<ExecuteParts['readFunctions']>;
}

// What keeps the script from starting, or null when nothing does.
async function readRefusal(
  parts: CheckedParts,
  step: SurfaceStep,
  use: ToolUse,
  code: string,
): Promise<ToolOutcome | null> {
  const used = await parts.readFunctions(code);

  if (used.kind === 'refused') {
    return refuse(used.message);
  }

  const offered = await parts.host.read((wired) => step.listOperations(wired));

  const picked = parts.pickOffered(offered.map((one) => one.listing));
  const unknown = findUnknownFunction(used.functions, picked);

  if (unknown !== null) {
    return refuse(unknown);
  }

  const named = used.functions.flatMap((one) => {
    const path = `${one.area}.${one.name}`;
    const listing = picked.functions.get(path);

    return listing === undefined ? [] : [{ operation: listing.operation, name: `nixie.${path}` }];
  });

  const gated = await step.readInstructions(use, named);

  return gated === null
    ? null
    : {
        ...gated,
        text: `Nothing of this script ran. Read this, then send it again.\n\n${gated.text}`,
      };
}

function refuse(why: string): ToolOutcome {
  return buildInvalidOutcome(`Nothing of this script ran. It ${why}.`);
}

// How long a turn waits for a script before it goes on.
const WAIT_MS = 30_000;

// How long an interrupted turn waits for its script's stop to be stored, which takes a second at most
// while nixie can write.
const STOP_WAIT_MS = 5000;

interface BegunScript {
  readonly scriptID: string;

  // Stands for the wait until the script's ID is known.
  readonly starting: { readonly close: () => void };
}

// Returns once the script has ended or waits for the user, once 30 seconds are over, or once the script
// of an interrupted turn has stopped. A stop of nixie leaves the script to go on.
async function waitForScript(
  parts: ExecuteParts,
  step: SurfaceStep,
  use: ToolUse,
  begun: BegunScript,
): Promise<ReadScriptOutcome | 'interrupted'> {
  const scriptID = begun.scriptID;
  const wait = parts.watch.openWait(scriptID);

  const over = new AbortController();

  begun.starting.close();

  const read = () => parts.host.read((wired) => parts.readOutcome(wired, scriptID));

  try {
    let now = await read();

    if (now.outcome.state === 'running') {
      await Promise.race([
        wait.settled(use.signal),
        parts.clock.sleep(WAIT_MS, AbortSignal.any([over.signal, use.signal])),
      ]);

      // A commit under way may count on this turn to tell of the end.
      await wait.settled(AbortSignal.abort());

      now = await read();
    }

    const isOpen = now.outcome.state === 'running' || now.outcome.state === 'waits';

    if (isOpen && use.signal.aborted && !step.stopped.aborted) {
      // Until the stop is stored, the use stays open, so a restart finds it cut and stops the script. A
      // stop that nixie can't store never holds the turn open.
      await Promise.race([
        parts.watch.addStop(scriptID, step.stopped),
        parts.clock.sleep(STOP_WAIT_MS, over.signal),
      ]);

      return 'interrupted';
    }

    return now;
  } finally {
    over.abort();
    wait.close();
  }
}

interface ReadUse {
  readonly scriptID: string;
  readonly actionID: string;
  readonly read: ReadScriptOutcome | 'interrupted';
}

async function resolveUseOutcome(
  parts: ExecuteParts,
  step: SurfaceStep,
  ended: ReadUse,
): Promise<ToolOutcome> {
  const read = ended.read;
  const actionID = ended.actionID;
  const scriptID = ended.scriptID;
  const script = { type: SCRIPT_SUBJECT_TYPE, id: scriptID };

  if (read === 'interrupted') {
    return {
      kind: 'interrupted',
      text: `${toSentenceStart(parts.host.ownerName)} interrupted this, so the script stops. What it did by then stays done.`,
      isError: true,
      sources: [script],
      actionID,
    };
  }

  const base = { kind: 'done' as const, actionID };

  if (read.isMessage) {
    return {
      ...base,
      text: 'The script has ended, and a message brings what came of it.',
      isError: false,
      sources: [script],
    };
  }

  const text = await parts.host.read(async (wired) => {
    const shortID = await parts.host.shortIDs.readShortID(script, wired);

    return readOutcomeText(read.outcome, shortID ?? scriptID, {
      words: parts.host.words,
      wired,
      threadID: step.thread.id,
      fence: parts.host.newFence(),
      ownerName: parts.host.ownerName,
    });
  });

  return {
    ...base,
    text,
    isError: read.outcome.state === 'threw' || read.outcome.state === 'stopped',
    sources: [script, ...read.sources],
    ...(read.shownItems === undefined ? {} : { shownItems: read.shownItems }),
    ...(read.outcome.pictures.length === 0 ? {} : { pictures: read.outcome.pictures }),
  };
}
