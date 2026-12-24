export type { SealedSecret } from '@heynixie/kernel';
export { withSecrets } from './sealed/with-secrets.ts';
export { SecretRefusedError } from './secret-refused-error.ts';

export type {
  DefaultSignIn,
  KeptSecret,
  PutSecret,
  RemovedSecret,
  SecretHandle,
  SecretOptions,
  SecretsList,
  SignIn,
  Sites,
} from './service/attach-use.ts';

export type { MountedSecret } from './service/build-mounted-use.ts';
export type { SecretsService } from './service/types.ts';
export { secrets } from './service/secrets.ts';
export type { SignInHandle } from './service/build-sign-in-use.ts';

export type {
  BeginSignIn,
  BegunSignIn,
  ChangedSignIn,
  FailedSignIn,
  FinishSignIn,
  FinishedSignIn,
  SignInBrowsers,
  SignInFailure,
  SignInOptions,
  SignInRefusal,
  SignInReturn,
  SignedIn,
} from './sign-in/types.ts';
