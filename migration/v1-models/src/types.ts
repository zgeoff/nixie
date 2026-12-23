import type { ConversionItem } from '@heynixie/v1-import/extension';

// One input of models.choose, for a role or a task model of v1's.
export interface ModelChange {
  // The v1 key it comes from.
  readonly what: string;
  readonly input: Readonly<Record<string, unknown>>;

  // The provider it runs at, which the user has to connect.
  readonly provider: string;
}

export interface ModelsConversion {
  readonly changes: readonly ModelChange[];
  readonly unrepresentable: readonly ConversionItem[];
}
