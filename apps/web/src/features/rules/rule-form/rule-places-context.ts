import type { OperationName } from '@heynixie/contract';
import { createContext } from 'react';
import type { ReadAct } from '../../../system/modules/types.ts';

// A place to offer. Its value is the line that the field takes, as a kind and an ID.
interface PlaceChoice {
  readonly value: string;
  readonly label: string;
  readonly detail?: string | undefined;
  readonly group?: string;
}

export interface PlaceSource {
  readonly operation: OperationName;
  readonly read: (read: ReadAct) => Promise<readonly PlaceChoice[]>;
}

// The places that the distribution offers, or null when it keeps none.
export const RulePlacesContext = createContext<PlaceSource | null>(null);
