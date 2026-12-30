import type { InputOf, OutputOf } from '@heynixie/contract';
import type { EFFORTS } from './constants.ts';

export type ModelsRead = OutputOf<'models.read'>;

export type ShownProvider = ModelsRead['providers'][number];

export type ShownModel = ShownProvider['models'][number];

export type NamedModelsField = 'agentModels' | 'taskModels';

export type ShownNamedModel = ModelsRead['agentModels'][string];

// What the user types of one model.
export type OwnModel = NonNullable<InputOf<'models.set-model'>['model']>;

export type ShownChoice = NonNullable<ModelsRead['conversation']['choice']>;

type Effort = (typeof EFFORTS)[number];

export type OwnRates = Omit<NonNullable<OwnModel['prices']>, 'longPrompt'>;

// The rates as text, as the fields hold them.
export type RatesDraft = Readonly<Record<keyof OwnRates, string>>;

// What the form holds of one model, as text where the user types.
export interface OwnModelDraft {
  readonly contextWindow: string;
  readonly efforts: readonly Effort[];

  // The effort that a choice of the model starts with.
  readonly usual: Effort;
  readonly rates: RatesDraft;
  readonly longRates: RatesDraft;
  readonly overTokens: string;
  readonly pictures: 'unknown' | 'none' | 'some';
  readonly pictureCount: string;
  readonly pictureMebibytes: string;
  readonly canLoadTools: boolean;
}
