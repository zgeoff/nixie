import type { ConversionItem } from '@heynixie/v1-import/extension';

// What one v1 profile comes to: a model of one of v2's providers.
export interface ProfileChoice {
  readonly profileID: string;
  readonly choice: { readonly provider: string; readonly model: unknown; readonly effort: string };

  // fields v2 can't hold, applied without them and listed by name
  readonly dropped: readonly string[];
}

export interface ModelsConversion {
  readonly profiles: readonly ProfileChoice[];
  readonly roles: { readonly conversation: string | null; readonly task: string | null };
  readonly unrepresentable: readonly ConversionItem[];
}
