import { join } from 'node:path';
import type { ComputerTools, computerConfigSchema } from '@heynixie/connectors/computer';
import {
  buildComputerTools,
  makeHandoverRecords,
  makeTakeoverRecords,
  makeUnexemptScans,
  makeWatchNotifier,
  startComputer,
} from '@heynixie/connectors/computer';
import type { Secrets } from '@heynixie/credentials';
import type { Definitions, Log } from '@heynixie/log/records';
import { makeOwnerTypedCheck } from '@heynixie/memory';
import type { SandboxAdapter } from '@heynixie/sandbox';
import { isTestSandbox } from '@heynixie/sandbox';
import { makeOwnValueFinder, makeSecretFinder } from '@heynixie/secret-scan';
import { makeCapsolverSolver } from '@heynixie/solver-capsolver';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { z } from 'zod';
import { makeBlockedPlaceFinder } from '../place/make-blocked-place-finder';
import { getSandboxImage } from '../sandbox/get-sandbox-image';
import type { ServerPartsOptions } from '../server/start-server';
import { makePageGuard } from './make-page-guard';

export interface ComputerPartInputs {
  readonly options: Pick<
    ServerPartsOptions,
    'sandbox' | 'images' | 'config' | 'cleanup' | 'log' | 'harness' | 'vaultSlot' | 'fetch'
  > & {
    readonly secrets: Pick<Secrets, 'ownValues' | 'readSetting'>;
  };
  readonly adapter: SandboxAdapter;
  readonly log: Log;
  readonly definitions: () => Definitions;
}

const imageArgv = ['/usr/local/bin/bun', '/app/computer.js'] as const;

const testArgv = [
  process.execPath,
  join(import.meta.dir, '../../../../guests/computer/src/test-main.ts'),
] as const;

// where the computer image keeps its disk, and where the browser and shell images of the release
// before it kept theirs: the home of the image's own user
const imageHomeEnv = { HOME: '/home/computer' } as const;
const legacyImageHomeEnv = { HOME: '/home/bun' } as const;

// The assistant's computer: one long-lived sandbox and the tools that drive it.
export async function startComputerPart(inputs: ComputerPartInputs): Promise<ComputerTools> {
  const options = inputs.options;
  const computerConfig = options.config.computer;

  invariant(computerConfig !== undefined, 'the computer part starts only with a computer section');

  const webFetch = options.config.web_fetch;
  const publicEgress = options.sandbox.adapter === 'imp' ? options.sandbox.imp.publicEgress : null;

  const deniedRanges = [
    ...(publicEgress?.hostAddresses ?? []),
    ...(publicEgress?.egressDeny ?? []),
  ];

  const readOwnValues = () =>
    options.secrets.ownValues.read({
      entries: webFetch.secretOwnValues,
      minChars: webFetch.secretOwnValueMinChars,
    });

  const findSecret = makeSecretFinder(readOwnValues, webFetch.secretOwnValueMinChars);
  const findOwnSecret = makeOwnValueFinder(readOwnValues, webFetch.secretOwnValueMinChars);
  const isTest = isTestSandbox(inputs.adapter);
  const records = makeTakeoverRecords({ log: inputs.log, definitions: inputs.definitions });

  const watches = makeWatchNotifier({
    log: inputs.log,
    definitions: inputs.definitions,
    logger: options.log,
  });

  const solver =
    computerConfig.captcha_solver === undefined
      ? undefined
      : makeCapsolverSolver({
          key: readCaptchaSolverKey(computerConfig.captcha_solver, options.secrets),
          fetch: options.fetch,
          clock: systemClock,
        });

  const computer = startComputer({
    adapter: inputs.adapter,
    image: getSandboxImage(options.images, 'computer').name,
    argv: isTest ? testArgv : imageArgv,
    ...(isTest ? {} : { homeEnv: imageHomeEnv, legacyHomeEnv: legacyImageHomeEnv }),
    deniedRanges,
    timeZone: options.config.time.default_zone,
    ...(computerConfig.locale === undefined ? {} : { locale: computerConfig.locale }),
    scans: makeUnexemptScans({
      findSecret,
      findOwnSecret,
      logger: options.log,
      readGuard: () => options.vaultSlot.readGuard(),
    }),
    logger: options.log,
    ...(options.harness === undefined ? {} : { clock: options.harness.link.clock }),
    onWatchChange: watches.onWatchChange,
    takeover: { idleMs: computerConfig.idle_hand_back_minutes * 60_000, records },
    handover: {
      expiryMs: computerConfig.handover_expiry_minutes * 60_000,
      records: makeHandoverRecords({ log: inputs.log, definitions: inputs.definitions }),
    },
  });

  await options.cleanup.defer(async () => {
    await computer.stop();
    await watches.stop();
  });

  return buildComputerTools({
    computer,
    ...(solver === undefined ? {} : { solver }),
    log: inputs.log,
    findSecret,
    findOwnSecret,
    isOwnerTyped: makeOwnerTypedCheck(inputs.log),
    logger: options.log,
    deniedRanges,
    fetch: webFetch,
    makeBlockedPlaceFinder: makeBlockedPlaceFinder(inputs.log),
    readGuard: () =>
      makePageGuard(
        options.secrets.ownValues,
        () => options.vaultSlot.readGuard(),
        webFetch.secretOwnValueMinChars,
      ),
  });
}

type CaptchaSolverSection = NonNullable<z.infer<typeof computerConfigSchema>['captcha_solver']>;

// Replaces the section's key reference with the value of the settings entry it names. The error
// quotes no value.
function readCaptchaSolverKey(
  section: CaptchaSolverSection,
  secrets: Pick<Secrets, 'readSetting'>,
): string {
  if (!section.key.startsWith('deployment:')) {
    return section.key;
  }

  return secrets.readSetting(section.key, 'computer.captcha_solver.key');
}
