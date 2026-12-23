import type { ExpressionBuilder, ExpressionWrapper, SqlBool } from 'kysely';
import type { EventsTables } from '../types.ts';

// True for an event whose words a forget still has to take, or whose reason it takes over.
export function isForgettable(
  eb: ExpressionBuilder<EventsTables, 'events_log'>,
): ExpressionWrapper<EventsTables, 'events_log', SqlBool> {
  return eb.or([hasContentLeft(eb), eb('events_log.erased_why', 'in', ['expiry', 'dropped'])]);
}

// True for an event not yet erased, and for a damaged one that is marked erased but still holds its
// key, payload or attachments.
export function hasContentLeft(
  eb: ExpressionBuilder<EventsTables, 'events_log'>,
): ExpressionWrapper<EventsTables, 'events_log', SqlBool> {
  return eb.or([
    eb('events_log.erased', '=', 0),
    eb('events_log.key_id', 'is not', null),
    eb('events_log.payload', 'is not', null),
    eb.exists(
      eb
        .selectFrom('events_attachments')
        .select('events_attachments.attachment_id')
        .whereRef('events_attachments.event_id', '=', 'events_log.event_id'),
    ),
  ]);
}
