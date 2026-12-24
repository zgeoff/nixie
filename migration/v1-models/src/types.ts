import type { ConversionItem } from '@heynixie/v1-import/extension';

// One change that the importer makes as the owner.
export interface ModelChange {
  // The v1 key it comes from.
  readonly what: string;
  readonly operation: 'models.choose' | 'models.set-model';
  readonly input: Readonly<Record<string, unknown>>;

  // The provider it runs at, which the user has to connect.
  readonly provider: string;
}

export interface ModelsConversion {
  readonly changes: readonly ModelChange[];
  readonly unrepresentable: readonly ConversionItem[];
}
