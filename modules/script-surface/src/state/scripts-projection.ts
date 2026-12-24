import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { SCRIPT_KINDS } from '../constants.ts';
import type { ScriptsTables } from '../types.ts';
import { parseScriptClear } from './parse-script-clear.ts';

// Each script and what it heard. The rows hold no words, so a forget changes none.
export const SCRIPTS_PROJECTION: Projection<ScriptsTables> = {
  name: 'scripts',
  version: 1,
  kinds: Object.values(SCRIPT_KINDS),
  reset: async (db) => {
    await db.deleteFrom('scripts_heard').execute();
    await db.deleteFrom('scripts_scripts').execute();
  },
  apply: async (db, event) => {
    const scriptID = event.subject.id;

    await match(parseScriptClear(event.kind, event.clear))
      .with({ kind: SCRIPT_KINDS.started }, (stored) =>
        db
          .insertInto('scripts_scripts')
          .values({
            script_id: scriptID,
            action_id: stored.clear.actionID,
            starter_id: stored.clear.starterID,
            cause: JSON.stringify(stored.clear.cause),
            started_at_ms: stored.clear.startedAtMs,
            started_event_id: event.eventID,
            zone: null,
            functions: null,
            seed: null,
            state: 'open',
            is_told: 0,
            outcome_id: null,
            reported_event_id: null,
          })
          .execute(),
      )
      .with({ kind: SCRIPT_KINDS.fixed }, (stored) =>
        db
          .updateTable('scripts_scripts')
          .set({
            zone: stored.clear.zone,
            functions: JSON.stringify(stored.clear.functions),
            seed: stored.clear.seed,
          })
          .where('script_id', '=', scriptID)
          .execute(),
      )
      .with({ kind: SCRIPT_KINDS.heard }, (stored) =>
        db
          .insertInto('scripts_heard')
          .values({
            script_id: scriptID,
            place: stored.clear.place,
            operation: stored.clear.operation,
            count: stored.clear.count,
            kind: stored.clear.kind,
            action_id: stored.clear.actionID,
            event_id: event.eventID,
            sources: JSON.stringify(stored.clear.sources),
            is_private: stored.clear.isPrivate ? 1 : 0,
          })
          .execute(),
      )
      .with({ kind: SCRIPT_KINDS.reported }, (stored) =>
        db
          .updateTable('scripts_scripts')
          .set({
            state: stored.clear.state,
            is_told: stored.clear.isTold ? 1 : 0,
            outcome_id: scriptID,
            reported_event_id: event.eventID,
          })
          .where('script_id', '=', stored.clear.scriptID)
          .execute(),
      )
      .exhaustive();
  },
  forget: async () => {},
};
