import { ERASED_KIND } from '@heynixie/core';
import type { EventEnvelope, Projection } from '@heynixie/core';

// A forget can leave words in a transcript with no link to it, such as the model's restatement, so
// the loop clears every transcript after each forget, as v1 did. Erasing one event, or any erasure
// a feature's own work makes, is upkeep, not a forget.
export const forgetsProjection: Projection = {
  owner: 'loop',
  name: 'forgets',
  version: '1',
  kinds: [ERASED_KIND],
  reset(sql) {
    sql.run('DELETE FROM loop_forgets');
  },
  apply(sql, event) {
    if (isForget(event)) {
      sql.run(
        'INSERT INTO loop_forgets (seq, subject_type, subject_id) VALUES (?, ?, ?)',
        event.seq,
        event.subject.type,
        event.subject.id,
      );
    }
  },
  forget() {
    // the log never erases its own records
  },
};

function isForget(event: EventEnvelope): boolean {
  return event.open?.['target'] === 'subject' && !event.actorID.startsWith('system/');
}
