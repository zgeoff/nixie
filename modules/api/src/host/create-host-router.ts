import { hostContract } from '@heynixie/contract';
import { checkPromptProposal } from '@heynixie/definitions';
import { ORPCError, implement, os } from '@orpc/server';
import { createHostMcpOffProcedures } from '../session/create-host-mcp-off-procedures';
import { createHostSpendOffProcedures } from '../session/create-host-spend-off-procedures';
import type { HostRouterOptions } from '../types';
import { createHostActionProcedures } from './create-host-action-procedures';
import { createHostBackupProcedures } from './create-host-backup-procedures';
import { createHostBudgetProcedures } from './create-host-budget-procedures';
import { createHostDefinitionProcedures } from './create-host-definition-procedures';
import { createHostItemProcedures } from './create-host-item-procedures';
import { createHostLogProcedures } from './create-host-log-procedures';
import { createHostMandateProcedures } from './create-host-mandate-procedures';
import { createHostNixieProcedures } from './create-host-nixie-procedures';
import { createHostPasskeyProcedures } from './create-host-passkey-procedures';
import { createHostPlaceProcedures } from './create-host-place-procedures';
import { createHostPromptProposalProcedures } from './create-host-prompt-proposal-procedures';
import { createHostProposalProcedures } from './create-host-proposal-procedures';
import { createHostRecoveryProcedures } from './create-host-recovery-procedures';
import { createHostRuleProcedures } from './create-host-rule-procedures';
import { createHostSessionProcedures } from './create-host-session-procedures';
import { createHostSkillProposalProcedures } from './create-host-skill-proposal-procedures';
import { createHostSubjectsProcedure } from './create-host-subjects-procedure';
import { createHostTaskProcedures } from './create-host-task-procedures';
import { createHostTurnInputProcedures } from './create-host-turn-input-procedures';
import { createHostWrittenSkillProcedures } from './create-host-written-skill-procedures';
import { hostImplementer } from './host-implementer';

export function createHostRouter(options: HostRouterOptions) {
  const skillContext = { ...options.context, runInForceSeed: options.runInForceSeed };

  const promptContext = {
    ...options.context,
    readInForce: options.readInForce,
    checkProposal: checkPromptProposal,
    wakeExports: options.wakeExports,
  };

  const gated = os.middleware((middleware) =>
    options.gate.runCall(
      () => Promise.resolve(middleware.next()),
      () => Promise.reject(new ORPCError('SERVICE_UNAVAILABLE', { message: 'nixie is resetting' })),
    ),
  );

  // Each procedure already carries the middleware that keeps an error's reason, and oRPC runs a
  // middleware once for each builder that adds it, so the router is built on the bare contract.
  const bareImplementer = implement(hostContract);

  return bareImplementer.router({
    reset: hostImplementer.reset.handler(() => options.runReset()),
    resetConversations: hostImplementer.resetConversations.handler(() =>
      options.runConversationReset(),
    ),
    nixie: bareImplementer.nixie.use(gated).router(createHostNixieProcedures(options.context)),
    spend: bareImplementer.spend
      .use(gated)
      .router(
        (options.context.readFeatureProcedures?.().hostSpend ?? createHostSpendOffProcedures)(
          options.context,
        ),
      ),
    recovery: bareImplementer.recovery
      .use(gated)
      .router(createHostRecoveryProcedures(options.context)),
    backups: bareImplementer.backups
      .use(gated)
      .router(createHostBackupProcedures(options.readBackups)),
    log: bareImplementer.log
      .use(gated)
      .router(createHostLogProcedures(options.context, options.decide)),
    tasks: bareImplementer.tasks.use(gated).router(createHostTaskProcedures(options.context)),
    sessions: bareImplementer.sessions
      .use(gated)
      .router(createHostSessionProcedures(options.context)),
    passkeys: bareImplementer.passkeys
      .use(gated)
      .router(createHostPasskeyProcedures(options.context)),
    memory: bareImplementer.memory.use(gated).router({
      proposals: createHostProposalProcedures(options.readMemory),
      items: createHostItemProcedures(options.context, options.readMemory),
      subjects: createHostSubjectsProcedure(options.readMemory),
    }),
    skills: bareImplementer.skills.use(gated).router({
      proposals: createHostSkillProposalProcedures(skillContext),
      written: createHostWrittenSkillProcedures(skillContext),
    }),
    rules: bareImplementer.rules
      .use(gated)
      .router(
        createHostRuleProcedures(
          { ...options.context, runInForceSeed: options.runInForceSeed },
          options.readDefinitions,
        ),
      ),
    mandates: bareImplementer.mandates
      .use(gated)
      .router(
        createHostMandateProcedures({ ...options.context, runInForceSeed: options.runInForceSeed }),
      ),
    mcp: bareImplementer.mcp
      .use(gated)
      .router(
        (options.context.readFeatureProcedures?.().hostMcp ?? createHostMcpOffProcedures)(
          options.context,
        ),
      ),
    budgets: bareImplementer.budgets.use(gated).router(createHostBudgetProcedures(options.context)),
    definitions: bareImplementer.definitions
      .use(gated)
      .router(createHostDefinitionProcedures(options.readDefinitions)),
    actions: bareImplementer.actions.use(gated).router(createHostActionProcedures(options.context)),
    places: bareImplementer.places.use(gated).router(createHostPlaceProcedures(options.readPlaces)),
    turnInputs: bareImplementer.turnInputs
      .use(gated)
      .router(createHostTurnInputProcedures(options.turnInputs)),
    prompts: bareImplementer.prompts.use(gated).router({
      proposals: createHostPromptProposalProcedures(promptContext),
    }),
  });
}
