import { createConnection, createServer } from 'node:net';
import type { Server, Socket } from 'node:net';
import type { HostForward, SandboxRuntime } from '@heynixie/sandbox';

// Made-up sites, which one server on this host stands in for.
export interface StandInSite {
  // such as tide-shop.example
  readonly hosts: readonly string[];
  readonly port: number;

  // where the server answers over https
  readonly securePort: number;
}

// The runtime, whose sandboxes on the public web reach the made-up sites on this host. nixie's own way
// out refuses every address of the host, so each request to one of their names leaves before it, and
// each other request goes on to it.
export function buildSwitchedSite(runtime: SandboxRuntime, site: StandInSite): SandboxRuntime {
  // by the port of nixie's own proxy
  const switches = new Map<number, Promise<number>>();

  const switchForward = async (forward: HostForward): Promise<HostForward> => {
    const starting = switches.get(forward.hostPort) ?? startSwitch(site, forward.hostPort);

    switches.set(forward.hostPort, starting);

    const hostPort = await starting;

    return { ...forward, hostPort };
  };

  return {
    ...runtime,
    create: async (id, spec, answer, forwards = []) => {
      const switched = await Promise.all(forwards.map((forward) => switchForward(forward)));

      return runtime.create(id, spec, answer, switched);
    },
    open: async (id, spec, answer, forwards = []) => {
      const switched = await Promise.all(forwards.map((forward) => switchForward(forward)));

      return runtime.open(id, spec, answer, switched);
    },
  };
}

// Listens on a port of this host for as long as the process runs.
function startSwitch(site: StandInSite, proxyPort: number): Promise<number> {
  const server = createServer((socket) => {
    socket.once('data', (head) => {
      const asked = head.toString('latin1');
      const isTunnel = site.hosts.some((host) => asked.startsWith(`CONNECT ${host}:443 `));
      const isPlain = site.hosts.includes(pickTargetHost(asked) ?? '');

      const target = createConnection({
        host: '127.0.0.1',
        port: pickPort(site, { isTunnel, isPlain }) ?? proxyPort,
      });

      // The site speaks TLS from the first byte, so the switch answers the browser as a proxy does.
      if (isTunnel) {
        socket.write('HTTP/1.1 200 Connection established\r\n\r\n');
      } else {
        target.write(head);
      }

      socket.pipe(target);
      target.pipe(socket);

      joinEnds(socket, target);
    });

    socket.on('error', () => {
      socket.destroy();
    });
  });

  server.unref();

  return listen(server);
}

const TARGET_PATTERN = /^[A-Z]+ http:\/\/(?<host>[^/:\s]+)/u;

// The host of a plain request that names its whole address, as a browser sends one to a proxy.
function pickTargetHost(head: string): string | null {
  return TARGET_PATTERN.exec(head)?.groups?.['host'] ?? null;
}

interface Asked {
  readonly isTunnel: boolean;
  readonly isPlain: boolean;
}

// Null for a request to anywhere else.
function pickPort(site: StandInSite, asked: Asked): number | null {
  if (asked.isTunnel) {
    return site.securePort;
  }

  return asked.isPlain ? site.port : null;
}

function joinEnds(one: Socket, other: Socket): void {
  const stop = () => {
    one.destroy();
    other.destroy();
  };

  one.on('close', stop);
  other.on('close', stop);
  other.on('error', stop);
}

async function listen(server: Server): Promise<number> {
  const listening = Promise.withResolvers<undefined>();

  server.once('error', listening.reject);

  server.listen(0, '127.0.0.1', () => {
    listening.resolve(undefined);
  });

  await listening.promise;

  const address = server.address();

  if (address === null || typeof address === 'string') {
    throw new Error('the switch listens on no port');
  }

  return address.port;
}
