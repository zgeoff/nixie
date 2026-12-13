export type { DatabaseHeldBackend } from '../../backend/create-database-held-backend';
export { createDatabaseHeldBackend } from '../../backend/create-database-held-backend';
export { connectionErasableDescriptor } from '../../erasure/connection-erasable-descriptor';
export type { ConnectionErasureRequest } from '../../erasure/start-connection-erasure';
export type { ConnectionRecordKind } from '../../record/connection-record-kind';
export { connectionRecordTopics } from '../../record/connection-record-topics';
export { revocationRecordedCodec } from '../../record/revocation-recorded-codec';

export type {
  AttentionConnection,
  AttentionStatus,
  ConnectionIdentity,
  FailingReason,
  StatusEvent,
  StatusEventRange,
} from '../../status/types';

export type { Connections, ConnectionsOptions, ConnectionsPort } from '../../start-connections';
export { startConnections } from '../../start-connections';
export { buildConnectionListTool } from '../../connection/build-connection-list-tool';
export { probeConnectionEnabled } from '../../connection/probe-connection-enabled';
export { readLiveAddressRefs } from '../../connection/read-live-address-refs';
export { readOwnerAddress } from '../../connection/read-owner-address';

export type {
  BackendHooks,
  ConnectionContext,
  ConnectionState,
  ConnectionMissingScope,
  ConnectionTables,
  ConsentSignIn,
  FinishConsentInput,
  FinishConsentResult,
  ForgetConnectionResult,
  TurnConnectionResult,
  ForgetState,
  ListedConnection,
  OperationAttempt,
  RegisterClientResult,
  RegisteredClient,
  RemoveClientResult,
  SetupReply,
  StartConsentInput,
  StartConsentResult,
  ToolScope,
  ToolScopeConnection,
} from '../../types';
