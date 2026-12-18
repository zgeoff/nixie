import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { formatSessionSubject } from './format-session-subject.ts';

// The device an action came from, by the name it signed in with, even after it was signed out.
export async function nameSessionSubject(
  subject: SubjectRef,
  read: ReadAct,
): Promise<string | null> {
  const [session] = await read('devices.list', { sessionID: subject.id });

  return formatSessionSubject(session?.deviceName ?? null);
}
