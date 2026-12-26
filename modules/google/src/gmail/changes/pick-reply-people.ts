import { toReachedAddress } from '../../addresses/to-reached-address.ts';
import type { MailFacts } from '../mail/mail-facts.ts';

export type ReplyPeople =
  | { readonly kind: 'people'; readonly to: readonly string[]; readonly cc: readonly string[] }
  | { readonly kind: 'nobody-left' | 'bad-address' };

// Whom an answer reaches, from the mail and never from the model: its first Reply-To, or else its sender,
// and with isReplyAll its other people too. An answer to the account's own mail goes to whom that went
// to. own is the account's address, which is left out.
export function pickReplyPeople(
  mail: Pick<MailFacts, 'cc' | 'fromAddress' | 'replyTo' | 'to'>,
  own: string,
  isReplyAll: boolean,
): ReplyPeople {
  const isOwn = toReachedAddress(mail.fromAddress) === own;
  const sentTo = mail.to.filter((address) => hasDomain(address));
  const copied = mail.cc.filter((address) => hasDomain(address));
  const answered = mail.replyTo.find((address) => hasDomain(address)) ?? mail.fromAddress;
  const main = isOwn ? sentTo : [answered];
  const to = toPeople(main, [own]);

  if (to === null) {
    return { kind: 'bad-address' };
  }

  const others = isOwn ? copied : [...sentTo, ...copied];
  const cc = isReplyAll ? toPeople(others, [own, ...to]) : [];

  if (cc === null) {
    return { kind: 'bad-address' };
  }

  return to.length === 0 ? { kind: 'nobody-left' } : { kind: 'people', to, cc };
}

// Whether other machines can reach it. An address such as root@localhost names one machine alone.
function hasDomain(address: string): boolean {
  return /@[^@]+\.[^@]+$/u.test(address);
}

// Each address once and in its one form, without those left out, or null when nixie can write no mail to
// one of them.
function toPeople(addresses: readonly string[], leftOut: readonly string[]): string[] | null {
  const people = new Set<string>();

  for (const address of addresses.filter((one) => one !== '')) {
    const person = toReachedAddress(address);

    if (person === null) {
      return null;
    }

    if (!leftOut.includes(person)) {
      people.add(person);
    }
  }

  return [...people];
}
