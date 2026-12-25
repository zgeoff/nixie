import invariant from 'tiny-invariant';
import { TOOL_SEARCH_NAME } from '../../constants.ts';
import type { ToolSpec } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { readNewestOpening } from '../state/read-newest-opening.ts';
import type { OpeningReason } from '../state/types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { buildDefinitionsDigest } from './build-definitions-digest.ts';
import { pickDefinitions } from './pick-definitions.ts';
import { pickStartingDefinitions } from './pick-starting-definitions.ts';
import { collectOpenTurn } from './pick-step.ts';
import { readCurrentBlocks } from './read-current-blocks.ts';
import { readTurnContext } from './read-turn-context.ts';
import { toStoredTool } from './to-stored-tool.ts';
import type { Definitions, Moved, StepRun } from './types.ts';
import { writeContext } from './write-context.ts';

// Opens the transcript: keeps the prompt, the tools and the status lines that each of its requests
// sends, with the turn's context, in one commit, so a crash leaves both or neither.
export async function runOpening(
  run: StepRun,
  turnID: string,
  reason: OpeningReason,
): Promise<Moved> {
  const threadID = run.thread.threadID;
  const model = run.runtime.model;

  invariant(model !== null, 'a transcript opens only once the thread has a model');

  const context = await readTurnContext(run, turnID, reason);

  if (context === null) {
    return 'continue';
  }

  const definitions = await readOpeningDefinitions(run, model.canLoadTools);

  const starting = pickStartingDefinitions(definitions, run.runtime.ownerName);

  const startingNames = new Set(starting.tools.map((tool) => tool.name));

  const carried = definitions.carried.filter((tool) => !startingNames.has(tool.name));
  const silentEnd = starting.tools.slice(-1);

  await run.ctx.write(async (tx) => {
    const blocks = await readCurrentBlocks(tx, threadID, context);

    if (blocks === null) {
      return;
    }

    const status = blocks.filter((block) => block.isStatus === true);
    const given = blocks.filter((block) => block.isStatus !== true);

    // The prompt may name what the thread works for, such as by its name, so forgetting that erases the
    // prompt too.
    const named = run.thread.cause.filter(
      (subject) => subject.id !== threadID && subject.id !== run.thread.scopeID,
    );

    const ended = await readNewestOpening(tx, threadID);

    const opened = await appendLoopEvent(tx, threadID, LOOP_KINDS.opened, {
      clear: {
        reason,
        digest: buildDefinitionsDigest(tx, starting),
        model: model.model,
        provider: model.provider,
        carried: carried.map((tool) => tool.name),
        zone: run.runtime.timeZone,
      },
      payload: {
        system: definitions.system,
        tools: [...starting.tools.slice(0, -1), ...carried, ...silentEnd].map((tool) =>
          toStoredTool(tool),
        ),
        status: status.map((block) => block.text),
        groups: definitions.groups.map((group) => ({
          name: group.name,
          about: group.about,
          isFromOutside: group.isFromOutside,
          waiting: [...group.waiting],
        })),
      },
      references: [
        ...[...named, ...status.flatMap((block) => block.sources)].map((target) => ({
          role: 'copies',
          target,
        })),
        ...(status.length === 0 ? [] : context.repeated),
      ],
    });

    await run.runtime.hearOpened(tx.wired, {
      opened: { id: opened.eventID, openedSeq: opened.seq },
      endedID: ended?.eventID ?? null,
    });

    if (given.length > 0 || context.inputs.length > 0) {
      await writeContext(tx, {
        threadID,
        turnID,
        repeated: context.repeated,
        blocks: given,
        zone: run.runtime.timeZone,
      });
    }
  });

  return 'continue';
}

// The thread's prompt and tools now. A turn that already sent a request keeps the prompt and the tools
// that it started with, so a summary or a rebuild in the middle of it changes neither. The tools that
// were loaded since come in their form of now. A model that can't load tools keeps no search.
async function readOpeningDefinitions(run: StepRun, canLoadTools: boolean): Promise<Definitions> {
  const now = await run.readDefinitions();

  const turn = collectOpenTurn(run.records)?.records ?? [];
  const isSent = turn.some((record) => record.kind === 'request-started');
  const last = isSent ? run.records.findLast((record) => record.kind === 'opened') : undefined;

  if (last?.kind !== 'opened') {
    return now;
  }

  const payload = await run.ctx.read((tx) => tx.readPayload(last.eventID));

  const kept = pickDefinitions(payload);

  if (
    kept === null ||
    (!canLoadTools && kept.tools.some((tool) => tool.name === TOOL_SEARCH_NAME))
  ) {
    return now;
  }

  // What a tool can call is of now, as the groups are, because a change of it alone never opens a
  // transcript that would bring it.
  const loaded = kept.tools
    .filter((tool) => !last.carried.includes(tool.name))
    .map((tool) => pickCurrentCatalog(tool, now.loaded));

  const held = new Set([...loaded, ...now.carried].map((tool) => tool.name));

  return {
    system: kept.system,
    loaded,
    carried: now.carried,
    groups: now.groups.map((group) => ({
      name: group.name,
      about: group.about,
      isFromOutside: group.isFromOutside,
      waiting: group.waiting.filter((name) => !held.has(name)),
    })),
  };
}

function pickCurrentCatalog(kept: ToolSpec, now: readonly ToolSpec[]): ToolSpec {
  const catalog = now.find((tool) => tool.name === kept.name)?.catalog;

  const form = {
    name: kept.name,
    description: kept.description,
    inputSchema: kept.inputSchema,
  };

  return catalog === undefined ? form : { ...form, catalog };
}
