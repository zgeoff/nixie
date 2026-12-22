import { buildHangUpTool, buildRingTool, defaultRingsPerHour } from '@heynixie/calls';
import { buildConnectionListTool } from '@heynixie/connections/runtime';
import { buildFileSendTool } from '@heynixie/connectors/code';
import { buildGitHubDefinitionsRepo } from '@heynixie/definitions-repo-github';
import { buildGitHubSkillSource } from '@heynixie/skill-source-github';
import { addCodingConnectors } from '../coding/add-coding-connectors';
import { buildServerCodingStart } from '../coding/build-server-coding-start';
import { buildServerCodingTools } from '../coding/build-server-coding-tools';
import { addComputerConnector } from '../computer/add-computer-connector';
import { startConversationEndpoint } from '../conversation/start-conversation-endpoint';
import { readDefinitionsContext } from '../definition/read-definitions-context';
import { makeReadErasureStuckPort } from '../erasure/make-read-erasure-stuck-port';
import { addLogForget } from '../forget/add-log-forget';
import { buildImageForgetTool } from '../forget/build-image-forget-tool';
import { buildLogForgetTool } from '../forget/build-log-forget-tool';
import { addGoogleConnectors } from '../google/add-google-connectors';
import { addMailConnectors } from '../mail/add-mail-connectors';
import { buildServerMailContext } from '../mail/build-server-mail-context';
import { buildServerMailTools } from '../mail/build-server-mail-tools';
import { addPhoneConnectors } from '../phone/add-phone-connectors';
import { startPhonePart } from '../phone/start-phone-part';
import { readPlaceContext } from '../place/read-place-context';
import { runInForceSeedAndWake } from '../seed/run-in-force-seed-and-wake';
import { buildActions } from '../test-utils/build-actions';
import { makeProposalHold } from '../test-utils/make-proposal-hold';
import type { AnyPartDeclaration } from '../types';
import { buildTestSendTool, testSendKinds } from '../utils/build-test-send-tool';
import { addVaultConnector } from '../vault/add-vault-connector';
import { startVaultPart } from '../vault/start-vault-part';
import { addWalletConnector } from '../wallet/add-wallet-connector';
import { startWalletPart } from '../wallet/start-wallet-part';
import { buildDeviceFetch } from './build-device-fetch';
import { collectHostHeldNames } from './collect-host-held-names';
import { makeLazyToolSource } from './make-lazy-tool-source';
import { buildGuardedOptions } from './read-guarded-values';
import type { ServerPartValues } from './server-part-values';
import { startCodeRunPart } from './start-code-run-part';
import { startComputerPart } from './start-computer-part';
import { startGoogleToolsPart } from './start-google-tools-part';
import { startImagesPart } from './start-images-part';
import { startListenPart } from './start-listen-part';
import { startRenderPart } from './start-render-part';
import { startSandboxAdapterPart } from './start-sandbox-adapter-part';
import { startSearchPart } from './start-search-part';
import { startWebFetchPart } from './start-web-fetch-part';

