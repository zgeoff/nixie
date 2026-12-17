import type { ConversionItem } from '@heynixie/v1-import/extension';

// The input of models.set-profile for one v1 profile.
export interface ProfileChange {
  readonly profileID: string;
  readonly input: Readonly<Record<string, unknown>>;

  // fields v2 can't hold, applied without them and listed by name
  readonly dropped: readonly string[];

  // v1 set no prices, so v2 can't price its replies
  readonly isUnpriced: boolean;
}

export interface ModelsConversion {
  readonly profiles: readonly ProfileChange[];
  readonly roles: { readonly conversation: string | null; readonly task: string | null };
  readonly unrepresentable: readonly ConversionItem[];
}
