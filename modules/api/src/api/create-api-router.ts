import type { DefinitionsContext } from '@heynixie/definitions';
import { createAdminProcedures } from '../admin/create-admin-procedures';
import { createApprovalProcedures } from '../approval/create-approval-procedures';
import { createComputerProcedures } from '../computer/create-computer-procedures';
import { createConnectionProcedures } from '../connection/create-connection-procedures';
import { createDefinitionProcedures } from '../definition/create-definition-procedures';
import { createWrittenSkillProcedures } from '../definition/create-written-skill-procedures';
import { createSignOutProcedure } from '../device/create-sign-out-procedure';
import { createErasureProcedures } from '../erasure/create-erasure-procedures';
import { createFilesProcedures } from '../file/create-files-procedures';
import { createImagesProcedures } from '../image/create-images-procedures';
import { createLiveProcedures } from '../live/create-live-procedures';
import { createMemoryProcedures } from '../memory/create-memory-procedures';
import { createMemoryViewRouter } from '../memory/create-memory-view-router';
import { createNotebookProcedures } from '../notebook/create-notebook-procedures';
import { createPasskeyProcedures } from '../passkey/create-passkey-procedures';
import { createNixieProcedures } from '../pause/create-nixie-procedures';
import { createRecoveryProcedures } from '../pause/create-recovery-procedures';
import { createPlaceProcedures } from '../place/create-place-procedures';
import type { ProposalParts } from '../proposal/build-proposal-core-deps';
import { createPushProcedures } from '../push/create-push-procedures';
import { createConversationProcedures } from '../record/create-conversation-procedures';
import { createRecordProcedures } from '../record/create-record-procedures';
import { createReminderProcedures } from '../reminder/create-reminder-procedures';
import { createMandateProcedures } from '../rule/create-mandate-procedures';
import { createRuleProcedures } from '../rule/create-rule-procedures';
import { createCallsOffProcedures } from '../session/create-calls-off-procedures';
import { createDevicesOffProcedures } from '../session/create-devices-off-procedures';
import { createMcpOffProcedures } from '../session/create-mcp-off-procedures';
import { createSessionProcedures } from '../session/create-session-procedures';
import { createSpendOffProcedures } from '../session/create-spend-off-procedures';
import { createVaultOffProcedures } from '../session/create-vault-off-procedures';
import { createWalletOffProcedures } from '../session/create-wallet-off-procedures';
import { createSurroundingsProcedures } from '../surroundings/create-surroundings-procedures';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';
import { createBackupProcedures } from './create-backup-procedures';
import { createEnrolProcedure } from './create-enrol-procedure';
import { createRevokeProcedure } from './create-revoke-procedure';
import { createTaskProcedures } from './create-task-procedures';
import { createViewProcedures } from './create-view-procedures';

export function createAPIRouter(
  context: APIContext,
  parts: ProposalParts,
  readDefinitions: () => DefinitionsContext | null,
) {
  const views = createViewProcedures(context);

  return apiImplementer.router({
    admin: createAdminProcedures(context),
    approvals: createApprovalProcedures(context, { ...parts, readDefinitions }),
    backups: createBackupProcedures(context),
    calls: (context.readFeatureProcedures?.().calls ?? createCallsOffProcedures)(context),
    computer: createComputerProcedures(context),
    connections: createConnectionProcedures(context),
    mcp: (context.readFeatureProcedures?.().mcp ?? createMcpOffProcedures)(context),
    conversation: createConversationProcedures(context),
    definitions: {
      ...createDefinitionProcedures(context, readDefinitions),
      ...createWrittenSkillProcedures({
        ...context,
        runInForceSeed: async () => {
          await parts.runInForceSeed();
        },
      }),
      ...views.definitions,
    },
    devices: (context.readFeatureProcedures?.().devices ?? createDevicesOffProcedures)(context),
    erasure: createErasureProcedures(context),
    files: createFilesProcedures(context),
    images: createImagesProcedures(context),
    memory: {
      ...createMemoryProcedures(context),
      ...createMemoryViewRouter(context, parts.readMemory),
    },
    nixie: createNixieProcedures(context),
    notebook: createNotebookProcedures(context),
    spend: (context.readFeatureProcedures?.().spend ?? createSpendOffProcedures)(context),
    vault: (context.readFeatureProcedures?.().vault ?? createVaultOffProcedures)(context),
    wallet: (context.readFeatureProcedures?.().wallet ?? createWalletOffProcedures)(context),
    live: createLiveProcedures(context),
    records: createRecordProcedures(context),
    passkeys: createPasskeyProcedures(context),
    push: createPushProcedures(context),
    places: createPlaceProcedures(context, parts.readPlaces),
    recovery: createRecoveryProcedures(context),
    reminders: createReminderProcedures(context),
    rules: {
      ...createRuleProcedures(
        { ...context, runInForceSeed: parts.runInForceSeed },
        readDefinitions,
      ),
      ...createMandateProcedures({ ...context, runInForceSeed: parts.runInForceSeed }),
    },
    sessions: {
      enrol: createEnrolProcedure(context),
      revoke: createRevokeProcedure(context),
      signOut: createSignOutProcedure(context),
      ...createSessionProcedures(context),
    },
    surroundings: createSurroundingsProcedures(context),
    tasks: { ...createTaskProcedures(context), ...views.tasks },
    triggers: views.triggers,
  });
}
