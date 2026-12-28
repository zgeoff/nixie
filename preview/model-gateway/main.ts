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

  const stopped = Promise.withResolvers<void>();

  const requestStop = () => {
    stopped.resolve();
  };

  process.once('SIGTERM', requestStop);
  process.once('SIGINT', requestStop);

  await stopped.promise;

  const timer = setTimeout(() => {
    gateway.stop();
    void server.stop(true);
  }, 30_000);

  try {
    await server.stop();
  } catch {
    console.error(JSON.stringify({ event: 'gateway.stop_failed' }));

    process.exitCode = 1;
  } finally {
    clearTimeout(timer);

    gateway.stop();
  }

  process.exit();
} catch {
  // A startup error can contain the contents of a malformed settings or counter file.
  console.error(JSON.stringify({ event: 'gateway.start_failed' }));
  process.exit(1);
}
