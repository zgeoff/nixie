import invariant from 'tiny-invariant';
import { LOOP_KINDS } from '../constants.ts';
import type { OpeningReason } from '../state/types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { buildDefinitionsDigest } from './build-definitions-digest.ts';
import { pickDefinitions } from './pick-definitions.ts';
import { collectOpenTurn } from './pick-step.ts';
import { readCurrentBlocks } from './read-current-blocks.ts';
import { readTurnContext } from './read-turn-context.ts';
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

  const definitions = await readOpeningDefinitions(run);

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

    await appendLoopEvent(tx, threadID, LOOP_KINDS.opened, {
      clear: {
        reason,
        digest: buildDefinitionsDigest(tx, definitions),
        model: model.model,
        provider: model.provider,
        zone: run.runtime.timeZone,
      },
      payload: {
        system: definitions.system,
        tools: definitions.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
        status: status.map((block) => block.text),
      },
      references: [...named, ...status.flatMap((block) => block.sources)].map((target) => ({
        role: 'copies',
        target,
      })),
    });

    if (given.length > 0 || context.inputs.length > 0) {
      await writeContext(tx, {
        threadID,
        turnID,
        blocks: given,
        zone: run.runtime.timeZone,
      });
    }
  });

  return 'continue';
}

// The thread's prompt and tools now. A turn that already sent a request keeps those it began with, so a
// summary or a rebuild in the middle of it changes neither.
async function readOpeningDefinitions(run: StepRun): Promise<Definitions> {
  const turn = collectOpenTurn(run.records)?.records ?? [];
  const isSent = turn.some((record) => record.kind === 'request-started');

  const last = isSent
    ? run.records.findLast((record) => record.kind === 'opened' && !record.erased)
    : undefined;

  if (last === undefined) {
    return run.readDefinitions();
  }

  const kept = await run.ctx.read((tx) => tx.readPayload(last.eventID));

  return pickDefinitions(kept) ?? run.readDefinitions();
}
