import type { APIContext } from '../types';

// What stops a Resume for a feature: the error that refuses it, or null when it has none.
export type ResumeRefusalReader = (context: APIContext) => Promise<Error | null>;

let added: readonly ResumeRefusalReader[] = [];

// The server sets the list at the start of each server, before any part starts. A feature that is
// off adds none.
export const resumeRefusals = {
  set: (readers: readonly ResumeRefusalReader[]): void => {
    added = readers;
  },
  list: (): readonly ResumeRefusalReader[] => added,
};

// The error of the first refusal that stands, or null when none does. A Resume never restarts
// turns while one stands, whatever the pause's cause.
export async function readResumeRefusal(context: APIContext): Promise<Error | null> {
  for (const readRefusal of added) {
    const refusal = await readRefusal(context);

    if (refusal !== null) {
      return refusal;
    }
  }

  return null;
}
