import { readUncountedCharges } from '@heynixie/budgets';
import type { SpeechLayer } from '@heynixie/calls';
import type { Clock } from '@heynixie/clock';
import { fillCodingVocabulary } from '@heynixie/coding';
import type { FeatureID } from '@heynixie/contract';
import type { Secrets } from '@heynixie/credentials';
import type { Writer } from '@heynixie/log/storage';
import { removePurgedRecordKeys, startWriter } from '@heynixie/log/storage';
import type { Logger } from '@heynixie/logger';
import { toErrorFields } from '@heynixie/logger';
import type { ModelCredentials } from '@heynixie/models';
import type { SandboxAdapter } from '@heynixie/sandbox';
import { writeMissedTurns } from '@heynixie/spend';
import type { BackgroundWork } from '@zgeoff/std';
import { createBackgroundWork } from '@zgeoff/std';
import { fillComputerLists } from '../computer/fill-computer-lists';
import type { HeldSlot } from '../credential/create-held-slot';
import type { DefinitionsExportSettings } from '../definition/resolve-definitions-export';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';
import { fillBodyFieldReaders } from '../feature/fill-body-field-readers';
import { fillDefinitionSections } from '../feature/fill-definition-sections';
import { fillInboxKinds } from '../feature/fill-inbox-kinds';
import { fillInputEditors } from '../feature/fill-input-editors';
import { fillProposalKinds } from '../feature/fill-proposal-kinds';
import { fillToolGroups } from '../feature/fill-tool-groups';
import { listFeaturesOn } from '../feature/list-features-on';
import { fillMailLists } from '../mail/fill-mail-lists';
import { registerServerRecordTopics } from '../part/register-server-record-topics';
import type { PhoneInputs } from '../phone/create-phone-inputs';
import { fillPhoneLists } from '../phone/fill-phone-lists';
import type { SandboxAdapterOptions } from '../sandbox/create-sandbox-adapter';
import type { SandboxImages } from '../sandbox/load-sandbox-manifest';
import type { SandboxSettings } from '../sandbox/resolve-sandbox-settings';
import type { SpendInputs } from '../spend/create-spend-inputs';
import { isSpendLedgerUpgrade } from '../spend/is-spend-ledger-upgrade';
import { startSpendChecks } from '../spend/start-spend-checks';
import type { Cleanup, ServerClock, ServerParts } from '../types';
import type { VaultSlot } from '../vault/create-vault-slot';
import { fillVaultLists } from '../vault/fill-vault-lists';
import { fillWalletLists } from '../wallet/fill-wallet-lists';
import { buildCleanup } from './build-cleanup';
import type { TestCredentialSite } from './build-test-credential-checks';
import type { ImageSettings } from './create-image-settings';
import type { ListenSettings } from './create-listen-settings';
import type { SearchSettings } from './create-search-settings';
import { loadServerInputs } from './load-server-inputs';
import { readServerClock } from './read-server-clock';
import { startServerWork } from './start-server-work';

export type ServerOptions = ServerClock & {
  readonly configPath: string;

  readonly manifestPath: string;

  readonly sopsArgv: readonly string[];

  readonly encoderDir?: string;
  readonly log: Logger;

  // the fetch that every request the server makes leaves by
  readonly fetch: typeof fetch;

  readonly createSandboxAdapter?: (options: SandboxAdapterOptions) => SandboxAdapter;

  // a test build's loopback site, which every credential request goes to
  readonly credentialSite?: TestCredentialSite;

  // a speech layer that takes the place of the provider's, which a test build passes
  readonly speech?: SpeechLayer;
};

export interface Server {
  readonly port: number;

  readonly ready: Promise<void>;

  readonly failed: Promise<unknown>;

  readonly reset: Promise<void>;

  readonly log: Logger;

  readonly stop: () => Promise<void>;
}

