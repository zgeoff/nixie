import { buildOwner } from '@heynixie/storage';
import type { EventsTables } from '../types.ts';
import { EVENT_LOG_SCHEMA } from './event-log-schema.ts';

export const EVENTS_OWNER = buildOwner<EventsTables>('events', EVENT_LOG_SCHEMA);
