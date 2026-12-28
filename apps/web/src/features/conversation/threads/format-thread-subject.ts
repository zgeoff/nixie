// A subject is empty when the first message was forgotten, or held files and no words. It doesn't say
// which.
export function formatThreadSubject(subject: string): string {
  return subject === '' ? 'Untitled thread' : subject;
}
