// A nixie whose parts fail in each way that Bun answers or prints by itself, which the test runs as a
// process of its own, because Bun prints past everything that a test in its process could read.
import { createLog } from '@heynixie/logger';
import { systemClock } from '@zgeoff/std';
import { serveStarting } from '../serve-starting.ts';

const [socketPath = '', webDir = ''] = process.argv.slice(2);

const log = createLog({
  write: (text) => {
    process.stdout.write(text);
  },
  clock: { now: () => 0 },
  level: 'info',
});

const served = await serveStarting({
  listen: { hostname: '127.0.0.1', port: Number(process.env['PORT']) },
  webDir,
  socketPath,
  clock: systemClock,
  log,
});

if (served.kind === 'refused') {
  throw new Error(served.detail);
}

served.listening.attach({
  web: {
    answerRequest: answerFaulty,

    // Opens, then fails on the first message.
    answerConnection: (_request, accept) => {
      accept({
        opened: (socket) => {
          socket.send('open');
        },
        received: () => {
          throw new RangeError('marrowfat');
        },
        answered: () => {},
        closed: () => {},
      });

      return Promise.resolve(null);
    },
    stop: () => {},
  },
  health: {
    readStatus: () => {
      throw new RangeError('marrowfat');
    },
  },
  commands: {
    issueCode: () => Promise.reject(new RangeError('marrowfat')),
    readHealth: () => ({ status: 'ready', parts: [] }),
  },
});

log('test.serving');

function answerFaulty(request: Request): Promise<Response> {
  const pathname = new URL(request.url).pathname;

  if (pathname === '/rpc/cut') {
    return Promise.resolve(new Response(buildCutBody()));
  }

  if (pathname === '/rpc/value') {
    return Promise.resolve(JSON.parse('{"bed":"marrowfat"}'));
  }

  return Promise.reject(new RangeError('marrowfat'));
}

// Fails once its headers and first bytes went out.
function buildCutBody(): ReadableStream<Uint8Array> {
  const sent = { count: 0 };

  return new ReadableStream({
    pull: async (controller) => {
      sent.count += 1;

      if (sent.count === 1) {
        controller.enqueue(new TextEncoder().encode('peas'));

        return;
      }

      await Bun.sleep(10);

      controller.error(new RangeError('marrowfat'));
    },
  });
}
