import { toSentenceStart } from '@heynixie/agent';
import type { ToolOutcome, ToolStep, ToolSurface, ToolUse } from '@heynixie/agent';
import { z } from 'zod';
import { CODE_LIMIT_CHARACTERS, RUN_OPERATION, SCRIPT_SUBJECT_TYPE } from '../constants.ts';
import { findUnknownFunction } from '../functions/find-unknown-function.ts';
import { pickFunctions } from '../functions/pick-functions.ts';
import { readInstructions } from './read-instructions.ts';
import { readOutcomeText } from './read-outcome-text.ts';
import type { ExecuteParts, ReadScriptOutcome } from './types.ts';

const executeInput = z.object({ code: z.string() });
const started = z.object({ scriptID: z.string() });

// Runs one use of execute: the checks that cost nothing, then the script, then a wait for its end. A use
// that comes again after a restart finds the script that it started.
export async function runExecute(
  parts: ExecuteParts,
  step: ToolStep,
  tools: ToolSurface,
  use: ToolUse,
): Promise<ToolOutcome> {
  const code = executeInput.safeParse(use.input).data?.code;

  // The operation refuses each of these, and says why.
  if (code === undefined || code.length > CODE_LIMIT_CHARACTERS || parts.readFunctions === null) {
    return tools.use(use);
  }

  const began = await step.findAction(use.toolUseID, RUN_OPERATION);

  const refused =
    began === null
      ? await readRefusal({ ...parts, readFunctions: parts.readFunctions }, step, use, code)
      : null;

  if (refused !== null) {
    return refused;
  }

  const starting = parts.watch.addStarting(step.thread.id, parts.host.clock.now());

  try {
    const result = await step.act(use.toolUseID, RUN_OPERATION, { code });

    if (result.kind !== 'done') {
      return await tools.use(use);
    }

    const scriptID = started.parse(result.value).scriptID;

    const read = await waitForScript(parts, step, use, { scriptID, starting });

    return await resolveUseOutcome(parts, step, { scriptID, actionID: result.actionID, read });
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
  step: ToolStep,
  use: ToolUse,
  code: string,
): Promise<ToolOutcome | null> {
  const used = await parts.readFunctions(code);

  if (used.kind === 'refused') {
    return refuse(used.message);
  }

  const listings = await parts.host.read((wired) => step.capability.listOffered(wired));

  const picked = pickFunctions(listings, parts.listHiddenOperations());
  const unknown = findUnknownFunction(used.functions, picked);

  if (unknown !== null) {
    return refuse(unknown);
  }

  const named = used.functions.flatMap((one) => {
    const path = `${one.area}.${one.name}`;
    const listing = picked.functions.get(path);

    return listing === undefined ? [] : [{ operation: listing.operation, name: `nixie.${path}` }];
  });

  return parts.gate === undefined ? null : readInstructions(parts.gate, use, named);
}

function refuse(why: string): ToolOutcome {
  return {
    kind: 'invalid',
    text: `Nothing of this script ran. It ${why}.`,
    isError: true,
    sources: [],
    isPrivate: false,
  };
}

// How long a turn waits for a script before it goes on.
const WAIT_MS = 30_000;

interface BegunScript {
  readonly scriptID: string;

  // Stands for the wait until the script's ID is known.
  readonly starting: { readonly close: () => void };
}

// Returns once the script has ended or waits for the user, once 30 seconds are over, or once the turn
// was interrupted, which stops the script. A stop of nixie leaves the script to go on.
async function waitForScript(
  parts: ExecuteParts,
  step: ToolStep,
  use: ToolUse,
  begun: BegunScript,
): Promise<ReadScriptOutcome | 'interrupted'> {
  const scriptID = begun.scriptID;
  const wait = parts.watch.openWait(scriptID);

  const over = new AbortController();

  begun.starting.close();

  const read = () => parts.host.read((wired) => parts.readOutcome(wired, scriptID));

  try {
    const first = await read();

    if (first.outcome.state !== 'running') {
      return first;
    }

    await Promise.race([
      wait.settled(use.signal),
      parts.clock.sleep(WAIT_MS, AbortSignal.any([over.signal, use.signal])),
    ]);

    // A commit under way may count on this turn to tell of the end.
    await wait.settled(AbortSignal.abort());

    if (use.signal.aborted && !step.stopped.aborted) {
      parts.watch.addStop(scriptID);

      return 'interrupted';
    }

    return await read();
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
  step: ToolStep,
  ended: ReadUse,
): Promise<ToolOutcome> {
  const read = ended.read;
  const actionID = ended.actionID;
  const scriptID = ended.scriptID;
  const script = { type: SCRIPT_SUBJECT_TYPE, id: scriptID };

  if (read === 'interrupted') {
    return {
      kind: 'interrupted',
      text: `${toSentenceStart(parts.ownerName)} interrupted this, so the script stops. What it did by then stays done.`,
      isError: true,
      sources: [script],
      isPrivate: false,
      actionID,
    };
  }

  const base = { kind: 'done' as const, isPrivate: read.isPrivate, actionID };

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
      ownerName: parts.ownerName,
    });
  });

  return {
    ...base,
    text,
    isError: read.outcome.state === 'threw' || read.outcome.state === 'stopped',
    sources: [script, ...read.sources],
    ...(read.outcome.pictures.length === 0 ? {} : { pictures: read.outcome.pictures }),
  };
}
