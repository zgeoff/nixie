export { apiProjections } from './api/api-projections';
export { apiConfigSchema } from './session/api-config-schema';
export { createAPIApp } from './api/create-api-app';
export { readApprovalItems } from './approval/read-approval-items';
export { createWatchRoute } from './computer/create-watch-route';
export type { WatchRoute, WatchSocketData } from './computer/create-watch-route';
export { createWatchTickets } from './computer/create-watch-tickets';
export { createEnrolmentCode } from './enrolment/create-enrolment-code';
export { createFirstEnrolmentCode } from './enrolment/create-first-enrolment-code';
export { createPasskeyState } from './passkey/passkey-state';

export {
  defaultAPISettings,
  defaultApprovalSettings,
  defaultPolicySettings,
} from './utils/default-api-settings';

export { makeHostResponder } from './host/make-host-responder';
export { readForgetBackupState } from './forget/read-forget-backup-state';
export type { KeptSession } from './kept/read-kept-sessions';
export { readKeptSessions } from './kept/read-kept-sessions';
export { readSessions } from './utils/read-sessions';
export { readAllPasskeys } from './passkey/read-all-passkeys';
export { removeRevokedPasskeys } from './passkey/remove-revoked-passkeys';
export { forgetToolName } from './proposal/read-forget-body-fields';
export { readRecordForget } from './utils/read-record-forget';
export { readRecordForgetCheck } from './record/read-record-forget-check';
export { readRecordForgetProgress } from './record/read-record-forget-progress';
export { runRecordForget } from './record/run-record-forget';
export { runActionProposalAnswer } from './proposal/run-action-proposal-answer';
export { answerLegacyProposal } from './proposal/answer-legacy-proposal';
export type { ProposalAPIContext } from './proposal/build-proposal-core-deps';
export { hostImplementer } from './host/host-implementer';
export type { DeviceStreamEvent } from './session/feature-procedures';
export type { SessionHook } from './utils/session-hooks';
export { sessionHooks } from './utils/session-hooks';
export { messageRecordKinds } from './contract/message-record-kinds';
export type { ModelKeySlot, ModelKeyWrite, ModelKeysPort } from './types';
export type { FeatureProcedures } from './session/feature-procedures';
export { apiImplementer } from './utils/api-implementer';
export { probeLiveIdentity } from './utils/probe-live-identity';
export { requireCaller } from './memory/require-caller';
export { checkAdminPasskey } from './admin/check-admin-passkey';
export { makeAdminGuard } from './admin/make-admin-guard';
export { throwAdminRefusal } from './admin/throw-admin-refusal';
export type { ChallengeFor } from './passkey/challenge-for';
export { readPendingBinding } from './passkey/read-pending-binding';
export { runComputerAction } from './computer/run-computer-action';
export { verifySessionToken } from './session/verify-session-token';
export { streamWhileOpen } from './client-lock/stream-while-open';
export { readClientLock } from './utils/read-client-lock';
export type { BodyFieldReader } from './utils/body-field-readers';
export { bodyFieldReaders } from './utils/body-field-readers';
export type { EntryChangeReader } from './utils/entry-change-readers';
export { entryChangeReaders } from './utils/entry-change-readers';
export type { InputEditor } from './utils/input-editors';
export { inputEditors } from './utils/input-editors';
export { runMandateProposalAnswer } from './proposal/run-mandate-proposal-answer';
export { updateSessionLabel } from './session/update-session-label';
export { writeKeptSessions } from './kept/write-kept-sessions';

export type {
  APIContext,
  APITables,
  APISettings,
  CleanupRecordSessions,
  ComputerWatchPort,
  ErasureStuckPort,
  RecordForgets,
  ForgetBackupState,
  HostBackups,
  HostRouterOptions,
  Identity,
  RevokeGuard,
  VaultBinder,
  ReadViewMemory,
  StuckForget,
} from './types';

export type {
  CopyAllowance,
  EntryChallenge,
  LockChallenge,
  LockReader,
  RegistrationCopy,
} from './passkey/types';

export type { APIRecordKind } from './api/api-record-kind';
export type { ProposalParts } from './proposal/build-proposal-core-deps';
export { buildApprovalsProposalConfig } from './proposal/build-approvals-proposal-config';
export { runProposalStartChecks } from './proposal/run-proposal-start-checks';
export { buildProposalCoreDeps } from './proposal/build-proposal-core-deps';
export { proposalsProjection } from './proposal/proposals-projection';
export type { RecordErasureRequest } from './record/erasure/build-record-erasable';
export { buildRecordErasable } from './record/erasure/build-record-erasable';
export type { ImageErasureRequest } from './image/erasure/build-image-erasable';
export { buildImageErasable } from './image/erasure/build-image-erasable';
export { conversationErasableDescriptor } from './erasable/conversation-erasable-descriptor';
export { imageErasableDescriptor } from './erasable/image-erasable-descriptor';
export { recordErasableDescriptor } from './erasable/record-erasable-descriptor';
export { apiRecordTopics } from './api/api-record-topics';
export { collectModuleRecordTopicMaps } from './live/collect-module-record-topic-maps';
export type { ClientRegistry, Presence } from './live/create-client-registry';
export { createClientRegistry } from './live/create-client-registry';
export type { FeatureForgettableRecordKind } from './utils/feature-forgettable-record-kind';
export { buildInputHash } from './utils/build-input-hash';
export { readClientAction } from './utils/read-client-action';
export { writeClientAction } from './utils/write-client-action';
export { resumeRefusals } from './utils/resume-refusals';
export type { ResumeRefusal, ResumeRefusalReader } from './utils/resume-refusals';
export { taskRaiseHooks } from './utils/task-raise-hooks';
export type { TaskRaiseHook } from './utils/task-raise-hooks';
export { createHostPasskeyProcedures } from './host/create-host-passkey-procedures';
export { createHostTaskProcedures } from './host/create-host-task-procedures';
export { createHostNixieProcedures } from './host/create-host-nixie-procedures';
