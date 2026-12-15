import type { ErasureStuckPort } from '@heynixie/api';
import type { ImageProvider, ImagesConfig } from '@heynixie/connectors/image';
import type { AudioListener } from '@heynixie/connectors/listen';
import type { SearchProvider } from '@heynixie/connectors/search';
import type { DefinitionsContext, DefinitionsInForce } from '@heynixie/definitions';
import type { DeviceStreams } from '@heynixie/devices';
import type { GuardedValue } from '@heynixie/egress/credential';
import type { Mcp } from '@heynixie/mcp';
import type { ConversationMemoryStore, LogIndex } from '@heynixie/memory';
import type { NotebookToolStore } from '@heynixie/notebook';
import type { PlaceContext } from '@heynixie/policy/place';
import type { Projects } from '@heynixie/projects';
import type { SkillVendorContext } from '@heynixie/skills';
import type { ActionQueue, ToolDefinition, ToolSource } from '@heynixie/tools/definition';
import type { ConnectionScope, WrittenAsk } from '@heynixie/tools/run';
import type { RenderPart } from '../part/start-render-part';
import type { buildMandateTool } from '../rule/build-mandate-tool';
import type { BuildCodingStart, ReminderRuntime } from '../types';
import type { DecisionPointFactory } from '../utils/make-server-decisions';
import type { DeviceFetchingOptions } from './make-device-fetching';

export interface ConversationSearch {
  readonly provider: SearchProvider;
  readonly dailyCallCap: number;
  readonly priceMicros: number;
}

export interface ConversationListen {
  readonly listener: AudioListener;
  readonly priceMicrosPerSecond: number;
  readonly priceMicrosPerCall: number;
}

export interface ConversationImages {
  readonly config: ImagesConfig;
  readonly providers: Readonly<Record<string, ImageProvider>>;
}

export interface ConversationEndpointTools {
  readonly buildReminderTools: ReminderRuntime['buildTools'] | null;
  readonly webFetch: ToolDefinition;
  readonly computer: readonly ToolDefinition[];

  // null when the sandbox manifest holds no render image, so a preview has no picture
  readonly render: RenderPart | null;

  // the tools on coding sessions, none without a coding runner
  readonly coding: readonly ToolDefinition[];

  // builds coding.start, which starts a coding task; null without a coding runner
  readonly buildCodingStart: BuildCodingStart | null;

  // the tools on the assistant's own mailbox, none without a mailbox
  readonly mail: readonly ToolDefinition[];

  // the tools on the assistant's own phone, none without a phone
  readonly phone: readonly ToolDefinition[];

  // the tools of the Google connector, which each run leaves out while its scopes are missing
  readonly google: readonly ToolDefinition[];
  readonly codeRun: ToolDefinition | null;
  readonly fileSend: ToolDefinition;
  readonly forget: ToolDefinition;
  readonly imageForget: ToolDefinition;
  readonly readErasure: () => ErasureStuckPort | null;
  readonly search: ConversationSearch | null;
  readonly listen: ConversationListen | null;

  // absent when the deployment sets no images block
  readonly images: ConversationImages | null;

  // the open streams of each device, which the API's device calls share; null while the devices
  // feature is off
  readonly readProjects: () => Projects | null;
  readonly deviceStreams: DeviceStreams | null;

  // the fetch sandbox, backoff and registry that device pages reach the web through; null while the
  // devices feature is off
  readonly deviceFetch: Pick<
    DeviceFetchingOptions,
    'fetch' | 'registry' | 'backoff' | 'checkAddress' | 'findSecret' | 'logger'
  > | null;

  readonly testTools: readonly ToolDefinition[];

  // the test build's hold after a new ask commits; absent in a release and without a harness
  readonly afterProposalCommit?: (ask: WrittenAsk) => Promise<void>;

  // sources of more tools, which join the registry as they start
  readonly toolSources: readonly ToolSource[];

  // the MCP proxy, which `mcp.list_servers` reads once it starts
  readonly readMcp: () => Mcp | null;

  // the values that no tool result may carry, which every result is scrubbed of: the values nixie
  // holds as its own and the vault's secrets
  readonly guarded: {
    readonly readValues: () => Promise<readonly GuardedValue[]>;
    readonly minChars: number;
  };

  readonly queue: ActionQueue;
  readonly makeDecide: DecisionPointFactory;
  readonly logIndex: LogIndex;
  readonly readStore: () => ConversationMemoryStore | null;
  readonly readNotebook: () => NotebookToolStore | null;

  // the tools that a run leaves out of its list; none before the connections start
  readonly readHeldBackTools: () => Promise<readonly string[]>;

  // the tools held back and the connections that are not forgotten, from one read; none before the
  // connections start
  readonly readConnectionScope: () => Promise<ConnectionScope>;

  // the short IDs of the connections that hold every scope of each connector tool, by tool name;
  // none before the connections start
  readonly readToolConnections: () => Promise<Readonly<Record<string, readonly string[]>>>;

  readonly readInForce: () => DefinitionsInForce | null;
  readonly runInForceSeed: () => Promise<void>;

  // wakes the export of definitions to the definitions repo
  readonly wakeExports: () => void;

  // the short ID of each vault group that a mandate names; none where the vault is off
  readonly readVaultGroupShortIDs: Parameters<typeof buildMandateTool>[0]['readVaultGroupShortIDs'];

  // the directory's write context, which the places tools read each call; null before the server
  // parts start
  readonly readPlaces: () => PlaceContext | null;

  // null before the server parts start
  readonly readDefinitions: () => DefinitionsContext | null;

  readonly vendor: SkillVendorContext | null;

  // the tools that only a call's thread holds, which stay out of the conversation's own list
  readonly callTools: readonly ToolDefinition[];

  // the call tools that the conversation lists, such as the ring; empty while calls are off
  readonly ringTools: readonly ToolDefinition[];
}
