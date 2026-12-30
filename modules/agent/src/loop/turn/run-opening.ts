import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { TOOL_SEARCH_NAME } from '../../constants.ts';
import type { ToolSpec } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { renderOtherAgents } from '../render/render-agent-change.ts';
import { readNewestOpening } from '../state/read-newest-opening.ts';
import type { LoopRecord, OpeningReason } from '../state/types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { buildDefinitionsDigest } from './build-definitions-digest.ts';
import { collectSummaryFailures } from './collect-summary-failures.ts';
import { pickDefinitions } from './pick-definitions.ts';
import { pickStartingDefinitions } from './pick-starting-definitions.ts';
import { collectOpenTurn } from './pick-step.ts';
import { readToldLists } from './read-told-lists.ts';
import { readTurnContext } from './read-turn-context.ts';
import { toStoredTool } from './to-stored-tool.ts';
import type { Definitions, Moved, StepRun } from './types.ts';
import { writeContext } from './write-context.ts';

// Opens the transcript: keeps the prompt, the tools and the status lines that each of its requests
// sends, one of which names the other agents, with the turn's context, in one commit, so a crash
// leaves both or neither.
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

  const starting = pickStartingDefinitions(definitions);

  const startingNames = new Set(starting.tools.map((tool) => tool.name));

  const carried = definitions.carried.filter((tool) => !startingNames.has(tool.name));
  const silentEnd = starting.tools.slice(-1);

  await run.ctx.write(async (tx) => {
    const status = context.blocks.filter((block) => block.isStatus === true);
    const given = context.blocks.filter((block) => block.isStatus !== true);

    const ended = await readNewestOpening(tx, threadID);
    const audience = await run.thread.readAudience?.(tx.wired);
    const told = await readToldLists(tx, run.allRecords);

    // The agents that the turn's reply goes to. One that joined during the turn is news to the next.
    const otherAgents =
      audience?.otherAgents === undefined ? undefined : (told?.otherAgents ?? audience.otherAgents);

    const opened = await appendLoopEvent(tx, threadID, LOOP_KINDS.opened, {
      clear: {
        reason,
        sourceRefs: status.length === 0 ? [] : context.quotes.map((source) => ({ ...source })),
        digest: buildDefinitionsDigest(tx, starting),
        model: model.model,
        provider: model.provider,
        carried: carried.map((tool) => tool.name),
        zone: run.runtime.timeZone,
      },
      payload: {
        system: definitions.system,
        ...(definitions.versions === undefined
          ? {}
          : {
              versions: definitions.versions.map((source) => ({ ...source })),
              persona: definitions.persona,
            }),
        tools: [...starting.tools.slice(0, -1), ...carried, ...silentEnd].map((tool) =>
          toStoredTool(tool),
        ),
        status: [
          ...status.map((block) => block.text),
          ...(otherAgents === undefined ? [] : [renderOtherAgents(otherAgents)]),
          ...renderRecovery(run, reason),
        ],
        ...(otherAgents === undefined ? {} : { otherAgents }),
        groups: definitions.groups.map((group) => ({
          name: group.name,
          about: group.about,
          isFromOutside: group.isFromOutside,
          waiting: [...group.waiting],
        })),
      },
      references:
        status.length === 0 ? [] : context.quotes.map((target) => ({ role: 'quotes', target })),
    });

    await run.runtime.hearOpened(tx.wired, {
      opened: { id: opened.eventID, openedSeq: opened.seq },
      endedID: ended?.eventID ?? null,
    });

    if (given.length > 0 || context.inputs.length > 0) {
      await writeContext(tx, {
        threadID,
        turnID,
        blocks: given,
        quotes: context.quotes,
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

  const hasBegun = turn.some(
    (record) => record.kind === 'request-started' || record.kind === 'opened',
  );

  const last = hasBegun ? run.records.findLast((record) => record.kind === 'opened') : undefined;

  if (last?.kind !== 'opened') {
    return now;
  }

  const payload = await run.ctx.read((tx) => tx.readPayload(last.eventID));

  const kept = pickDefinitions(payload);

  if (
    kept === null ||
    (kept.versions === undefined &&
      !canLoadTools &&
      kept.tools.some((tool) => tool.name === TOOL_SEARCH_NAME))
  ) {
    return now;
  }

  // What a tool can call is of now, as the groups are, because a change of it alone never opens a
  // transcript that would bring it.
  const loaded = kept.tools
    .filter((tool) => !last.carried.includes(tool.name))
    .filter(
      (tool) =>
        kept.versions === undefined || now.loaded.some((offered) => offered.name === tool.name),
    )
    .map((tool) => pickCurrentCatalog(tool, now.loaded));

  const held = new Set([...loaded, ...now.carried].map((tool) => tool.name));

  return {
    system: kept.system,
    persona: kept.persona === undefined ? now.persona : kept.persona,
    ...(kept.versions === undefined ? {} : { versions: kept.versions }),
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

// Explain a gap without quoting any earlier reply or tool result.
function renderRecovery(run: StepRun, reason: OpeningReason): string[] {
  if (reason !== 'compaction-failed' && reason !== 'output-cap') {
    return [];
  }

  const records = run.records;
  const summary = records.findLast((record) => record.kind === 'compacted' && !record.erased);

  const lines = [
    summary === undefined
      ? 'You have no earlier summary. Recent messages may cover only part of the conversation.'
      : 'You have your last successful summary and any recent messages that fit. There may be a gap between them.',
    'Earlier tool results may be missing. Check the event log before repeating an action or relying on its result.',
  ];

  if (reason === 'compaction-failed') {
    const before = records.slice(
      0,
      records.findLastIndex((record) => record.kind === 'renewed'),
    );

    const failures = collectSummaryFailures(before);
    const last = failures.at(-1);

    if (last?.kind === 'request-ended') {
      lines.unshift(
        `You failed to summarize the conversation ${failures.length === 1 ? 'once' : `${String(failures.length)} times in a row`}. ${renderLastFailure(last)}`,
      );
    }
  }

  return lines;
}

function renderLastFailure(last: Extract<LoopRecord, { kind: 'request-ended' }>): string {
  return match(last.stop)
    .with(
      'tool_uses',
      () =>
        'You requested a tool instead of returning a summary on the last attempt. No call from that attempt ran.',
    )
    .with('output_cap', () => 'You reached the output limit on the last attempt.')
    .with('refusal', () => 'The model refused the last summary request.')
    .with('end', () => 'The last answer contained no usable summary.')
    .with(undefined, () =>
      last.error === 'unknown' || last.error === null
        ? 'The cause of the last failure is unknown.'
        : `The last request failed with ${last.error}.`,
    )
    .exhaustive();
}
