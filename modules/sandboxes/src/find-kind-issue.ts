import type { SandboxRuntime } from '@heynixie/sandbox';
import type { SandboxKind } from './types.ts';

// Why the service refuses the kind, or null.
export function findKindIssue(
  name: string,
  kind: SandboxKind,
  networks: SandboxRuntime['networks'],
): string | null {
  const network = kind.network ?? 'none';

  if (typeof network === 'object' && network.hosts.length === 0) {
    return `${name} allows a list of hosts and names none; list them, or leave network out`;
  }

  // A page could have the guest use whatever the route reaches, such as a credential's broker.
  if (network === 'public' && kind.route !== undefined) {
    return `${name} has public network and a route to the host; give it one of the two`;
  }

  const needed = typeof network === 'object' ? 'hosts' : network;

  return networks.includes(needed)
    ? null
    : `${name} needs the network access ${needed}, which this sandbox runtime can't enforce; leave the feature out, or set the runtime up for it`;
}
