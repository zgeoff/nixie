import type { EventLog } from '../core-tier/types.ts';
import type { ScrubPayload } from '../types.ts';

// The log, with each payload scrubbed before it is kept. The clear part, the subject and the
// references stay as given, because projections and forgets find their way by them.
export function makeScrubbedLog(log: EventLog, scrubPayload: ScrubPayload): EventLog {
  return {
    ...log,
    append: (tx, draft) =>
      log.append(tx, {
        ...draft,
        payload: scrubPayload({
          kind: draft.kind,
          clear: draft.clear ?? {},
          payload: draft.payload,
        }),
      }),
  };
}
