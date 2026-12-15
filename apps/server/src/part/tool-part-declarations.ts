import { mergeConnectors } from '../action/merge-connectors';
import type { AnyPartDeclaration } from '../types';
import { collectHostHeldNames } from './collect-host-held-names';
import type { ServerPartValues } from './server-part-values';
import { startCodeRunPart } from './start-code-run-part';
import { startGoogleToolsPart } from './start-google-tools-part';
import { startImagesPart } from './start-images-part';
import { startListenPart } from './start-listen-part';
import { startRenderPart } from './start-render-part';
import { startSandboxAdapterPart } from './start-sandbox-adapter-part';
import { startSearchPart } from './start-search-part';
import { startWebFetchPart } from './start-web-fetch-part';

export const transportPartDeclarations: readonly AnyPartDeclaration<ServerPartValues>[] = [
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
      });

      parts.find('google_tools')?.bindHTMLReader(webFetch.readHTML);

      return webFetch;
    },
  },
];

export const toolPartDeclarations: readonly AnyPartDeclaration<ServerPartValues>[] = [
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
          connectors: mergeConnectors(
            parts.get('actions').connectors,
            parts.get('tool_endpoint').connectors,
          ),
        },
      }),
  },
];
