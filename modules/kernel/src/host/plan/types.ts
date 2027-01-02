import type { EventEnvelope, JsonObject } from '../../core-tier/types.ts';
import type { Feature } from '../../types.ts';

// What start checks of the capabilities table: its rows, its callers, and each bringer's usableBy.
export interface TableFacts {
  readonly forKind?: (kind: string) => readonly string[];
  readonly rows: readonly string[];
  readonly callers: readonly string[];
  readonly bringers: readonly Pick<Feature, 'name' | 'usableBy'>[];
}

// An event's payload as the log keeps it. The kind and the clear part tell an event that holds a
// secret on purpose from the rest.
export type ScrubPayload = (
  event: Pick<EventEnvelope, 'clear' | 'kind'> & { readonly payload: JsonObject },
) => JsonObject;
