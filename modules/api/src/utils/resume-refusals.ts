import type { APIContext } from '../types';

// The declared error that refuses a Resume, which the procedure that refuses throws as its own.
export interface ResumeRefusal {
  readonly code: 'SPEND_STOP_STANDS';
  readonly message: string;
}

// What stops a Resume for a feature: the error that refuses it, or null when it has none.
export type ResumeRefusalReader = (context: APIContext) => Promise<ResumeRefusal | null>;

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
export async function readResumeRefusal(context: APIContext): Promise<ResumeRefusal | null> {
  for (const readRefusal of added) {
    const refusal = await readRefusal(context);

    if (refusal !== null) {
      return refusal;
    }
  }

  return null;
}
