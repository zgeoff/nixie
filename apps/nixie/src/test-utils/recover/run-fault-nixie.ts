// The entry of the test build that rig.config.ts declares. It starts what main.ts starts, and kills
// it at the fault point in NIXIE_FAULT_POINT, such as before-commit:conversation.posted. The guests
// run as processes of this host and the model's code in Docker, because the tests have no impd.
import { writeSync } from 'node:fs';
import { join } from 'node:path';
import { startDockerRuntime } from '@heynixie/sandbox-docker';
import { runNixieCommand } from '../../run-nixie-command.ts';
import { startProcessSandboxes } from '../start-process-sandboxes.ts';
import { buildFaultWorker } from './build-fault-worker.ts';
import { formatKillLine } from './format-kill-line.ts';
import { parseFaultPoint } from './parse-fault-point.ts';

const faultPoint = process.env['NIXIE_FAULT_POINT'];

if (faultPoint !== undefined) {
  const point = parseFaultPoint(faultPoint);

  globalThis.Worker = buildFaultWorker(Worker, point, () => {
    writeSync(process.stderr.fd, `${formatKillLine(point)}\n`);

    process.kill(process.pid, 'SIGKILL');
  });
}

const stopRequested = new Promise<void>((resolve) => {
  process.once('SIGINT', () => {
    resolve();
  });

  process.once('SIGTERM', () => {
    resolve();
  });
});

process.exitCode = await runNixieCommand({
  argv: process.argv.slice(2),
  env: process.env,
  fetch,
  print: (line) => {
    console.log(line);
  },
  stopRequested,
  modelPorts: {
    openSandboxes: (toolTarget) =>
      Promise.resolve({
        ...startProcessSandboxes(toolTarget),
        addImage: () => Promise.resolve(),
      }),
    openRuntime: async () => {
      const docker = startDockerRuntime({
        dockerPath: 'docker',
        relayScript: await Bun.file(join(import.meta.dir, 'relay.js')).text(),

        // the root and the folders that the code image's VM gives the model's code
        root: { writablePaths: ['/work', '/opt/nixie'] },
      });

      return {
        ...docker,
        create: (id, spec, answer) => {
          // printed first, so a test can find and remove a container this process leaves behind
          console.log(`making sandbox ${id}`);

          // nixie asks for the code image by the name impd holds it under, which Docker lacks
          const image = process.env['NIXIE_CODE_IMAGE'] ?? spec.image;

          return docker.create(id, { ...spec, image }, answer);
        },
      };
    },
    readGuestScript: async () => {
      const bytes = await Bun.file(join(import.meta.dir, 'model-guest.js')).arrayBuffer();

      return new Uint8Array(bytes);
    },
  },
});

process.exit();
