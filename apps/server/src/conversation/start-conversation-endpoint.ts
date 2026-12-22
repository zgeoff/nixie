import { join } from 'node:path';
import { buildProposalCoreDeps } from '@heynixie/api';
import { handoverToolNames } from '@heynixie/connectors/computer';
import type { ActionConnector } from '@heynixie/connectors/connector';
import { buildImageTools } from '@heynixie/connectors/image';
import { buildListenTool } from '@heynixie/connectors/listen';
import { buildSearchTool } from '@heynixie/connectors/search';
import { buildTimeTool, readMessageTimeZone } from '@heynixie/connectors/time';
import {
  buildTaskDefineTool,
  buildTaskUndefineTool,
  buildTasksDefinitionsTool,
  checkPromptProposal,
  readPromptSource,
} from '@heynixie/definitions';
import type { DeviceToolOptions } from '@heynixie/devices';
import {
  buildDevicePackageConnector,
  buildDeviceTools,
  restoreDevicePackages,
  startPageFetches,
} from '@heynixie/devices';
import { toErrorFields } from '@heynixie/logger';
import { buildMcpServersTool } from '@heynixie/mcp';
import { buildRelatedMemoryLookup } from '@heynixie/memory';
import { buildNotebookTools } from '@heynixie/notebook';
import type { PlaceContext } from '@heynixie/policy/place';
import type { PromptTarget } from '@heynixie/prompts';
import { buildPromptEditTool, buildPromptReadTool } from '@heynixie/prompts';
import { buildReminderTools } from '@heynixie/reminders';
import { buildSilentEndTool } from '@heynixie/sessions/turn';
import { readCoveringSkills } from '@heynixie/skills';
import { buildTaskStartTool } from '@heynixie/tasks/runner';
import { buildTaskReportTool, buildTasksRunsTool } from '@heynixie/tasks/runs';
import type { TaskStartBounds } from '@heynixie/tasks/task';
import {
  buildTaskCloseTool,
  buildTaskMessageTool,
  buildTasksListTool,
  readTaskNames,
} from '@heynixie/tasks/task';
import type { ToolDefinition, ToolEndpoint, ToolRegistry } from '@heynixie/tools/definition';
import { startToolEndpoint } from '@heynixie/tools/endpoint';
import type { ToolGroupContext, ToolGroupLine } from '@heynixie/tools/groups';
import {
  buildToolRegistry,
  buildToolTextValues,
  findToolDeclaration,
} from '@heynixie/tools/registry';
import { buildToolSearchTool } from '@heynixie/tools/search';
import invariant from 'tiny-invariant';
import { readActionCallSource } from '../action/read-action-call-source';
import { makeReadCallSession } from '../call/make-read-call-session';
import { buildProposalConfig } from '../deployment/build-proposal-config';
import { buildForgetRetryTool } from '../forget/build-forget-retry-tool';
import { buildForgetStuckTool } from '../forget/build-forget-stuck-tool';
import { buildContactTool } from '../place/build-contact-tool';
import { buildPlacesListTool } from '../place/build-places-list-tool';
import { buildPlacesNarrowTool } from '../place/build-places-narrow-tool';
import { buildPlacesProposeTool } from '../place/build-places-propose-tool';
import { buildMandateTool } from '../rule/build-mandate-tool';
import { buildRulesListTool } from '../rule/build-rules-list-tool';
import { makeReadZone } from '../server/make-read-zone';
import { readRunSkillList } from '../skill/read-run-skill-list';
import { readStarterSkills } from '../skill/read-starter-skills';
import { buildTaskStartBounds } from '../task/build-task-start-bounds';
import type { ServerParts } from '../types';
import { buildTaskMessaging } from '../utils/build-task-messaging';
import { assertNoServerIDClash } from './assert-no-server-id-clash';
import { buildConversationMemoryTools } from './build-conversation-memory-tools';
import { buildConversationSkillTools } from './build-conversation-skill-tools';
import { buildConversationTools } from './build-conversation-tools';
import { buildLogReaders } from './build-log-readers';
import { buildModelListTool } from './build-model-list-tool';
import { collectConversationToolNames } from './collect-conversation-tool-names';
import { makeDeviceFetching } from './make-device-fetching';
import { readToolGroups } from './read-tool-groups';
import { requireStepHeld } from './require-step-held';
import type { ConversationEndpointTools } from './types';

