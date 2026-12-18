export { makeBoundFetch, type BoundFetchPlan } from './fetch/make-bound-fetch.ts';
export { createSecretScrub, type SecretScrubOptions } from './scrub/create-secret-scrub.ts';
export { SecretRefusedError } from './secret-refused-error.ts';
export { parseSecretRef, secretsFor, type SecretsFactory } from './stored/secrets-for.ts';

export type {
  Binding,
  BoundFetch,
  CardPart,
  HttpMethod,
  HttpSend,
  Placement,
  SecretRead,
  SecretScrub,
  SecretSource,
} from './types.ts';

export type {
  SecretAuditLine,
  SecretHead,
  ReadWork,
  SecretRef,
  SecretReplace,
  SecretsScope,
  SecretsTables,
  StoredSecrets,
} from './stored/types.ts';

export {
  createSecretDoor,
  type SecretDoor,
  type SecretDoorPlan,
  type SecretUses,
} from './use/create-secret-door.ts';

export type { Tap } from './use/create-held-keys.ts';
export { lockValue } from './use/lock-value.ts';

export type {
  Browser,
  BrowserPage,
  FillRequest,
  LastSource,
  LeavingRequest,
  Network,
  OAuthGrant,
  OpenBrowser,
  PageChecks,
  SecretOwner,
  SecretSlot,
  SecretSocket,
  SecretUse,
  TypeReport,
  TypeRequest,
} from './use/types.ts';

export { secret, type HeldSecret, type SecretOptions } from './service/secret.ts';
export type { Ending, NewSecret, OwnGrant } from './service/secret.ts';
export { secrets, type SecretsOptions, type SecretsService } from './service/secrets.ts';
