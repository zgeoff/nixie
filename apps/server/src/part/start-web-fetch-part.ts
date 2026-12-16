import type { Clock } from '@heynixie/clock';
import type { Secrets } from '@heynixie/credentials';
import type { Log } from '@heynixie/log/records';
import { makeOwnerTypedCheck } from '@heynixie/memory';
import type { SandboxAdapter } from '@heynixie/sandbox';
import { makeSecretFinder } from '@heynixie/secret-scan';
import { makeBlockedPlaceFinder } from '../place/make-blocked-place-finder';
import { getSandboxImage } from '../sandbox/get-sandbox-image';
import type { ServerPartsOptions } from '../server/start-server';
import { makePageGuard } from './make-page-guard';
import type { WebFetch } from './start-web-fetch';
import { startWebFetch } from './start-web-fetch';

export interface WebFetchPartInputs {
  readonly options: Pick<
    ServerPartsOptions,
    'sandbox' | 'images' | 'config' | 'cleanup' | 'harness' | 'log' | 'vaultSlot'
  > & { readonly secrets: Pick<Secrets, 'ownValues'> };
  readonly adapter: SandboxAdapter;
  readonly log: Pick<Log, 'deploymentKey' | 'writer'>;

  // the clock of the server
  readonly clock: Clock;
}

export async function startWebFetchPart(inputs: WebFetchPartInputs): Promise<WebFetch> {
  const options = inputs.options;
  const sandbox = options.sandbox;
  const publicEgress = sandbox.adapter === 'imp' ? sandbox.imp.publicEgress : null;
  const testFetchArgv = NIXIE_TEST_BUILD ? (options.harness?.fetchArgv ?? null) : null;

  const webFetch = startWebFetch({
    adapter: inputs.adapter,
    image: getSandboxImage(options.images, 'fetch').name,
    ...(testFetchArgv === null ? {} : { argv: testFetchArgv }),
    deniedRanges: [...(publicEgress?.hostAddresses ?? []), ...(publicEgress?.egressDeny ?? [])],
    config: options.config.web_fetch,
    log: inputs.log,
    findSecret: makeSecretFinder(
      () =>
        options.secrets.ownValues.read({
          entries: options.config.web_fetch.secretOwnValues,
          minChars: options.config.web_fetch.secretOwnValueMinChars,
        }),
      options.config.web_fetch.secretOwnValueMinChars,
    ),
    isOwnerTyped: makeOwnerTypedCheck(inputs.log),
    isDeviceFetchOn: options.config.devices !== undefined,
    logger: options.log,
    makeBlockedPlaceFinder: makeBlockedPlaceFinder(inputs.log),
    readGuard: () =>
      makePageGuard(
        options.secrets.ownValues,
        () => options.vaultSlot.readGuard(),
        options.config.web_fetch.secretOwnValueMinChars,
      ),
    clock: inputs.clock,
  });

  await options.cleanup.defer(() => webFetch.stop());

  return webFetch;
}
