import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';

// A mail that a question or an activity row names, by its subject. null once it is forgotten.
export async function nameMailSubject(subject: SubjectRef, read: ReadAct): Promise<string | null> {
  try {
    const listed = await read('mail.list', { mailID: subject.id });

    const [mail] = listed.mails;

    if (mail === undefined) {
      return null;
    }

    if (mail.subject === null) {
      return "a mail whose record nixie can't read";
    }

    return mail.subject === '' ? 'a mail with no subject' : `the mail “${mail.subject}”`;
  } catch (error) {
    if (error instanceof ActionFailureError && error.result.kind === 'refused') {
      return null;
    }

    throw error;
  }
}
