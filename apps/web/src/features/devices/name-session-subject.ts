import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';

// The browser a session belongs to, by the name you gave it.
export async function nameSessionSubject(subject: SubjectRef, read: ReadAct): Promise<string> {
  const sessions = await read('devices.list', {});

  const session = sessions.find((candidate) => candidate.sessionID === subject.id);

  if (session === undefined) {
    return 'a browser that has signed out';
  }

  if (session.isThisOne) {
    return 'this browser';
  }

  return session.deviceName === null
    ? 'a browser whose name would not open'
    : `the browser “${session.deviceName}”`;
}
