// The entry of the test build that rig.config.ts declares. It starts what main.ts starts, and kills
// it at the fault point in NIXIE_FAULT_POINT, such as before-commit:threads.delivered. The model's
// requests run as processes of this host, and other sandboxes in Docker, because no test has an impd.
import { writeSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Guest, SandboxRuntime } from '@heynixie/sandbox';
import { startDockerRuntime } from '@heynixie/sandbox-docker';
import { startProcessSandboxes } from '@heynixie/sandbox/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { runNixieCommand } from '../../run-nixie-command.ts';
import { makePlainLog } from '../../start/make-plain-log.ts';
import { openPublicNetwork } from '../../start/open-nixie-host.ts';
import { startNixieHost } from '../../start/start-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { stopTestNixie } from '../../start/test-utils/stop-test-nixie.ts';
import { watchNixieFaults } from '../../start/watch-nixie-faults.ts';
import { buildJourneyClock } from '../build-journey-clock.ts';
import { buildSplitRuntime } from '../build-split-runtime.ts';
import { buildSwitchedSite } from '../build-switched-site.ts';
import { buildTestModel } from '../build-test-model.ts';
import { connectStoredModels } from '../connect-stored-models.ts';
import { buildFaultWorker } from './build-fault-worker.ts';
import { buildRecordedPushNetwork } from './build-recorded-push-network.ts';
import { buildStandInNetwork } from './build-stand-in-network.ts';
import { buildSwitchedRuntime } from './build-switched-runtime.ts';
import { connectToolServer } from './connect-tool-server.ts';
import { formatKillLine } from './format-kill-line.ts';
import { makeSwitchedVolumeReader } from './make-switched-volume-reader.ts';
import { parseFaultPoint } from './parse-fault-point.ts';
import { parseTestModel } from './parse-test-model.ts';
import { toolServerSchema } from './tool-server-schema.ts';

// The command would warn about the test build's own settings.
const {
  NIXIE_FAULT_POINT: faultPoint,
  NIXIE_TEST_MODEL: testModel,
  NIXIE_TEST_SKIPPED_MS: skippedMs,
  NIXIE_TEST_SANDBOX_HOST_OFF_PATH: sandboxHostOffPath,
  NIXIE_TEST_TOOL_SERVER: toolServer,
  NIXIE_TEST_TOOL_SERVER_ORIGIN: toolServerOrigin,
  NIXIE_TEST_DISK_FULL_PATH: diskFullPath,

  // the image that a local build of the computer made, which has no digest that a setting could name
  NIXIE_TEST_COMPUTER_IMAGE: computerImage,

  // the ports of this host that stand in for the made-up sites, over http and https
  NIXIE_TEST_SITE_PORT: sitePort,
  NIXIE_TEST_SITE_SECURE_PORT: siteSecurePort,
  NIXIE_TEST_STAND_INS: standIns,
  ...env
} = process.env;

// a shop, and the bank that checks a payment there
const SITE_HOSTS = ['tide-shop.example', 'tide-bank.example', 'tide-signin.example'];

if (faultPoint !== undefined) {
  const point = parseFaultPoint(faultPoint);

  globalThis.Worker = buildFaultWorker(Worker, point, () => {
    writeSync(process.stderr.fd, `${formatKillLine(point)}\n`);

    process.kill(process.pid, 'SIGKILL');
  });
}

// Runs at real speed, and moves forward by the milliseconds that a parent process sends. A restart
// passes how far earlier processes moved it, so time never runs back.
const clock = buildJourneyClock(Date.now() + Number(skippedMs ?? 0));

process.on('message', (skipMs: unknown) => {
  if (typeof skipMs === 'number') {
    clock.advance(skipMs);
  }
});

const stopRequested = new Promise<void>((resolve) => {
  process.once('SIGINT', () => {
    resolve();
  });

  process.once('SIGTERM', () => {
    resolve();
  });
});

watchNixieFaults({ process, print });

const argv = process.argv.slice(2);
const models = testModel === undefined ? null : buildTestModel(parseTestModel(testModel));

