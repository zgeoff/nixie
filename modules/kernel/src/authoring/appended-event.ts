import type { NewEvent, SubjectRef } from '../core-tier/types.ts';

// What a feature appends. An event with a payload names each subject whose words it copies, so a
// forget of one takes those words too, and [] when all of them are the subject's own. Words that a
// model wrote itself, such as a summary, count as the subject's own.
export type AppendedEvent = Omit<NewEvent, 'payload'> &
  (
    | { readonly payload?: undefined; readonly copies?: readonly SubjectRef[] }
    | {
        readonly payload: NonNullable<NewEvent['payload']>;
        readonly copies: readonly SubjectRef[];
      }
  );
