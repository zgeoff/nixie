import { createGateway } from './create-gateway.ts';
import { parseConfig } from './parse-config.ts';
import { renderAPIError } from './render-api-error.ts';

try {
  const text = await Bun.file('/etc/model-gateway.yaml').text();

  const config = parseConfig(text);
  const gateway = createGateway(config, fetch, Date.now);

  const server = Bun.serve({
    ...config.listen,
    idleTimeout: 0,
    fetch: gateway.answer,
    error: () => {
      console.error(JSON.stringify({ event: 'gateway.request_failed' }));

      return renderAPIError(500, 'api_error', 'The preview gateway failed.');
    },
  });

  let stopping = false;

  const stop = async () => {
    if (stopping) {
      return;
    }

    stopping = true;

    const timer = setTimeout(() => {
      gateway.stop();
      void server.stop(true);
    }, 30_000);

    await server.stop();

    clearTimeout(timer);

    gateway.stop();
    process.exit(0);
  };

  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
} catch {
  // A startup error can contain the contents of a malformed settings or counter file.
  console.error(JSON.stringify({ event: 'gateway.start_failed' }));
  process.exit(1);
}