process.exitCode = await runNixieCommand({
  argv,
  env,
  fetch,
  print,
  stopRequested,
  clock,
  ...(models === null ? {} : { model: models }),
  toolServerOrigins: toolServerOrigin === undefined ? [] : [toolServerOrigin],
  readVolume: makeSwitchedVolumeReader(diskFullPath),
  openNetwork: (settings) => {
    const origins = z.record(z.string(), z.string()).parse(JSON.parse(standIns ?? '{}'));

    return buildRecordedPushNetwork(
      buildStandInNetwork(openPublicNetwork(settings), origins),
      print,
    );
  },
  openRuntime: async (_settings, images) => {
    // beside the store, so whoever removes the store removes them
    const processes = startProcessSandboxes(dirname(env['NIXIE_DATA_PATH'] ?? tmpdir()));

    if (images.code === null && images.render === null && images.computer === null) {
      return buildSwitchedRuntime(processes, sandboxHostOffPath);
    }

    const docker = {
      dockerPath: 'docker',
      relayScript: await Bun.file(join(import.meta.dir, 'relay.js')).text(),
    };

    // Runs the model's code and the program that draws.
    const containers =
      images.code === null && images.render === null
        ? null
        : printSandboxes(
            startDockerRuntime({
              ...docker,

              // the root and the folders that the code image's VM gives the model's code
              root: { writablePaths: ['/work', '/opt/nixie', '/skills'] },
            }),
          );

    const computer =
      images.computer === null
        ? null
        : printSandboxes(startDockerRuntime({ ...docker, root: 'machine' }));

    const split = buildSplitRuntime({
      processes,
      ...(containers === null || images.code === null
        ? {}
        : { code: { runtime: containers, ref: images.code.ref } }),
      ...(containers === null || images.render === null
        ? {}
        : { render: { runtime: containers, ref: images.render.ref } }),
      ...(computer === null || images.computer === null
        ? {}
        : {
            computer: {
              runtime:
                sitePort === undefined
                  ? computer
                  : buildSwitchedSite(computer, {
                      hosts: SITE_HOSTS,
                      port: Number(sitePort),
                      securePort: Number(siteSecurePort),
                    }),
              ref: computerImage ?? images.computer.ref,
            },
          }),
      images,
    });

    return buildSwitchedRuntime(split, sandboxHostOffPath);
  },
  readText: (path) => readFile(path, 'utf8'),
  readGuestScript: (program) => readFile(join(import.meta.dir, `${program}.js`)),
});

const store = {
  dataPath: env['NIXIE_DATA_PATH'] ?? '',
  rootKeyPath: env['NIXIE_ROOT_KEY_PATH'] ?? '',
};

const isInstalled = process.exitCode === 0 && argv[0] === 'install';

if (isInstalled && models !== null) {
  await connectStoredModels(store, models, clock.now());
}

if (isInstalled && toolServer !== undefined) {
  const server = toolServerSchema.parse(JSON.parse(toolServer));

  const started = await startNixieHost(
    { ...store, homeZone: 'UTC' },
    {
      clock,
      log: makePlainLog(print),
      ids: systemIDs,
      origin: 'https://nixie.example',
      toolServerOrigins: toolServerOrigin === undefined ? [] : [toolServerOrigin],
    },
  );

  invariant(started.kind === 'started', 'the installed host did not start');

  try {
    const setup = await connectToolServer(started.nixie, server);

    await setup.signOut();
  } finally {
    await stopTestNixie(started.nixie);
  }
}

process.exit();

// Prints each sandbox before it is made, so a test can find and remove a container this process leaves
// behind, and each command.
function printSandboxes(docker: SandboxRuntime): SandboxRuntime {
  return {
    ...docker,
    create: async (id, spec, answer, forwards) => {
      console.log(`making sandbox ${id}`);

      const guest = await docker.create(id, spec, answer, forwards);

      return printCommands(id, guest);
    },
    open: async (id, spec, answer, forwards) => {
      const guest = await docker.open(id, spec, answer, forwards);

      return guest === null ? null : printCommands(id, guest);
    },
  };
}

// Prints each command before the sandbox runs it, so a test can count how often a program ran, even
// one whose sandbox is gone and whose result nixie never kept.
function printCommands(id: string, guest: Guest): Guest {
  return {
    ...guest,
    exec: (command, signal) => {
      console.log(`sandbox ${id} runs ${command.argv.join(' ')}`);

      return guest.exec(command, signal);
    },
  };
}

function print(line: string): void {
  console.log(line);
}
