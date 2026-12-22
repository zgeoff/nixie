export type { SealedSecret } from './sealed/create-sealed-secret.ts';
export type { FetchInitWithSecret, FetchWithSecret } from './sealed/types.ts';
export { withSecrets, type NetworkWithSecrets } from './sealed/with-secrets.ts';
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

export { secrets } from './service/secrets.ts';
