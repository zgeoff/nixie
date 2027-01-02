export { parseSites } from './binding/parse-sites.ts';
export type { SealedSecret } from '@heynixie/kernel';
export { parseBase64url } from './key-holder/parse-base64url.ts';
export type { KeyHolder, ValueKey } from './key-holder/types.ts';
export { isSecretInText } from './scan/is-secret-in-text.ts';
export { withSecrets } from './sealed/with-secrets.ts';
export { SecretRefusedError } from './secret-refused-error.ts';

export type {
  DefaultSignIn,
  KeptSecret,
  PutResult,
  PutSecret,
  PutTx,
  RemoveOptions,
  RemovedSecret,
  SealableHandle,
  ScopedHandle,
  SecretHandle,
  SecretOptions,
  SecretsList,
} from './service/attach-use.ts';

export type { FillRequest } from './sealed/types.ts';
export type { SecretsService } from './service/types.ts';
export { isApprovedBinding } from './service/is-approved-binding.ts';
export { secrets } from './service/secrets.ts';
export type { SignInHandle } from './service/build-sign-in-use.ts';

export type {
  BeginSignIn,
  BegunSignIn,
  ChangedSignIn,
  FailedSignIn,
  FinishedSignIn,
  SignInBrowsers,
  SignInFailure,
  SignInOptions,
  SignInRefusal,
  SignInReturn,
  SignedIn,
} from './sign-in/types.ts';

export type { PasswordLimits, Sites } from './types.ts';
export type { FillPage, FillReport, FoundPage, OpenedFill } from './use/types.ts';
