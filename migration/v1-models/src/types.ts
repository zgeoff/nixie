import type { ConversionItem } from '@heynixie/v1-import/extension';

// One change that the importer makes as the owner.
export interface ModelChange {
  // The v1 key it comes from.
  readonly what: string;
  readonly operation: 'models.choose' | 'models.set-model';
  readonly input: Readonly<Record<string, unknown>>;

  // The provider it runs at, which the user has to connect.
  readonly provider: string;

  // What the user should know of it once it is made. A change that is refused leaves nothing to say.
  readonly note?: ConversionItem;
}

export interface ModelsConversion {
  readonly changes: readonly ModelChange[];
  readonly unrepresentable: readonly ConversionItem[];
}
