import { createGateway } from './create-gateway.ts';
import { parseConfig } from './parse-config.ts';

const text = await Bun.file('/etc/model-gateway.yaml').text();

const config = parseConfig(text);
const gateway = createGateway(config, fetch, Date.now);
const server = Bun.serve({ ...config.listen, idleTimeout: 0, fetch: gateway.answer });
let stopping = false;

async function stop() {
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
}

process.on('SIGTERM', stop);
process.on('SIGINT', stop);