export const toolPartDeclarations: readonly AnyPartDeclaration<ServerPartValues>[] = [
  {
    // The Gmail tools, on late-bound ports for the connections and the fetch sandbox.
    name: 'google_tools',
    feature: 'google',
    needs: ['inputs'],
    start: (reader) => Promise.resolve(startGoogleToolsPart(reader.get('inputs'))),
  },
  {
    name: 'sandbox_adapter',
    needs: ['inputs', 'context'],
    uses: ['tool_endpoint'],
    start: (parts) => {
      const options = parts.get('inputs').options;
      const apiContext = parts.get('context').apiContext;

      return Promise.resolve(
        startSandboxAdapterPart({
          ...(options.createSandboxAdapter === undefined
            ? {}
            : { createSandboxAdapter: options.createSandboxAdapter }),
          sandbox: options.sandbox,
          spend: options.spend,
          dataDir: options.config.server.dataDir,
          hostHeldNames: collectHostHeldNames(options.config.models, options.credentials),
          log: options.log,
          recorder: { log: apiContext.log, definitions: apiContext.definitions },
          toolTarget: (sandbox) => parts.get('tool_endpoint').endpoint.getToolTarget(sandbox),
        }),
      );
    },
  },
  {
    name: 'web_fetch',
    needs: ['inputs', 'context', 'sandbox_adapter'],
    uses: ['google_tools'],
    images: () => ['fetch'],
    start: async (parts) => {
      const webFetch = await startWebFetchPart({
        options: parts.get('inputs').options,
        adapter: parts.get('sandbox_adapter'),
        log: parts.get('context').apiContext.log,
        clock: parts.get('context').apiContext.clock,
      });

      parts.find('google_tools')?.bindHTMLReader(webFetch.readHTML);

      return webFetch;
    },
  },
  {
    name: 'computer',
    feature: 'computer',
    needs: ['inputs', 'context', 'sandbox_adapter'],
    images: () => ['computer'],
    start: (parts) =>
      startComputerPart({
        options: parts.get('inputs').options,
        adapter: parts.get('sandbox_adapter'),
        log: parts.get('context').apiContext.log,
        definitions: parts.get('context').apiContext.definitions,
        clock: parts.get('context').apiContext.clock,
      }),
  },
  {
    name: 'phone',
    feature: 'phone',
    needs: ['inputs', 'context'],
    start: (parts) =>
      Promise.resolve(
        startPhonePart(
          parts.get('inputs').options.phone,
          parts.get('context').apiContext,
          parts.get('inputs').options.log,
        ),
      ),
  },
  {
    name: 'vault',
    feature: 'vault',
    requires: ['computer'],
    needs: ['inputs', 'context', 'computer'],
    start: (parts) => {
      const options = parts.get('inputs').options;

      return startVaultPart(
        {
          config: options.config,
          credentials: options.credentials,
          vaultSlot: options.vaultSlot,
          bindingKey: options.secrets.fingerprintKey,
          computer: parts.get('computer'),
          cleanup: options.cleanup,
        },
        parts.get('context').apiContext,
      );
    },
  },
  {
    name: 'wallet',
    feature: 'wallet',
    requires: ['vault', 'computer'],
    needs: ['inputs', 'context', 'vault', 'computer'],
    start: (parts) => {
      const options = parts.get('inputs').options;

      return startWalletPart(
        {
          vault: parts.get('vault').service,
          computer: parts.get('computer'),
          cleanup: options.cleanup,
          conversionMargin: options.config.wallet?.conversion_margin ?? 0,
          ratesURL: options.config.display?.rates_url ?? null,
          fetch: options.fetch,
        },
        parts.get('context').apiContext,
      );
    },
  },
  {
    // The sandbox that draws the preview of a device page.
    name: 'render',
    feature: 'devices',
    needs: ['inputs', 'sandbox_adapter'],
    optionalImages: () => ['render'],
    start: (parts) =>
      startRenderPart({
        options: parts.get('inputs').options,
        adapter: parts.get('sandbox_adapter'),
      }),
  },
  {
    // The web search tool's provider.
    name: 'web_search',
    feature: 'search',
    needs: ['inputs'],
    start: (parts) => startSearchPart(parts.get('inputs').options.search),
  },
  {
    // The listen tool's listener.
    name: 'listen_tool',
    feature: 'listen',
    needs: ['inputs'],
    start: (parts) =>
      startListenPart({
        listenSettings: parts.get('inputs').options.listenSettings,
        isHarnessed: parts.get('inputs').options.harness !== undefined,
      }),
  },
  {
    // The image tools' providers.
    name: 'image_tools',
    feature: 'images',
    needs: ['inputs'],
    start: (parts) =>
      startImagesPart({
        imageSettings: parts.get('inputs').options.imageSettings,
        isHarnessed: parts.get('inputs').options.harness !== undefined,
      }),
  },
  {
    name: 'code_run',
    feature: 'code',
    needs: ['inputs', 'context', 'sandbox_adapter'],
    images: () => ['code'],
    start: (parts) =>
      startCodeRunPart({
        options: parts.get('inputs').options,
        adapter: parts.get('sandbox_adapter'),
        log: parts.get('context').apiContext.log,
        readInForce: () => parts.get('context').inForce.read(),
      }),
  },
  {
    name: 'actions',
    needs: ['inputs', 'context'],
    uses: ['computer', 'google_tools', 'phone', 'vault', 'wallet'],
    start: (parts) => {
      const options = parts.get('inputs').options;
      const apiContext = parts.get('context').apiContext;

      const actions = buildActions(apiContext, {
        log: options.log,
        ownerName: options.config.owner.name,
        testProviderURL: NIXIE_TEST_BUILD ? (options.harness?.providerURL ?? null) : null,
      });

      const withForget = addLogForget(
        actions,
        buildLogForgetTool(apiContext),
        buildImageForgetTool(apiContext),
      );

      const withComputer = addComputerConnector(withForget, parts.find('computer'));
      const withCoding = addCodingConnectors(withComputer, parts.get('context').coding);
      const mail = parts.get('context').mail;
      const mailContext = buildServerMailContext(mail, apiContext, options.log);
      const withMail = addMailConnectors(withCoding, mail, mailContext);
      const withPhone = addPhoneConnectors(withMail, parts.find('phone'));
      const withVault = addVaultConnector(withPhone, parts.find('vault'));
      const withWallet = addWalletConnector(withVault, parts.find('wallet'));

      return Promise.resolve(
        addGoogleConnectors(withWallet, parts.find('google_tools')?.actions ?? null),
      );
    },
  },
  {
    name: 'tool_endpoint',
    needs: ['inputs', 'context', 'web_fetch', 'actions', 'decisions', 'log_index'],
    uses: [
      'render',
      'calls',
      'device_streams',
      'computer',
      'google_tools',
      'phone',
      'code_run',
      'memory',
      'notebook',
      'projects',
      'server_parts',
      'definitions_exports',
      'erasure',
      'connections',
      'mcp',
      'web_search',
      'image_tools',
      'listen_tool',
      'vault',
      'wallet',
    ],
    start: (parts) => {
      const options = parts.get('inputs').options;
      const inForce = parts.get('context').inForce;

      const mailContext = buildServerMailContext(
        parts.get('context').mail,
        parts.get('context').apiContext,
        options.log,
      );

      const definitionsExport = options.definitionsExport;
      const calls = parts.find('calls');
      const google = parts.find('google_tools');

      return startConversationEndpoint(
        {
          config: options.config,
          context: parts.get('context').apiContext,
          cleanup: options.cleanup,
          background: options.background,
          log: options.log,
        },
        {
          webFetch: parts.get('web_fetch').tool,

          // the account tools drive the computer, so they come with its tools, and the wallet's
          // tools pay in its browser
          computer: [
            ...(parts.find('computer')?.tools ?? []),
            ...(parts.find('vault')?.accounts.tools ?? []),
            ...(parts.find('wallet')?.tools ?? []),
          ],
          render: parts.find('render') ?? null,
          coding: buildServerCodingTools(parts.get('context')),
          mail: buildServerMailTools(mailContext, parts.get('web_fetch')),
          phone: parts.find('phone')?.tools ?? [],
          google:
            google === null
              ? []
              : [
                  ...google.actions.map((action) => action.tool),
                  buildConnectionListTool(() => parts.find('connections')),
                ],

          buildCodingStart: buildServerCodingStart(parts.get('context')),
          codeRun: parts.find('code_run')?.tool ?? null,

          // a drawn image, an exported file and a saved attachment each need it, so it comes
          // with no one feature
          fileSend: buildFileSendTool({ log: parts.get('context').apiContext.log }),
          forget: parts.get('actions').forget.tool,
          imageForget: parts.get('actions').imageForget.tool,
          readErasure: makeReadErasureStuckPort(() => parts.find('erasure'), {
            nowMs: () => parts.get('context').apiContext.clock.now(),
            stuckAfterMs: options.config.erasure.stuckAfterMs,
          }),
          readProjects: () => parts.find('projects'),
          deviceStreams: parts.find('device_streams'),
          deviceFetch: buildDeviceFetch(parts.get('web_fetch')),
          search: parts.find('web_search'),
          images: parts.find('image_tools'),
          listen: parts.find('listen_tool'),
          guarded: buildGuardedOptions(
            options.secrets.ownValues,
            () => parts.find('vault')?.service.guard,
            options.config.web_fetch.secretOwnValueMinChars,
          ),
          testTools:
            NIXIE_TEST_BUILD && options.harness !== undefined
              ? testSendKinds.map((kind) =>
                  buildTestSendTool(kind, {
                    providerURL: options.harness?.providerURL ?? null,
                    fetch: options.fetch,
                  }),
                )
              : [],
          ...(NIXIE_TEST_BUILD && options.harness !== undefined
            ? { afterProposalCommit: makeProposalHold(options.harness.link) }
            : {}),
          queue: parts.get('actions').queue,
          makeDecide: parts.get('decisions'),
          logIndex: parts.get('log_index'),
          readStore: () => parts.find('memory'),
          readNotebook: () => parts.find('notebook'),
          toolSources: [makeLazyToolSource(() => parts.find('mcp')?.tools ?? null)],
          readMcp: () => parts.find('mcp') ?? null,
          readHeldBackTools: () =>
            parts.find('connections')?.readHeldBackTools() ?? Promise.resolve([]),
          readConnectionScope: () =>
            parts.find('connections')?.readToolScope() ??
            Promise.resolve({ heldBack: [], connections: [] }),
          readToolConnections: async () => {
            const found = await parts.find('connections')?.readToolConnections();

            return found ?? {};
          },
          readInForce: () => inForce.read(),
          readPlaces: () =>
            readPlaceContext(parts.find('server_parts'), parts.find('definitions_exports')),
          runInForceSeed: () =>
            runInForceSeedAndWake(parts.find('server_parts'), parts.find('definitions_exports')),
          wakeExports: () => parts.find('definitions_exports')?.wake(),
          readVaultGroupShortIDs: (tx, names) =>
            parts.find('vault')?.service.readGroupShortIDs(tx, names) ?? Promise.resolve(new Map()),
          readDefinitions: () =>
            readDefinitionsContext(
              parts.find('server_parts'),
              parts.find('definitions_exports'),
              parts.find('connections') ?? null,
            ),
          vendor:
            definitionsExport === null
              ? null
              : {
                  source: buildGitHubSkillSource(parts.get('web_fetch').readSkillPage),
                  repo: buildGitHubDefinitionsRepo(definitionsExport.repo),
                },
          callTools:
            calls === null
              ? []
              : [buildHangUpTool(() => calls.context, parts.get('context').apiContext)],
          ringTools:
            calls === null
              ? []
              : [
                  buildRingTool(
                    () => calls.context,
                    calls.context.voice?.rings_per_hour ?? defaultRingsPerHour,
                  ),
                ],
        },
      );
    },
  },
  {
    name: 'tools',
    needs: ['sandbox_adapter', 'web_fetch', 'actions', 'tool_endpoint'],
    start: (parts) =>
      Promise.resolve({
        adapter: parts.get('sandbox_adapter'),
        endpoint: parts.get('tool_endpoint').endpoint,
        webFetch: parts.get('web_fetch'),
        definitions: parts.get('tool_endpoint').definitions,
        taskBounds: parts.get('tool_endpoint').taskBounds,
        readToolGroups: parts.get('tool_endpoint').readToolGroups,
        actions: {
          ...parts.get('actions'),
          connectors: new Map([
            ...parts.get('actions').connectors,
            ...parts.get('tool_endpoint').connectors,
          ]),
        },
      }),
  },
];
