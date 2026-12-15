import { buildConnectionListTool } from '@heynixie/connections/runtime';
import { buildFileSendTool } from '@heynixie/connectors/code';
import { buildGitHubDefinitionsRepo } from '@heynixie/definitions-repo-github';
import { buildGitHubSkillSource } from '@heynixie/skill-source-github';
import { buildServerCodingStart } from '../coding/build-server-coding-start';
import { buildServerCodingTools } from '../coding/build-server-coding-tools';
import { startConversationEndpoint } from '../conversation/start-conversation-endpoint';
import { readDefinitionsContext } from '../definition/read-definitions-context';
import { makeReadErasureStuckPort } from '../erasure/make-read-erasure-stuck-port';
import { buildServerMailContext } from '../mail/build-server-mail-context';
import { buildServerMailTools } from '../mail/build-server-mail-tools';
import { readPlaceContext } from '../place/read-place-context';
import { runInForceSeedAndWake } from '../seed/run-in-force-seed-and-wake';
import { makeProposalHold } from '../test-utils/make-proposal-hold';
import type { PartDeclaration } from '../types';
import { buildTestSendTool, testSendKinds } from '../utils/build-test-send-tool';
import { buildDeviceFetch } from './build-device-fetch';
import { makeLazyToolSource } from './make-lazy-tool-source';
import { buildGuardedOptions } from './read-guarded-values';
import type { ServerPartValues } from './server-part-values';

export const toolEndpoint: PartDeclaration<ServerPartValues, 'tool_endpoint'> = {
  name: 'tool_endpoint',
  needs: ['inputs', 'context', 'web_fetch', 'actions', 'decisions', 'log_index'],
  uses: [
    'render',
    'device_streams',
    'computer',
    'google_tools',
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
    const google = parts.find('google_tools');

    return startConversationEndpoint(
      {
        contributions: parts.get('context').contributions,
        config: options.config,
        context: parts.get('context').apiContext,
        cleanup: options.cleanup,
        log: options.log,
      },
      {
        webFetch: parts.get('web_fetch').tool,

        // the account tools drive the computer, so they come with its tools, and the wallet's
        // tools pay in its browser
        computer: [
          ...(parts.find('computer')?.tools ?? []),
          ...parts.get('actions').featureTools.computer,
        ],
        render: parts.find('render') ?? null,
        coding: buildServerCodingTools(parts.get('context')),
        mail: buildServerMailTools(mailContext, parts.get('web_fetch')),
        communications: parts.get('actions').featureTools.communications,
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
                buildTestSendTool(kind, { providerURL: options.harness?.providerURL ?? null }),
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
        callTools: parts.get('actions').featureTools.callTools,
        ringTools: parts.get('actions').featureTools.ringTools,
      },
    );
  },
};
