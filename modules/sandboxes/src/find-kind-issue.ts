import type { SandboxRuntime } from '@heynixie/sandbox';
import type { PersistentKind, SandboxKind } from './types.ts';

// Why the service refuses the kind, or null. networks is null while the runtime's host is still down,
// which leaves that check for when it answers.
export function findKindIssue(
  name: string,
  kind: SandboxKind & Pick<PersistentKind, 'tunnelAccount'>,
  networks: SandboxRuntime['networks'] | null,
): string | null {
  const network = kind.network ?? 'none';

  if (typeof network === 'object' && network.hosts.length === 0) {
    return `${name} allows a list of hosts and names none; list them, or leave network out`;
  }

  // A page could have the guest use whatever answers it, such as a credential's broker.
  if (network === 'public' && kind.answer !== undefined) {
    return `${name} has public network and an answer from the host; give it one of the two`;
  }

  if (network !== 'public' && kind.tunnelAccount !== undefined) {
    return `${name} names the account ${kind.tunnelAccount} in tunnelAccount, which only a kind with public network has`;
  }

  const needed = typeof network === 'object' ? 'hosts' : network;

  return networks === null || networks.includes(needed)
    ? null
    : `${name} needs the network access ${needed}, which this sandbox runtime can't enforce; leave the feature out, or set the runtime up for it`;
}