export type ServerPartsOptions = ServerOptions & {
  readonly config: DeploymentConfig;
  readonly secrets: Secrets;
  readonly credentials: ModelCredentials;
  readonly heldSlot: HeldSlot;
  readonly vaultSlot: VaultSlot;
  readonly images: SandboxImages;

  readonly sandbox: SandboxSettings;

  readonly definitionsExport: DefinitionsExportSettings | null;
  readonly search: SearchSettings | null;
  readonly listenSettings: ListenSettings | null;
  readonly phone: PhoneInputs | null;
  readonly imageSettings: ImageSettings | null;

  // the gateway that counts every model request, or null when the config sets no spendStop
  readonly spend: SpendInputs | null;

  // whether the start checks left the gateway without its limits, because it gave no answer
  readonly isSpendUnanswered: boolean;
  readonly writer: Writer;
  readonly cleanup: Cleanup;

  // the work that nothing waits for, which stops before the writer, and earlier when a part that
  // its work uses stops first
  readonly background: BackgroundWork;

  readonly encoder: ServerParts['encoder'];
};

export async function startServer(options: ServerOptions): Promise<Server> {
  const inputs = await loadServerInputs(options);

  fillComputerLists(inputs.config);
  fillBodyFieldReaders(inputs.config);
  fillInputEditors(inputs.config);
  fillDefinitionSections(inputs.config);
  fillInboxKinds(inputs.config);
  fillProposalKinds();
  fillPhoneLists(inputs.config);
  fillMailLists(inputs.config);
  fillVaultLists(inputs.config);
  fillWalletLists();
  fillToolGroups(inputs.config);
  fillCodingVocabulary();

  const cleanup = buildCleanup();
  const encoder = inputs.encoder;

  if (encoder !== null) {
    await cleanup.defer(() => encoder.stop());
  }

  try {
    const writer = await startLoggedWriter(inputs.config.server.dataDir, {
      log: inputs.log,
      features: listFeaturesOn(inputs.config),
      cleanup,
      clock: readServerClock(options),
    });

    const background = createBackgroundWork({
      onError: (error, label) => {
        inputs.log('background.failed', { label, ...toErrorFields(error) }, 'error');
      },
    });

    await cleanup.defer(async () => {
      const stopped = await background.stop(5000);

      if (stopped.unfinished.length > 0) {
        inputs.log('background.unfinished', { labels: stopped.unfinished.join(', ') }, 'warn');
      }
    });

    // the release before writes turn records with no fold, so each start counts the ones it left
    await writeMissedTurns(writer);

    const spendStart = await startSpendChecks(inputs);

    return await startServerWork({
      ...options,
      ...inputs,
      isSpendUnanswered: spendStart === 'unanswered',
      writer,
      cleanup,
      background,
    });
  } catch (error) {
    await cleanup.stop();

    throw error;
  }
}

interface LoggedWriterOptions {
  readonly log: Logger;
  readonly features: readonly FeatureID[];
  readonly cleanup: Cleanup;

  readonly clock: Clock;
}

async function startLoggedWriter(dataDir: string, options: LoggedWriterOptions): Promise<Writer> {
  const writer = await startWriter({
    dataDir,
    installsRestorePause: true,
    clock: options.clock,
  });

  registerServerRecordTopics(writer, options.features);

  await options.cleanup.defer(() => writer.stop());

  options.log('writer.started', {
    epoch: writer.epoch,
    schemaFrom: writer.migration.from,
    schemaTo: writer.migration.to,
    isCopied: writer.migration.copyPath !== null,
  });

  const purgedKeys = await removePurgedRecordKeys({ writer });

  if (purgedKeys > 0) {
    options.log('writer.purged_keys_removed', { count: purgedKeys });
  }

  if (isSpendLedgerUpgrade(writer.migration)) {
    for (const total of await readUncountedCharges(writer.db)) {
      options.log('spend.ledger_uncounted', { ...total }, 'warn');
    }
  }

  return writer;
}
