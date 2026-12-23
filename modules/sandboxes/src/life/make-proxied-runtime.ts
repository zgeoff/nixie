import type { ServiceContext } from '@heynixie/kernel';
import { GUEST_PROXY_PORT, GUEST_TUNNEL_PORT } from '@heynixie/sandbox';
import type { HostForward, SandboxRuntime } from '@heynixie/sandbox';
import type { GuestProxies, GuestScan } from '../types.ts';
import type { LifeRuntime } from './types.ts';

export interface GuestExit {
  readonly guestProxies: GuestProxies;
  readonly scan: GuestScan;
}

export interface ProxyPlan {
  // Null for a distribution that gave none, which has no kind with public network.
  readonly exit: GuestExit | null;

  // Whether an account of the kind's guest may open encrypted connections.
  readonly canTunnel: (kind: string) => boolean;
  readonly log: ServiceContext['log'];
  readonly stopping: AbortSignal;
}

// The runtime, whose sandboxes with public network each leave through proxies of their own. They
// live while the sandbox is awake, whoever has it open.
export function makeProxiedRuntime(
  runtime: Omit<SandboxRuntime, 'networks'>,
  plan: ProxyPlan,
): LifeRuntime {
  const awake = new Map<string, AbortController>();

  const endProxies = (id: string): void => {
    awake.get(id)?.abort(new Error('the sandbox no longer runs'));
    awake.delete(id);
  };

  // Logs a refusal by its rule alone, because the rest of it is what someone reads or writes.
  const buildScan =
    (exit: GuestExit): GuestScan =>
    (request) => {
      const found = exit.scan(request);

      if (found !== null) {
        plan.log('sandboxes.request_refused', { rule: found.rule }, 'warn');
      }

      return found;
    };

  const startProxies = async (id: string, kind: string): Promise<readonly HostForward[]> => {
    endProxies(id);

    if (plan.exit === null) {
      throw new Error('a sandbox with public network has no proxy to leave through');
    }

    const guestProxies = plan.exit.guestProxies;
    const scan = buildScan(plan.exit);

    const ending = new AbortController();

    awake.set(id, ending);

    const signal = AbortSignal.any([ending.signal, plan.stopping]);

    const startOne = async (guestPort: number, canTunnel: boolean): Promise<HostForward> => {
      const proxy = await guestProxies.start({ scan, canTunnel, signal });

      return { guestPort, hostPort: proxy.port };
    };

    const forwards = await Promise.all([
      startOne(GUEST_PROXY_PORT, false),
      ...(plan.canTunnel(kind) ? [startOne(GUEST_TUNNEL_PORT, true)] : []),
    ]);

    // The sandbox can be given up while they start.
    signal.throwIfAborted();

    return forwards;
  };

  // Proxies of a sandbox that never woke end with the try.
  const orEnd = async <T>(id: string, work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (error) {
      endProxies(id);
      throw error;
    }
  };

  return {
    create: (id, spec, answer, kind) => {
      if (spec.network !== 'public') {
        return runtime.create(id, spec, answer);
      }

      return orEnd(id, async () => {
        const forwards = await startProxies(id, kind);

        return runtime.create(id, spec, answer, forwards);
      });
    },
    open: (id, spec, answer, kind) => {
      if (spec.network !== 'public') {
        return runtime.open(id, spec, answer);
      }

      return orEnd(id, async () => {
        const forwards = await startProxies(id, kind);
        const guest = await runtime.open(id, spec, answer, forwards);

        if (guest === null) {
          endProxies(id);
        }

        return guest;
      });
    },
    sleep: (id) => {
      endProxies(id);

      return runtime.sleep(id);
    },
    destroy: (id) => {
      endProxies(id);

      return runtime.destroy(id);
    },
    ping: runtime.ping,
    takeImage: runtime.takeImage,
  };
}
