import { makeQueueRunnerActions } from '@heynixie/actions';
import type { APIContext, APISettings } from '@heynixie/api';
import {
  buildProposalCoreDeps,
  createClientRegistry,
  createPasskeyState,
  defaultAPISettings,
} from '@heynixie/api';
import { buildBuiltInBudgets } from '@heynixie/budgets';
import { callBudgetName } from '@heynixie/calls';
import { listCodeFiles, readCodeFileBytes, readCodeFileEntry } from '@heynixie/connectors/code';
import type { FeatureID } from '@heynixie/contract';
import {
  checkPromptProposal,
  makeReadDefinitionRunPolicy,
  probeTaskAuthorityMoved,
  readDefinitionNotices,
  readDefinitionVersion,
  readDefinitionsInForce,
} from '@heynixie/definitions';
import type { Writer } from '@heynixie/log/storage';
import type { ModelMeter, PlanLoginsHolder } from '@heynixie/models';
import { withdrawOpenProposalsInTransaction } from '@heynixie/proposals';
import type { DisplayRates, SpendContext, SpendTurnLimits } from '@heynixie/spend';
import type { TaskRunnerRegistry } from '@heynixie/tasks/runner';
import type { RunSettings } from '@heynixie/tasks/runs';
import type { TaskLimits } from '@heynixie/tasks/task';
import { readDefinitionNextFire } from '@heynixie/triggers/source';
import { paidToolBudgets } from '../budget/paid-tool-names';
import type { Contribution } from '../feature/types';
import type { InForce } from '../types';
import { bodyFieldReader } from './body-field-reader';
import { buildServerLog } from './build-server-log';
import { entryChangeReader } from './entry-change-reader';
import { makeReadZone } from './make-read-zone';

export interface ServerContext {
  readonly apiContext: APIContext;

  // the spending stop's context, or null without spendStop
  readonly spendContext: SpendContext | null;
  readonly inForce: InForce;
}

export interface ServerContextOptions {
  readonly contributions: readonly Contribution[];
  readonly runSettings: RunSettings;
  readonly runners: TaskRunnerRegistry;

  // the limits that a definition's task run takes for each one its file leaves out
  readonly taskRunLimits: TaskLimits;

  // the zone that 'owner' resolves to until the owner has sent a message that carries one
  readonly defaultZone: string;
  readonly settings?: APISettings;

  // the features that are on, which nixie.read reports
  readonly features: readonly FeatureID[];

  // the gateway and the turn limits of the spending stop, or absent without spendStop
  readonly spend?: {
    readonly gateway: ModelMeter;
    readonly limits: SpendTurnLimits;
    readonly planLogins: PlanLoginsHolder;
    readonly display: DisplayRates | null;
  };
}

export async function createServerContext(
  writer: Writer,
  deploymentKey: CryptoKey,
  options: ServerContextOptions,
): Promise<ServerContext> {
  const current = { inForce: await readDefinitionsInForce(writer.db) };

  const inForce: InForce = {
    read: () => current.inForce,
    set: (next) => {
      current.inForce = next;
    },
  };

  const log = buildServerLog(writer, deploymentKey);
  const definitions = () => ({ snapshotHash: inForce.read()?.snapshotHash ?? '' });
  const callBudgets = options.features.includes('voice') ? [callBudgetName] : [];

  const budgets = {
    log,
    clock: writer.clock,
    zone: options.defaultZone,
    definitions,
    builtIn: () => [...paidToolBudgets, ...buildBuiltInBudgets(callBudgets)],
  };

  const spendContext: SpendContext | null =
    options.spend === undefined
      ? null
      : {
          gateway: options.spend.gateway,
          log,
          clock: writer.clock,
          zone: options.defaultZone,
          limits: options.spend.limits,
          definitions,
          planLogins: options.spend.planLogins,
          ...(options.spend.display === null ? {} : { display: options.spend.display }),
        };

  const apiContext: APIContext = {
    bodyFieldReaders: bodyFieldReader.collect(options.contributions),
    entryChangeReaders: entryChangeReader.collect(options.contributions),
    log,
    clock: writer.clock,
    definitions,
    budgets,
    runSettings: options.runSettings,
    runners: options.runners,
    queueRunnerActions: makeQueueRunnerActions({ log, clock: writer.clock, definitions }),
    readDefinitionVersion,
    readDefinitionRunPolicy: makeReadDefinitionRunPolicy(options.taskRunLimits),
    readDefinitionNextFire: (db, definitionID) =>
      readDefinitionNextFire(db, makeReadZone(writer, db, options.defaultZone), definitionID),
    readDefinitionNotices: (db, changeIDs) =>
      readDefinitionNotices(db, changeIDs, {
        now: writer.clock.now(),
        readZone: makeReadZone(writer, db, options.defaultZone),
      }),
    settings: options.settings ?? defaultAPISettings,
    features: options.features,
    files: {
      readEntry: (fileID) => readCodeFileEntry(log, fileID),
      readBytes: (row) => readCodeFileBytes(log, row),
      list: (listOptions) => listCodeFiles(log, listOptions),
    },
    passkeys: createPasskeyState(),
    clients: createClientRegistry({ clock: writer.clock }),
    readZone: makeReadZone(writer, writer.db, options.defaultZone),
    withdrawTaskProposals: async (tx, taskID) => {
      const deps = buildProposalCoreDeps(apiContext, {
        readMemory: () => null,
        findPrompts: () => ({
          readInForce: () => inForce.read(),
          checkProposal: checkPromptProposal,
        }),
        runInForceSeed: () => Promise.resolve(),
      });

      await withdrawOpenProposalsInTransaction(deps, tx, taskID);
    },
    probeAuthorityMoved: probeTaskAuthorityMoved,
  };

  return { inForce, spendContext, apiContext };
}
