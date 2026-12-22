import type { MigrationFile } from '../migration/build-migrations';
import { eventLogMigration } from './0001-event-log-migration';
import { definitionsMigration } from './0002-definitions-migration';
import { sandboxesMigration } from './0003-sandboxes-migration';
import { tasksMigration } from './0004-tasks-migration';
import { actionsMigration } from './0005-actions-migration';
import { apiMigration } from './0006-api-migration';
import { memoryMigration } from './0007-memory-migration';
import { memoryWriterMigration } from './0008-memory-writer-migration';
import { memoryGateMigration } from './0009-memory-gate-migration';
import { memoryProposalMergesMigration } from './0010-memory-proposal-merges-migration';
import { memoryShortIDsMigration } from './0011-memory-short-ids-migration';
import { memoryConsolidationMigration } from './0012-memory-consolidation-migration';
import { memoryConsolidationCommentsMigration } from './0013-memory-consolidation-comments-migration';
import { memoryConsolidationSummaryMigration } from './0014-memory-consolidation-summary-migration';
import { recordAttachmentsMigration } from './0015-record-attachments-migration';
import { memoryKindsMigration } from './0016-memory-kinds-migration';
import { skillsMigration } from './0017-skills-migration';
import { memorySubjectsMigration } from './0018-memory-subjects-migration';
import { writtenSkillsMigration } from './0019-written-skills-migration';
import { skillExportsMigration } from './0020-skill-exports-migration';
import { skillExportAttemptsMigration } from './0021-skill-export-attempts-migration';
import { webFetchLinksMigration } from './0022-web-fetch-links-migration';
import { memoryUntilMigration } from './0023-memory-until-migration';
import { definitionSeedRepositoryMigration } from './0024-definition-seed-repository-migration';
import { memoryPinProposalsMigration } from './0025-memory-pin-proposals-migration';
import { promptApprovalsMigration } from './0026-prompt-approvals-migration';
import { taskMessagesMigration } from './0027-task-messages-migration';
import { momentsMigration } from './0028-moments-migration';
import { memorySensitiveMigration } from './0029-memory-sensitive-migration';
import { taskRoutesMigration } from './0030-task-routes-migration';
import { memorySubjectChangesMigration } from './0031-memory-subject-changes-migration';
import { taskControlsMigration } from './0032-task-controls-migration';
import { actionCancelMigration } from './0033-action-cancel-migration';
import { backupSetsMigration } from './0034-backup-sets-migration';
import { dropMessageRoutesMigration } from './0035-drop-message-routes-migration';
import { searchCallsMigration } from './0036-search-calls-migration';
import { webFetchPagesMigration } from './0037-web-fetch-pages-migration';
import { backupNoticesMigration } from './0038-backup-notices-migration';
import { rulesMigration } from './0039-rules-migration';
import { ruleExportsMigration } from './0040-rule-exports-migration';
import { forgottenRecordIndexMigration } from './0041-forgotten-record-index-migration';
import { knownContactsMigration } from './0042-known-contacts-migration';
import { proposalsMigration } from './0043-proposals-migration';
import { turnInputsMigration } from './0044-turn-inputs-migration';
import { pauseMigration } from './0045-pause-migration';
import { retiredRuleIDMigration } from './0046-retired-rule-id-migration';
import { captureRewrittenMigration } from './0047-capture-rewritten-migration';
import { ruleNewNamesMigration } from './0048-rule-new-names-migration';
import { webFetchFetchURLMigration } from './0049-web-fetch-fetch-url-migration';
import { taskRunsMigration } from './0050-task-runs-migration';
import { proposalAnsweredByMigration } from './0051-proposal-answered-by-migration';
import { codeFilesMigration } from './0052-code-files-migration';
import { memoryTaskRecordsMigration } from './0053-memory-task-records-migration';
import { memoryWriterRemovalMigration } from './0054-memory-writer-removal-migration';
import { passkeysMigration } from './0055-passkeys-migration';
import { memoryConsolidationRemovalMigration } from './0056-memory-consolidation-removal-migration';
import { gapTablesMigration } from './0057-gap-tables-migration';
import { actionReconciliationMigration } from './0058-action-reconciliation-migration';
import { memoryLabelsMigration } from './0059-memory-labels-migration';
import { taskDefinitionVersionsMigration } from './0060-task-definition-versions-migration';
import { memorySensitiveRemovalMigration } from './0061-memory-sensitive-removal-migration';
import { taskDefinitionsMigration } from './0062-task-definitions-migration';
import { taskDestinationPermissionMigration } from './0063-task-destination-permission-migration';
import { triggersMigration } from './0064-triggers-migration';
import { runtimeTaskDefinitionsMigration } from './0065-runtime-task-definitions-migration';
import { memoryItemKeysMigration } from './0066-memory-item-keys-migration';
import { actionInStepMigration } from './0067-action-in-step-migration';
import { memoryChangeNoticesMigration } from './0068-memory-change-notices-migration';
import { spendStopMigration } from './0069-spend-stop-migration';
import { taskYAMLTextMigration } from './0070-task-yaml-text-migration';
import { budgetsMigration } from './0071-budgets-migration';
import { remindersMigration } from './0072-reminders-migration';
import { codeFileSendsMigration } from './0073-code-file-sends-migration';
import { voidedReplyIndexMigration } from './0074-voided-reply-index-migration';
import { triggerHoldsMigration } from './0075-trigger-holds-migration';
import { imagesMigration } from './0076-images-migration';
import { devicesMigration } from './0077-devices-migration';
import { notebookMigration } from './0078-notebook-migration';
import { deviceLayoutsMigration } from './0079-device-layouts-migration';
import { deviceSavedLayoutsMigration } from './0080-device-saved-layouts-migration';
import { actionRefusalsMigration } from './0081-action-refusals-migration';
import { codingSessionsMigration } from './0082-coding-sessions-migration';
import { connectionsMigration } from './0083-connections-migration';
import { connectionConsentMigration } from './0084-connection-consent-migration';
import { wakeRulesMigration } from './0085-wake-rules-migration';
import { mailMessagesMigration } from './0086-mail-messages-migration';
import { wakeArrivalCleanupMigration } from './0087-wake-arrival-cleanup-migration';
import { callsMigration } from './0088-calls-migration';
import { spendLedgerMigration } from './0089-spend-ledger-migration';
import { spendRoutesMigration } from './0090-spend-routes-migration';
import { devicePackagesMigration } from './0091-device-packages-migration';
import { mcpMigration } from './0092-mcp-migration';
import { proposalsMcpFamilyMigration } from './0093-proposals-mcp-family-migration';
import { wakeMailboxIndexMigration } from './0094-wake-mailbox-index-migration';
import { spendProvidersMigration } from './0095-spend-providers-migration';
import { clientDevicesMigration } from './0096-client-devices-migration';
import { proposalsPromptFamilyMigration } from './0097-proposals-prompt-family-migration';
import { memoryItemErasureMigration } from './0098-memory-item-erasure-migration';
import { phoneTablesMigration } from './0099-phone-tables-migration';
import { placesMigration } from './0100-places-migration';
import { connectionAddressesMigration } from './0101-connection-addresses-migration';
import { erasureTargetIndexMigration } from './0102-erasure-target-index-migration';
import { expiredKeysMigration } from './0103-expired-keys-migration';
import { proposalFirstSeenMigration } from './0104-proposal-first-seen-migration';
import { dropKnownContactsMigration } from './0105-drop-known-contacts-migration';
import { taskWaitsMigration } from './0106-task-waits-migration';
import { actionShortIDsMigration } from './0107-action-short-ids-migration';
import { notebookRetiredMigration } from './0108-notebook-retired-migration';
import { dropDrivePickerMigration } from './0109-drop-drive-picker-migration';
import { storedCredentialsMigration } from './0110-stored-credentials-migration';
import { connectionTurnedOffMigration } from './0111-connection-turned-off-migration';
import { pushSubscriptionsMigration } from './0112-push-subscriptions-migration';
import { toolNamesMigration } from './0113-tool-names-migration';
import { vaultTablesMigration } from './0114-vault-tables-migration';
import { vaultEntryPendingMigration } from './0115-vault-entry-pending-migration';
import { lockedWrappersMigration } from './0116-locked-wrappers-migration';
import { actionTapHoldMigration } from './0117-action-tap-hold-migration';
import { walletTablesMigration } from './0118-wallet-tables-migration';
import { vaultLockMigration } from './0119-vault-lock-migration';
import { callDoNotDisturbMigration } from './0120-call-do-not-disturb-migration';
import { callRangSequenceMigration } from './0121-call-rang-sequence-migration';
import { walletInsideLimitsMigration } from './0122-wallet-inside-limits-migration';
import { ruleTaskNamesMigration } from './0123-rule-task-names-migration';
import { workerRecordsPurgeMigration } from './0124-worker-records-purge-migration';
import { suggestedRuleChecksMigration } from './0125-suggested-rule-checks-migration';
import { memorySourcesMigration } from './0126-memory-sources-migration';
import { deviceContentCopiesMigration } from './0127-device-content-copies-migration';
import { notebookChecklistsMigration } from './0128-notebook-checklists-migration';
import { toolResultParentIndexMigration } from './0129-tool-result-parent-index-migration';
import { projectsMigration } from './0130-projects-migration';
import { widgetsMigration } from './0131-widgets-migration';
import { clientLocksMigration } from './0132-client-locks-migration';
import { surroundingsPurgeMigration } from './0133-surroundings-purge-migration';

