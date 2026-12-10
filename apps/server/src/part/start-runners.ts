import { startActionRunners } from '@heynixie/actions';
import { codingActionDeclarations } from '@heynixie/coding';
import { toErrorFields } from '@heynixie/logger';
import type { Mcp } from '@heynixie/mcp';
import { probeForgetFinished } from '@heynixie/sessions/runner';
import type { RunStep } from '@heynixie/tasks/task';
import { startTaskClaimPools } from '@heynixie/tasks/task';
import { buildToolRegistry, buildToolTextValues } from '@heynixie/tools/registry';
import { dropFreshTaps } from '../action/drop-fresh-taps';
import { makeAttemptCheck } from '../action/make-attempt-check';
import { withFreshTapCheck } from '../action/with-fresh-tap-check';
import { makeConversationFailureMarker } from '../conversation/make-conversation-failure-marker';
import { buildProposalConfig } from '../deployment/build-proposal-config';
import type { ServerParts } from '../types';
import { makeLazyToolSource } from './make-lazy-tool-source';
import { makeStepErrorLogger } from './make-step-error-logger';

export interface RunnerOptions {
  readonly readMcp: () => Mcp | null;
  readonly stopCleanups: () => void;
  readonly hasCalls: boolean;

  // runners that nothing here runs, whose tasks stay as they are
  readonly unclaimedRunners: readonly string[];
}

export async function startRunners(
  parts: ServerParts,
  runStep: RunStep,
  options: RunnerOptions,
): Promise<void> {
  const onError = (error: unknown) => {
    parts.log('runner.failed', toErrorFields(error));
    parts.onFailure(error);
  };

  const logStepError = makeStepErrorLogger(parts.log);
  const markConversationFailure = makeConversationFailureMarker(parts.state);

  const tasks = startTaskClaimPools(parts.context, {
    runStep: parts.tools.actions.trackSteps(runStep),
    started: {
      runStep: parts.tools.actions.trackSteps(runStep),
      size: parts.config.tasks.startedClaimLoops,
    },

    // Without the calls feature, no runner handles a call task, so no pool claims one.
    ...(options.hasCalls
      ? {
          call: {
            runStep: parts.tools.actions.trackSteps(runStep),
            size: parts.config.tasks.callClaimLoops,
          },
        }
      : {}),
    unclaimedRunners: options.unclaimedRunners,

    // a step whose read before its runner fails after a forget finished ends held, for a retry
    holdSetupEndingsWhen: (claim) => (tx) => probeForgetFinished(tx, claim.startSequence),
    onStepErrored: (errored) => {
      logStepError(errored);
      markConversationFailure(errored);
    },
    onError,
    logger: parts.log,
    size: parts.config.tasks.runners,
  });

  const registry = buildToolRegistry(
    [...parts.tools.definitions, parts.tools.actions.logConnector.tool],
    buildToolTextValues(parts.config.owner.name),
    [makeLazyToolSource(() => options.readMcp()?.tools ?? null)],
  );

  const readConnector = (tool: string) =>
    parts.tools.actions.connectors.get(tool) ?? options.readMcp()?.findConnector(tool);

  const actions = startActionRunners(parts.context, {
    connectors: { get: readConnector },
    ...pickHeld(parts.tools.actions.readHeldToolPrefixes),
    ...(parts.tools.actions.admitTool === undefined
      ? {}
      : { admitTool: parts.tools.actions.admitTool }),
    checkAttempt: withFreshTapCheck(
      makeAttemptCheck({
        log: parts.apiContext.log,
        clock: parts.context.clock,
        definitions: parts.apiContext.definitions,
        decisions: parts.decisions,
        registry,
        findRunnerDeclaration: (tool) => codingActionDeclarations.get(tool) ?? null,
      }),
      parts.apiContext.log.writer.db,
    ),

    // what a tap held for an attempt goes with the attempt, whatever its end
    onAttemptEnd: dropFreshTaps,
    proposalConfig: buildProposalConfig(parts.config),
    onError,
    size: parts.config.actions.runners,
  });

  await parts.cleanup.defer(async () => {
    // The runners stop before the notebook and the memory store, which wait for each session
    // cleanup in flight, so a cleanup that waits on a stalled turn ends here and not at the limit.
    options.stopCleanups();

    await Promise.all([tasks.stop(), actions.stop()]);
  });
}

function pickHeld(readHeldToolPrefixes: (() => readonly string[]) | undefined): {
  readonly readHeldToolPrefixes?: () => readonly string[];
} {
  return readHeldToolPrefixes === undefined ? {} : { readHeldToolPrefixes };
}
