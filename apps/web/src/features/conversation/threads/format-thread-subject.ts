// A forget takes a thread's words out of its subject.
export function formatThreadSubject(subject: string): string {
  return subject === '' ? 'A forgotten thread' : subject;
}
