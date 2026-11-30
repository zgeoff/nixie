import type { APIContext } from '../types';

// What stops a Resume for a feature: the message of its refusal, or null when it has none.
export type ResumeRefusalReader = (context: APIContext) => Promise<string | null>;

let added: readonly ResumeRefusalReader[] = [];

// The server sets the list at the start of each server, before any part starts. A feature that is
// off adds none.
export const resumeRefusals = {
  set: (readers: readonly ResumeRefusalReader[]): void => {
    added = readers;
  },
  list: (): readonly ResumeRefusalReader[] => added,
};

// The message of the first refusal that stands, or null when none does. A Resume never restarts
// turns while one stands, whatever the pause's cause.
export async function readResumeRefusal(context: APIContext): Promise<string | null> {
  for (const readRefusal of added) {
    const message = await readRefusal(context);

    if (message !== null) {
      return message;
    }
  }

  return null;
}
