import type { Input, Resource } from '@pulumi/pulumi';

type SettingValue = string | number | boolean;

type SettingMapping = Readonly<
  Record<string, SettingValue | readonly string[] | Readonly<Record<string, string>> | null>
>;

export type NixieSetting =
  | SettingValue
  | Readonly<Record<string, SettingMapping>>
  | readonly string[]
  | readonly Readonly<Record<string, SettingValue>>[];

export interface NixieArgs {
  readonly namespace: Input<string>;

  // by release tag and digest
  readonly image: Input<string>;

  // the address your browser opens: https, with no path
  readonly origin: Input<string>;

  // the 32 bytes of the root key in base64, such as `openssl rand -base64 32` prints; without it
  // nobody can read the store or a backup, so keep a copy outside the cluster
  readonly rootKey: Input<string>;

  // the class of the data volume: a local filesystem, because nixie refuses a network one
  readonly storageClassName: Input<string>;

  // the other keys of nixie's config.yaml, such as owner_zone
  readonly settings?: Readonly<Record<string, Input<NixieSetting>>>;

  // the text of each file that a key of config.yaml names, by that key, such as impd_token_path; a
  // field of one entry in a list goes by the entry's ID, such as home_models.attic.key_path
  readonly secretFiles?: Readonly<Record<string, Input<string>>>;

  // the name of a claim that already holds a store, from a restore; the component then makes no
  // claim and installs nothing
  readonly claimName?: Input<string>;

  // what every resource the component creates waits for, such as a storage class or a namespace;
  // the type of Pulumi's own dependsOn option
  readonly dependsOn?: Input<Input<Resource>[]> | Input<Resource>;
}
