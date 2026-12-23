import type { ContractOutputs } from '@heynixie/contract';
import { match } from 'ts-pattern';

type Refusal = Extract<ContractOutputs['session']['beginPasskey'], { kind: 'refused' }>['why'];

// Why nixie added no passkey, with what you can do next.
export function describePasskeyRefusal(why: Refusal): string {
  return match(why)
    .with(
      'bad-address',
      () =>
        'A passkey needs an address with a name, such as https://nixie.example or http://localhost. Set NIXIE_ORIGIN to the address you open, then start nixie again.',
    )
    .with('other-address', () => 'Your passkeys belong to another address of nixie.')
    .with('too-many', () => 'nixie holds 10 passkeys already, which is as many as it takes.')
    .with(
      'bad-code',
      () => 'That code is unknown or lapsed. Run nixie enrol-code on the host for a new one.',
    )
    .with(
      'code-used',
      () => 'That code was used already. Run nixie enrol-code on the host for a new one.',
    )
    .with('no-proof', () => 'The passkey did not pass the check, so nothing was added. Try again.')
    .with('lapsed', () => 'That took too long, so nothing was added. Try again.')
    .with(
      'session-changed',
      () => 'This browser signed in again since you began, so nothing was added. Try again.',
    )
    .exhaustive();
}