export interface ConversationEndpoint {
  readonly endpoint: ToolEndpoint;
  readonly definitions: readonly ToolDefinition[];
  readonly taskBounds: TaskStartBounds;

  // the name of each tool the registry holds, which includes the tools that only a call's thread holds
  readonly readToolNames: () => readonly string[];

  // the action queue's connectors for the queued tools that only the endpoint can build
  readonly connectors: ReadonlyMap<string, ActionConnector>;

  // one line for each group of tools that the conversation loads with a search
  readonly readToolGroups: () => Promise<readonly ToolGroupLine[]>;
}

export async function startConversationEndpoint(
  options: Pick<ServerParts, 'background' | 'cleanup' | 'config' | 'context' | 'log'>,
  tools: ConversationEndpointTools,
): Promise<ConversationEndpoint> {
  const time = buildTimeTool({
    clock: options.context.clock,
    findTimeZone: () => readMessageTimeZone(options.context.log),
    defaultZone: options.config.time.default_zone,
  });

  const logReaders = buildLogReaders(
    options.context.log,
    () => readTaskNames(options.context),
    tools.logIndex,
    options.config.web_fetch.imageLongEdge,
  );

  const relatedMemory = buildRelatedMemoryLookup(tools.readStore, options.log);

  const skills = buildConversationSkillTools(
    {
      relatedMemory,
      log: options.context.log,
      clock: options.context.clock,
      readInForce: tools.readInForce,
      runInForceSeed: tools.runInForceSeed,
    },
    tools.vendor,
  );

  const repo = tools.vendor?.repo;

  const promptContext = {
    log: options.context.log,
    clock: options.context.clock,
    readInForce: tools.readInForce,
    checkProposal: checkPromptProposal,
    wakeExports: tools.wakeExports,
  };

  // An approved override reaches the definitions only through the export's pull request, so
  // without the export the model gets no tool to propose one.
  const readSource = async (id: PromptTarget) => {
    invariant(repo);

    const start = performance.now();

    try {
      return await readPromptSource(options.context.log.writer.db, repo, id);
    } catch (error) {
      options.log('prompts.read_failed', { id, ...toErrorFields(error) }, 'error');
      throw error;
    } finally {
      const durationMs = performance.now() - start;

      if (durationMs > 1000) {
        options.log('prompts.read_slow', { id, durationMs }, 'warn');
      }
    }
  };

  const editable = { ...promptContext, readSource };

  const prompts =
    repo === undefined
      ? [buildPromptReadTool(promptContext)]
      : [buildPromptReadTool(editable), buildPromptEditTool(editable)];

  const messaging = buildTaskMessaging(options.config);

  const memory = {
    readStore: tools.readStore,
    readLinkedNotes: (itemID: string, limit: number) =>
      tools.readNotebook()?.readLinkedNotes(itemID, limit) ?? Promise.resolve([]),
    clock: options.context.clock,
    ownerName: options.config.owner.name,
    defaultZone: options.config.time.default_zone,
    proposals: {
      log: options.context.log,
      clock: options.context.clock,
      readMemory: tools.readStore,
      readTaskNames: () => readTaskNames(options.context),
      readCore: () =>
        buildProposalCoreDeps(options.context, {
          readMemory: () => null,
          findPrompts: () => ({
            readInForce: tools.readInForce,
            checkProposal: checkPromptProposal,
          }),
          runInForceSeed: () => Promise.resolve(),
        }),
    },
  };

  const notebook = buildNotebookTools(() => {
    const store = tools.readNotebook();

    if (store === null) {
      throw new Error('a tool call ran before the notebook started');
    }

    return store;
  }, options.config.time.default_zone);

  const definitionToolOptions = {
    remindersEnabled: options.config.reminders !== null,
    relatedMemory,
    readDefinitions: tools.readDefinitions,
    connections: { readUsable: tools.readToolConnections },
    readZone: makeReadZone(
      options.context.log.writer,
      options.context.log.writer.db,
      options.config.time.default_zone,
    ),
  };

  const reminders =
    options.config.reminders === null
      ? null
      : buildReminderTools({
          log: options.context.log,
          definitions: options.context.definitions,
          readZone: definitionToolOptions.readZone,
          minGapMinutes: options.config.reminders.min_gap_minutes,
          relatedMemory,
        });

  const definitionTools = [
    buildTasksDefinitionsTool(definitionToolOptions),
    buildTasksRunsTool(options.context, messaging),
    buildTaskDefineTool(definitionToolOptions),
    buildTaskUndefineTool(definitionToolOptions),
  ];

  // A task gets the skill tools with the skills its start names, so a start may name none of them
  // as a tool. The tools that list or change the task definitions and the tools that change the
  // reminders belong to the conversation alone. A task may hold the tool that lists the reminders.
  const bounds = buildTaskStartBounds(
    options.config.models,
    buildConversationMemoryTools(memory),
    [
      ...skills,
      ...definitionTools,
      ...(reminders?.conversationOnly ?? []),
      ...tools.computer.filter((tool) => handoverToolNames.some((name) => name === tool.name)),
    ],
    options.context.runSettings.reportDefaults,
  );

  const tasks = [
    buildTasksListTool(options.context, messaging),
    buildTaskMessageTool(options.context, messaging),
    buildTaskStartTool(options.context, messaging, bounds, {
      relatedMemory,
      readStarterSkills: (run) => Promise.resolve(readStarterSkills(tools.readInForce(), run)),
    }),
    buildTaskCloseTool(options.context, messaging),
  ];

  const search =
    tools.search === null
      ? []
      : [
          buildSearchTool(tools.search.provider, {
            log: options.context.log,
            clock: options.context.clock,
            dailyCallCap: tools.search.dailyCallCap,
            priceMicros: tools.search.priceMicros,
            timeZone: options.config.time.default_zone,
          }),
        ];

  const listen =
    tools.listen === null
      ? []
      : [
          buildListenTool({
            log: options.context.log,
            ...tools.listen,
          }),
        ];

  const images =
    tools.images === null
      ? []
      : buildImageTools({
          log: options.context.log,
          definitions: options.context.definitions,
          clock: options.context.clock,
          imageLongEdge: options.config.web_fetch.imageLongEdge,
          images: tools.images.config,
          providers: tools.images.providers,
        });

  const registryHolder: { current: ToolRegistry | null } = { current: null };

  const fetching =
    tools.deviceFetch === null
      ? null
      : makeDeviceFetching({
          ...tools.deviceFetch,
          log: options.context.log,
          definitions: options.context.definitions,
          clock: options.context.clock,
          makeDecide: tools.makeDecide,
          findDeclaration: (name) =>
            registryHolder.current === null
              ? null
              : findToolDeclaration(registryHolder.current, name),
        });

  const deviceStreams = tools.deviceStreams;

  const deviceOptions: DeviceToolOptions | null =
    deviceStreams === null || fetching === null
      ? null
      : {
          log: options.context.log,
          definitions: options.context.definitions,
          clock: options.context.clock,
          streams: deviceStreams,
          readProjects: () => {
            const projects = tools.readProjects();

            if (!projects) {
              throw new Error('a tool call ran before project storage started');
            }

            return projects;
          },
          readCallSession: makeReadCallSession(options.context.log),
          fetching,
          ...(tools.render === null
            ? {}
            : {
                preview: {
                  draw: tools.render.draw,
                  assets: tools.render.assets,
                  canSaveImages: tools.images !== null,
                  timeZone: options.config.time.default_zone,
                },
              }),
        };

  const devices = deviceOptions === null ? [] : buildDeviceTools(deviceOptions);

  const packageConnector =
    deviceOptions === null
      ? null
      : buildDevicePackageConnector(deviceOptions, (actionID) =>
          readActionCallSource(options.context.log, actionID),
        );

  const requirePlaces = (): PlaceContext => {
    const places = tools.readPlaces();

    invariant(places, 'a places tool runs once the server parts start');

    return places;
  };

  const definitions = [
    ...buildConversationTools(
      {
        webFetch: tools.webFetch,
        ...(tools.codeRun === null ? {} : { codeRun: tools.codeRun }),
        fileSend: tools.fileSend,
        forget: tools.forget,
        time,
        logReaders,
        skills,
        prompts,
        tasks,
      },
      memory,
    ),
    ...notebook,
    ...tools.computer,
    ...tools.coding,
    ...(tools.buildCodingStart === null
      ? []
      : [tools.buildCodingStart({ messaging, bounds, relatedMemory })]),
    ...tools.mail,
    ...tools.phone,
    ...(options.config.mcp === undefined ? [] : [buildMcpServersTool(tools.readMcp)]),
    ...tools.google,
    ...search,
    ...listen,
    ...images,
    ...(tools.images === null ? [] : [tools.imageForget]),
    buildModelListTool(bounds.models, tools.images?.config ?? null),
    ...devices,
    ...tools.ringTools,
    ...definitionTools,
    ...(reminders?.conversationOnly ?? []),
    ...(reminders?.availableToTasks ?? []),
    buildContactTool(requirePlaces),
    buildPlacesProposeTool(requirePlaces),
    buildPlacesNarrowTool(requirePlaces),
    buildPlacesListTool(requirePlaces),
    buildMandateTool({
      context: options.context,
      proposalConfig: buildProposalConfig(options.config),
      maxHours: options.config.policy.mandates.maxHours,
      defaultZone: options.config.time.default_zone,
      readVaultGroupShortIDs: tools.readVaultGroupShortIDs,
    }),
    buildRulesListTool(options.context, options.config.owner.name),
    buildForgetStuckTool(tools.readErasure),
    buildForgetRetryTool(tools.readErasure),
    buildSilentEndTool(messaging),
    buildTaskReportTool(options.context),
    buildToolSearchTool(),
  ];

  const registered = [...definitions, ...tools.callTools, ...tools.testTools];

  assertNoServerIDClash(Object.keys(options.config.mcp?.servers ?? {}), registered);

  const registry = buildToolRegistry(
    registered,
    buildToolTextValues(options.config.owner.name),
    tools.toolSources,
  );

  registryHolder.current = registry;

  const toolGroups: ToolGroupContext = {
    ownerName: options.config.owner.name,
    serverDescriptions: Object.fromEntries(
      Object.entries(options.config.mcp?.servers ?? {}).flatMap(([serverID, server]) =>
        server.description === undefined ? [] : [[serverID, server.description]],
      ),
    ),
  };

  const coverage = { log: options.context.log, coveredTools: new Map<string, readonly string[]>() };

  const endpoint = await startToolEndpoint({
    readCoveringSkills: (run, tool, seen) => {
      const inForce = tools.readInForce();

      return readCoveringSkills(
        coverage,
        {
          inForce,
          list: readRunSkillList(run, inForce),
        },
        tool,
        seen,
      );
    },
    toolGroups,
    socketDir: join(options.config.server.dataDir, 'run', 'tools'),
    registry,
    decide: tools.makeDecide((name) => findToolDeclaration(registry, name)),
    log: options.context.log,
    logger: options.log,
    definitions: options.context.definitions,
    queue: tools.queue,
    guarded: tools.guarded,
    readConnectionScope: tools.readConnectionScope,
    proposalConfig: buildProposalConfig(options.config),
    requireStepHeld: (tx, run) => requireStepHeld(tx, run, options.context.clock.now()),
    retry: options.config.tools.retry,
    ...(NIXIE_TEST_BUILD && tools.afterProposalCommit !== undefined
      ? { afterProposalCommit: tools.afterProposalCommit }
      : {}),
    ...(options.context.budgets === undefined ? {} : { budgets: options.context.budgets }),
  });

  await options.cleanup.defer(() => endpoint.stop());

  // the fetches that device pages declare run while the tools are up, and an approved package that
  // lost its files comes back from the registry
  if (deviceStreams !== null && fetching !== null) {
    const stopFetches = startPageFetches({
      log: options.context.log,
      clock: options.context.clock,
      streams: deviceStreams,
      fetching,
      onFailure: (error) => {
        options.log('devices.fetch_failed', toErrorFields(error), 'error');
      },
    });

    await options.cleanup.defer(stopFetches);

    options.background.run('restore the packages of the devices', (signal) =>
      restoreDevicePackages({
        log: options.context.log,
        fetching,
        onFailure: (error) => {
          options.log('devices.package_restore_failed', toErrorFields(error), 'error');
        },
        signal,
      }),
    );

    // the restore downloads through the fetch sandbox, which stops after this
    await options.cleanup.defer(async () => {
      await options.background.stop(5000);
    });
  }

  const connectorEntries =
    packageConnector === null ? [] : [['device.add_package', packageConnector] as const];

  return {
    endpoint,
    definitions: [...definitions, ...tools.testTools],
    taskBounds: bounds,
    readToolNames: () => registry.toolNames,
    readToolGroups: () =>
      readToolGroups({
        listed: collectConversationToolNames(
          definitions.map((definition) => definition.name),
          Object.keys(options.config.mcp?.servers ?? {}),
        ),
        registry,
        readHeldBackTools: tools.readHeldBackTools,
        context: toolGroups,
      }),
    connectors: new Map(connectorEntries),
  };
}
