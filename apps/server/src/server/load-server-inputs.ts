import { createCredentialStore, loadSecrets } from '@heynixie/credentials';
import { resolveHostAddresses } from '@heynixie/egress/address';
import type { ONNXEncoder } from '@heynixie/encoder-onnx';
import { startONNXEncoder } from '@heynixie/encoder-onnx';
import { makeThresholdLogger } from '@heynixie/logger';
import type { ModelCredentials } from '@heynixie/models';
import { readOwnerConfig } from '../config/read-owner-config';
import { createHeldSlot } from '../credential/create-held-slot';
import { resolveDefinitionsExport } from '../definition/resolve-definitions-export';
import { buildDeploymentConfigSchema } from '../deployment/deployment-config-schema';
import { readDeploymentConfig } from '../deployment/read-deployment-config';
import { listFeaturesOn } from '../feature/list-features-on';
import { listImageNeeds } from '../part/list-image-needs';
import { serverPartDeclarations } from '../part/server-part-declarations';
import { createPhoneInputs } from '../phone/create-phone-inputs';
import { readPhoneSection } from '../phone/read-phone-section';
import { loadSandboxManifest } from '../sandbox/load-sandbox-manifest';
import { pickNeededImages } from '../sandbox/pick-needed-images';
import { resolveSandboxSettings } from '../sandbox/resolve-sandbox-settings';
import { createSpendInputs } from '../spend/create-spend-inputs';
import { createVaultSlot } from '../vault/create-vault-slot';
import { paymentCards } from '../wallet/payment-cards';
import { buildTestCredentialChecks } from './build-test-credential-checks';
import { createImageSettings } from './create-image-settings';
import { createListenSettings } from './create-listen-settings';
import { createSearchSettings } from './create-search-settings';
import type { ServerOptions, ServerPartsOptions } from './start-server';

export type ServerInputs = Pick<
  ServerPartsOptions,
  | 'config'
  | 'secrets'
  | 'credentials'
  | 'heldSlot'
  | 'vaultSlot'
  | 'images'
  | 'sandbox'
  | 'definitionsExport'
  | 'search'
  | 'listenSettings'
  | 'phone'
  | 'imageSettings'
  | 'spend'
  | 'log'
> & {
  readonly encoder: ONNXEncoder | null;
};

export async function loadServerInputs(options: ServerOptions): Promise<ServerInputs> {
  const declarations = options.declarations ?? serverPartDeclarations;

  const schema = buildDeploymentConfigSchema((config) => {
    const enabled = listFeaturesOn(config);

    return declarations.some(
      (part) =>
        (part.feature === undefined || enabled.includes(part.feature)) &&
        (part.offers ?? []).some((offer) => offer.slot.key === paymentCards.key),
    );
  });

  const read = await readDeploymentConfig(options.configPath, schema);

  const loaded = read.config;
  const log = makeThresholdLogger(options.log, loaded.server.logLevel);

  for (const key of read.unknownKeys) {
    log('config.unknown_key', { key }, 'warn');
  }

  const secrets = await loadSecrets({
    path: loaded.server.secretsFile,
    sopsArgv: options.sopsArgv,
  });

  // The scans read the own values from the first fetch and the first captured input, so the push
  // key joins them here, before any part starts.
  const push = loaded.channels?.push;

  if (push !== undefined) {
    secrets.readSecretSetting(push.vapid_private_key, 'channels.push.vapid_private_key');
  }

  const config = { ...loaded, owner: readOwnerConfig(loaded.owner, secrets.readSetting) };
  const sandbox = resolveSandboxSettings(loaded, secrets.impdToken);
  const publicEgress = sandbox.adapter === 'imp' ? sandbox.imp.publicEgress : null;
  const heldSlot = createHeldSlot();
  const vaultSlot = createVaultSlot();

  const store = createCredentialStore({
    secrets,
    held: heldSlot.read,
    vault: vaultSlot.read,
    denied: [...(publicEgress?.hostAddresses ?? []), ...(publicEgress?.egressDeny ?? [])],
    ...(NIXIE_TEST_BUILD
      ? buildTestCredentialChecks(
          options.credentialSite ?? null,
          options.harness?.googleAPI ?? null,
        )
      : { resolveHost: resolveHostAddresses }),
  });

  const credentials: ModelCredentials = { resolveCredential: secrets.resolveCredential, store };

  const definitionsExport = resolveDefinitionsExport(config, {
    token: secrets.definitionsExportToken,
    appKey: secrets.definitionsExportAppKey,
  });

  const search = createSearchSettings(loaded.search, credentials);
  const listenSettings = createListenSettings(loaded.listen, credentials);

  const phone = createPhoneInputs(readPhoneSection(loaded.phone, secrets.readSetting), {
    credentials,
    wake: loaded.wake_rules,
    isFaked: options.harness !== undefined,
    now: () => (options.harness === undefined ? Date.now() : options.harness.link.clock.now()),
  });

  const imageSettings = createImageSettings(loaded.images, credentials);

  const spend = createSpendInputs(loaded.spendStop, credentials, {
    config: loaded.display,
    log,
  });

  const manifest = await loadSandboxManifest(options.manifestPath);

  const images = pickNeededImages(manifest, listImageNeeds(config, declarations));

  const encoder =
    options.encoderDir === undefined ? null : await startONNXEncoder(options.encoderDir);

  return {
    config,
    secrets,
    credentials,
    heldSlot,
    vaultSlot,
    images,
    sandbox,
    definitionsExport,
    search,
    listenSettings,
    phone,
    imageSettings,
    spend,
    log,
    encoder,
  };
}
