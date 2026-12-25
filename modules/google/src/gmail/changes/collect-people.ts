import type { Outgoing } from './outgoing.ts';

// Everyone that a mail reaches, each once, those with a copy and a hidden copy too.
export function collectPeople(mail: Pick<Outgoing, 'bcc' | 'cc' | 'to'>): readonly string[] {
  return [...new Set([...mail.to, ...mail.cc, ...mail.bcc])];
}