// Every migration file in number order. A new migration file adds its import and its line here.
export const migrationFiles: readonly MigrationFile[] = [
  { fileName: '0001-event-log-migration.ts', module: { eventLogMigration } },
  { fileName: '0002-definitions-migration.ts', module: { definitionsMigration } },
  { fileName: '0003-sandboxes-migration.ts', module: { sandboxesMigration } },
  { fileName: '0004-tasks-migration.ts', module: { tasksMigration } },
  { fileName: '0005-actions-migration.ts', module: { actionsMigration } },
  { fileName: '0006-api-migration.ts', module: { apiMigration } },
  { fileName: '0007-memory-migration.ts', module: { memoryMigration } },
  { fileName: '0008-memory-writer-migration.ts', module: { memoryWriterMigration } },
  { fileName: '0009-memory-gate-migration.ts', module: { memoryGateMigration } },
  {
    fileName: '0010-memory-proposal-merges-migration.ts',
    module: { memoryProposalMergesMigration },
  },
  { fileName: '0011-memory-short-ids-migration.ts', module: { memoryShortIDsMigration } },
  { fileName: '0012-memory-consolidation-migration.ts', module: { memoryConsolidationMigration } },
  {
    fileName: '0013-memory-consolidation-comments-migration.ts',
    module: { memoryConsolidationCommentsMigration },
  },
  {
    fileName: '0014-memory-consolidation-summary-migration.ts',
    module: { memoryConsolidationSummaryMigration },
  },
  { fileName: '0015-record-attachments-migration.ts', module: { recordAttachmentsMigration } },
  { fileName: '0016-memory-kinds-migration.ts', module: { memoryKindsMigration } },
  { fileName: '0017-skills-migration.ts', module: { skillsMigration } },
  { fileName: '0018-memory-subjects-migration.ts', module: { memorySubjectsMigration } },
  { fileName: '0019-written-skills-migration.ts', module: { writtenSkillsMigration } },
  { fileName: '0020-skill-exports-migration.ts', module: { skillExportsMigration } },
  { fileName: '0021-skill-export-attempts-migration.ts', module: { skillExportAttemptsMigration } },
  { fileName: '0022-web-fetch-links-migration.ts', module: { webFetchLinksMigration } },
  { fileName: '0023-memory-until-migration.ts', module: { memoryUntilMigration } },
  {
    fileName: '0024-definition-seed-repository-migration.ts',
    module: { definitionSeedRepositoryMigration },
  },
  { fileName: '0025-memory-pin-proposals-migration.ts', module: { memoryPinProposalsMigration } },
  { fileName: '0026-prompt-approvals-migration.ts', module: { promptApprovalsMigration } },
  { fileName: '0027-task-messages-migration.ts', module: { taskMessagesMigration } },
  { fileName: '0028-moments-migration.ts', module: { momentsMigration } },
  { fileName: '0029-memory-sensitive-migration.ts', module: { memorySensitiveMigration } },
  { fileName: '0030-task-routes-migration.ts', module: { taskRoutesMigration } },
  {
    fileName: '0031-memory-subject-changes-migration.ts',
    module: { memorySubjectChangesMigration },
  },
  { fileName: '0032-task-controls-migration.ts', module: { taskControlsMigration } },
  { fileName: '0033-action-cancel-migration.ts', module: { actionCancelMigration } },
  { fileName: '0034-backup-sets-migration.ts', module: { backupSetsMigration } },
  { fileName: '0035-drop-message-routes-migration.ts', module: { dropMessageRoutesMigration } },
  { fileName: '0036-search-calls-migration.ts', module: { searchCallsMigration } },
  { fileName: '0037-web-fetch-pages-migration.ts', module: { webFetchPagesMigration } },
  { fileName: '0038-backup-notices-migration.ts', module: { backupNoticesMigration } },
  { fileName: '0039-rules-migration.ts', module: { rulesMigration } },
  { fileName: '0040-rule-exports-migration.ts', module: { ruleExportsMigration } },
  {
    fileName: '0041-forgotten-record-index-migration.ts',
    module: { forgottenRecordIndexMigration },
  },
  { fileName: '0042-known-contacts-migration.ts', module: { knownContactsMigration } },
  { fileName: '0043-proposals-migration.ts', module: { proposalsMigration } },
  { fileName: '0044-turn-inputs-migration.ts', module: { turnInputsMigration } },
  { fileName: '0045-pause-migration.ts', module: { pauseMigration } },
  { fileName: '0046-retired-rule-id-migration.ts', module: { retiredRuleIDMigration } },
  { fileName: '0047-capture-rewritten-migration.ts', module: { captureRewrittenMigration } },
  { fileName: '0048-rule-new-names-migration.ts', module: { ruleNewNamesMigration } },
  { fileName: '0049-web-fetch-fetch-url-migration.ts', module: { webFetchFetchURLMigration } },
  { fileName: '0050-task-runs-migration.ts', module: { taskRunsMigration } },
  { fileName: '0051-proposal-answered-by-migration.ts', module: { proposalAnsweredByMigration } },
  { fileName: '0052-code-files-migration.ts', module: { codeFilesMigration } },
  { fileName: '0053-memory-task-records-migration.ts', module: { memoryTaskRecordsMigration } },
  { fileName: '0054-memory-writer-removal-migration.ts', module: { memoryWriterRemovalMigration } },
  { fileName: '0055-passkeys-migration.ts', module: { passkeysMigration } },
  {
    fileName: '0056-memory-consolidation-removal-migration.ts',
    module: { memoryConsolidationRemovalMigration },
  },
  { fileName: '0057-gap-tables-migration.ts', module: { gapTablesMigration } },
  {
    fileName: '0058-action-reconciliation-migration.ts',
    module: { actionReconciliationMigration },
  },
  { fileName: '0059-memory-labels-migration.ts', module: { memoryLabelsMigration } },
  {
    fileName: '0060-task-definition-versions-migration.ts',
    module: { taskDefinitionVersionsMigration },
  },
  {
    fileName: '0061-memory-sensitive-removal-migration.ts',
    module: { memorySensitiveRemovalMigration },
  },
  { fileName: '0062-task-definitions-migration.ts', module: { taskDefinitionsMigration } },
  {
    fileName: '0063-task-destination-permission-migration.ts',
    module: { taskDestinationPermissionMigration },
  },
  { fileName: '0064-triggers-migration.ts', module: { triggersMigration } },
  {
    fileName: '0065-runtime-task-definitions-migration.ts',
    module: { runtimeTaskDefinitionsMigration },
  },
  { fileName: '0066-memory-item-keys-migration.ts', module: { memoryItemKeysMigration } },
  { fileName: '0067-action-in-step-migration.ts', module: { actionInStepMigration } },
  { fileName: '0068-memory-change-notices-migration.ts', module: { memoryChangeNoticesMigration } },
  { fileName: '0069-spend-stop-migration.ts', module: { spendStopMigration } },
  { fileName: '0070-task-yaml-text-migration.ts', module: { taskYAMLTextMigration } },
  { fileName: '0071-budgets-migration.ts', module: { budgetsMigration } },
  { fileName: '0072-reminders-migration.ts', module: { remindersMigration } },
  { fileName: '0073-code-file-sends-migration.ts', module: { codeFileSendsMigration } },
  { fileName: '0074-voided-reply-index-migration.ts', module: { voidedReplyIndexMigration } },
  { fileName: '0075-trigger-holds-migration.ts', module: { triggerHoldsMigration } },
  { fileName: '0076-images-migration.ts', module: { imagesMigration } },
  { fileName: '0077-devices-migration.ts', module: { devicesMigration } },
  { fileName: '0078-notebook-migration.ts', module: { notebookMigration } },
  { fileName: '0079-device-layouts-migration.ts', module: { deviceLayoutsMigration } },
  { fileName: '0080-device-saved-layouts-migration.ts', module: { deviceSavedLayoutsMigration } },
  { fileName: '0081-action-refusals-migration.ts', module: { actionRefusalsMigration } },
  { fileName: '0082-coding-sessions-migration.ts', module: { codingSessionsMigration } },
  { fileName: '0083-connections-migration.ts', module: { connectionsMigration } },
  { fileName: '0084-connection-consent-migration.ts', module: { connectionConsentMigration } },
  { fileName: '0085-wake-rules-migration.ts', module: { wakeRulesMigration } },
  { fileName: '0086-mail-messages-migration.ts', module: { mailMessagesMigration } },
  { fileName: '0087-wake-arrival-cleanup-migration.ts', module: { wakeArrivalCleanupMigration } },
  { fileName: '0088-calls-migration.ts', module: { callsMigration } },
  { fileName: '0089-spend-ledger-migration.ts', module: { spendLedgerMigration } },
  { fileName: '0090-spend-routes-migration.ts', module: { spendRoutesMigration } },
  { fileName: '0091-device-packages-migration.ts', module: { devicePackagesMigration } },
  { fileName: '0092-mcp-migration.ts', module: { mcpMigration } },
  { fileName: '0093-proposals-mcp-family-migration.ts', module: { proposalsMcpFamilyMigration } },
  { fileName: '0094-wake-mailbox-index-migration.ts', module: { wakeMailboxIndexMigration } },
  { fileName: '0095-spend-providers-migration.ts', module: { spendProvidersMigration } },
  { fileName: '0096-client-devices-migration.ts', module: { clientDevicesMigration } },
  {
    fileName: '0097-proposals-prompt-family-migration.ts',
    module: { proposalsPromptFamilyMigration },
  },
  { fileName: '0098-memory-item-erasure-migration.ts', module: { memoryItemErasureMigration } },
  { fileName: '0099-phone-tables-migration.ts', module: { phoneTablesMigration } },
  { fileName: '0100-places-migration.ts', module: { placesMigration } },
  { fileName: '0101-connection-addresses-migration.ts', module: { connectionAddressesMigration } },
  { fileName: '0102-erasure-target-index-migration.ts', module: { erasureTargetIndexMigration } },
  { fileName: '0103-expired-keys-migration.ts', module: { expiredKeysMigration } },
  { fileName: '0104-proposal-first-seen-migration.ts', module: { proposalFirstSeenMigration } },
  { fileName: '0105-drop-known-contacts-migration.ts', module: { dropKnownContactsMigration } },
  { fileName: '0106-task-waits-migration.ts', module: { taskWaitsMigration } },
  { fileName: '0107-action-short-ids-migration.ts', module: { actionShortIDsMigration } },
  { fileName: '0108-notebook-retired-migration.ts', module: { notebookRetiredMigration } },
  { fileName: '0109-drop-drive-picker-migration.ts', module: { dropDrivePickerMigration } },
  { fileName: '0110-stored-credentials-migration.ts', module: { storedCredentialsMigration } },
  {
    fileName: '0111-connection-turned-off-migration.ts',
    module: { connectionTurnedOffMigration },
  },
  { fileName: '0112-push-subscriptions-migration.ts', module: { pushSubscriptionsMigration } },
  { fileName: '0113-tool-names-migration.ts', module: { toolNamesMigration } },
  { fileName: '0114-vault-tables-migration.ts', module: { vaultTablesMigration } },
  {
    fileName: '0115-vault-entry-pending-migration.ts',
    module: { vaultEntryPendingMigration },
  },
  { fileName: '0116-locked-wrappers-migration.ts', module: { lockedWrappersMigration } },
  { fileName: '0117-action-tap-hold-migration.ts', module: { actionTapHoldMigration } },
  { fileName: '0118-wallet-tables-migration.ts', module: { walletTablesMigration } },
  { fileName: '0119-vault-lock-migration.ts', module: { vaultLockMigration } },
  {
    fileName: '0120-call-do-not-disturb-migration.ts',
    module: { callDoNotDisturbMigration },
  },
  {
    fileName: '0121-call-rang-sequence-migration.ts',
    module: { callRangSequenceMigration },
  },
  {
    fileName: '0122-wallet-inside-limits-migration.ts',
    module: { walletInsideLimitsMigration },
  },
  {
    fileName: '0123-rule-task-names-migration.ts',
    module: { ruleTaskNamesMigration },
  },
  {
    fileName: '0124-worker-records-purge-migration.ts',
    module: { workerRecordsPurgeMigration },
  },
  {
    fileName: '0125-suggested-rule-checks-migration.ts',
    module: { suggestedRuleChecksMigration },
  },
  {
    fileName: '0126-memory-sources-migration.ts',
    module: { memorySourcesMigration },
  },
  {
    fileName: '0127-device-content-copies-migration.ts',
    module: { deviceContentCopiesMigration },
  },
  { fileName: '0128-notebook-checklists-migration.ts', module: { notebookChecklistsMigration } },
  {
    fileName: '0129-tool-result-parent-index-migration.ts',
    module: { toolResultParentIndexMigration },
  },
  { fileName: '0130-projects-migration.ts', module: { projectsMigration } },
  { fileName: '0131-widgets-migration.ts', module: { widgetsMigration } },
  { fileName: '0132-client-locks-migration.ts', module: { clientLocksMigration } },
  { fileName: '0133-surroundings-purge-migration.ts', module: { surroundingsPurgeMigration } },
];
