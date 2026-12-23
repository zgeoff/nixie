import type { ServiceContext } from '@heynixie/kernel';
import { GUEST_PROXY_PORT, GUEST_TUNNEL_PORT } from '@heynixie/sandbox';
import type { HostForward, SandboxRuntime } from '@heynixie/sandbox';
import type { GuestProxies, GuestScan } from '../types.ts';
import { RuntimeClosedError } from './make-watched-runtime.ts';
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

// The proxies of one sandbox.
interface WayOut {
  // Cuts every connection, while the ports stay taken.
  readonly cut: AbortController;

  // Frees each port. A forward can outlast the cut, so no port is free for another listener before
  // the guest is gone.
  readonly closers: (() => void)[];
}

// The runtime, whose sandboxes with public network each leave through proxies of their own. They
// live while the sandbox is awake, whoever has it open.
export function makeProxiedRuntime(
  runtime: Omit<SandboxRuntime, 'networks'>,
  plan: ProxyPlan,
): LifeRuntime {
  const ways = new Map<string, WayOut>();

  const cutOff = (id: string): void => {
    ways.get(id)?.cut.abort(new Error('the sandbox no longer runs'));
  };

  const freePorts = (id: string, way: WayOut): void => {
    for (const close of way.closers.splice(0)) {
      close();
    }

    if (ways.get(id) === way) {
      ways.delete(id);
    }
  };

  plan.stopping.addEventListener(
    'abort',
    () => {
      for (const [id, way] of ways) {
        freePorts(id, way);
      }
    },
    { once: true },
  );

  const startProxies = async (
    exit: GuestExit,
    way: WayOut,
    kind: string,
  ): Promise<readonly HostForward[]> => {
    const signal = AbortSignal.any([way.cut.signal, plan.stopping]);
    const scan = buildScan(exit.scan, plan.log);

    const startOne = async (guestPort: number, canTunnel: boolean): Promise<HostForward> => {
      const proxy = await exit.guestProxies.start({ scan, canTunnel, signal });

      way.closers.push(proxy.close);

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

  // Runs a create or an open with the sandbox's proxies, which it cuts off when that fails. Their
  // ports wait for the sleep or the destroy that follows, unless the runtime was never asked.
  const runWithProxies = async <T>(
    id: string,
    kind: string,
    run: (forwards: readonly HostForward[]) => Promise<T>,
  ): Promise<T> => {
    if (plan.exit === null) {
      throw new Error('a sandbox with public network has no proxy to leave through');
    }

    cutOff(id);

    const way: WayOut = { cut: new AbortController(), closers: ways.get(id)?.closers ?? [] };
    const asked = { runtime: false };

    ways.set(id, way);

    try {
      const forwards = await startProxies(plan.exit, way, kind);

      asked.runtime = true;

      return await run(forwards);
    } catch (error) {
      way.cut.abort(new Error('the sandbox did not start'));

      if (!asked.runtime || error instanceof RuntimeClosedError) {
        freePorts(id, way);
      }

      throw error;
    }
  };

  const runLast = async (id: string, way: WayOut, work: () => Promise<void>): Promise<void> => {
    cutOff(id);

    await work();

    freePorts(id, way);
  };

  return {
    create: (id, spec, answer, kind) =>
      spec.network === 'public'
        ? runWithProxies(id, kind, (forwards) => runtime.create(id, spec, answer, forwards))
        : runtime.create(id, spec, answer),
    open: async (id, spec, answer, kind) => {
      if (spec.network !== 'public') {
        return runtime.open(id, spec, answer);
      }

      const guest = await runWithProxies(id, kind, (forwards) =>
        runtime.open(id, spec, answer, forwards),
      );

      const way = ways.get(id);

      if (guest === null && way !== undefined) {
        cutOff(id);
        freePorts(id, way);
      }

      return guest;
    },
    sleep: (id) => {
      const way = ways.get(id);

      return way === undefined ? runtime.sleep(id) : runLast(id, way, () => runtime.sleep(id));
    },
    destroy: (id) => {
      const way = ways.get(id);

      return way === undefined ? runtime.destroy(id) : runLast(id, way, () => runtime.destroy(id));
    },
    cutOff,
    ping: runtime.ping,
    takeImage: runtime.takeImage,
  };
}

// Logs a refusal by its rule alone, because the rest of it is what someone reads or writes. A scan
// that fails refuses every request, so the log says that too.
function buildScan(scan: GuestScan, log: ServiceContext['log']): GuestScan {
  return (request) => {
    try {
      const found = scan(request);

      if (found !== null) {
        log('sandboxes.request_refused', { rule: found.rule }, 'warn');
      }

      return found;
    } catch (error) {
      log('sandboxes.request_refused', { rule: 'scan-failed' }, 'error');
      throw error;
    }
  };
}
