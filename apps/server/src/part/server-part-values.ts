import type { HostBackups } from '@heynixie/api';
import type { NoticeSend } from '@heynixie/channels';
import type { Connections, DatabaseHeldBackend } from '@heynixie/connections/runtime';
import type { ComputerTools } from '@heynixie/connectors/computer';
import type { ActionConnector } from '@heynixie/connectors/connector';
import type { RenderSandbox } from '@heynixie/connectors/web';
import type { DefinitionsExportSweep, SeedResult } from '@heynixie/definitions';
import type { DeviceStreams } from '@heynixie/devices';
import type { Mcp } from '@heynixie/mcp';
import type { LogIndex, StartedMemoryStore } from '@heynixie/memory';
import type { NotebookStore } from '@heynixie/notebook';
import type { CheckerTask } from '@heynixie/sessions/checker';
import type { SandboxRunner } from '@heynixie/sessions/runner';
import type { WorkerTool } from '@heynixie/sessions/worker';
import type { TurnInputs } from '@heynixie/turn-inputs';
import type { ServerCoding } from '../coding/create-server-coding';
import type { ConversationImp } from '../conversation/start-conversation-imp';
import type {
  ConversationImages,
  ConversationListen,
  ConversationSearch,
} from '../conversation/types';
import type { StartedErasureRunner } from '../erasure/start-erasure-runner';
import type { ServerMail } from '../mail/create-server-mail';
import type { PhonePart } from '../phone/start-phone-part';
import type { ServerResetControl } from '../server/build-server-reset';
import type { ServerParts } from '../types';
import type { APIGate } from '../utils/build-api-gate';
import type { DecisionPointFactory } from '../utils/make-server-decisions';
import type { VaultPart } from '../vault/start-vault-part';
import type { WalletPart } from '../wallet/start-wallet-part';
import type { ServerInputs } from './server-inputs';
import type { CallsPart } from './start-calls-part';
import type { CodeRunPart } from './start-code-run-part';
import type { GoogleToolsPart } from './start-google-tools-part';
import type { Tools } from './tools';

export interface ServerPartValues {
  readonly inputs: ServerInputs;
  readonly state: ServerParts['state'];
  readonly context: Pick<ServerParts, 'apiContext' | 'inForce' | 'spendContext'> & {
    readonly coding: ServerCoding | null;
    readonly mail: ServerMail | null;
  };
  readonly decisions: DecisionPointFactory;
  readonly sandbox_adapter: Tools['adapter'];
  readonly web_fetch: Tools['webFetch'];
  readonly computer: ComputerTools;
  readonly phone: PhonePart;
  readonly vault: VaultPart;
  readonly wallet: WalletPart;
  readonly vault_default_group: void;
  readonly vault_pending_sweep: void;
  readonly vault_tap_sweep: void;
  readonly render: RenderSandbox | null;
  readonly code_run: CodeRunPart;
  readonly web_search: ConversationSearch;
  readonly image_tools: ConversationImages;
  readonly listen_tool: ConversationListen;
  readonly worker: WorkerTool | null;
  readonly actions: Tools['actions'];
  readonly tool_endpoint: Pick<
    Tools,
    'definitions' | 'endpoint' | 'taskBounds' | 'readToolGroups'
  > & {
    readonly connectors: ReadonlyMap<string, ActionConnector>;
    readonly readToolNames: () => readonly string[];
  };
  readonly tools: Tools;
  readonly api_gate: APIGate;
  readonly http: number;
  readonly turn_inputs: TurnInputs;
  readonly server_parts: ServerParts;
  readonly reset: ServerResetControl;
  readonly host_commands: void;
  readonly first_seed: void;
  readonly restore_pause: void;
  readonly restart_sweep: void;
  readonly add_images: void;
  readonly conversation_imp: ConversationImp;
  readonly checker: CheckerTask;
  readonly erasure: StartedErasureRunner;
  readonly log_index: LogIndex;
  readonly held_credentials: DatabaseHeldBackend;
  readonly connections: Connections;
  readonly mcp: Mcp;
  readonly google_tools: GoogleToolsPart;
  readonly erasure_catch_up: void;
  readonly erasure_watch: void;
  readonly expiry_sweep: void;
  readonly turn_input_work: void;
  readonly memory: StartedMemoryStore;
  readonly notebook: NotebookStore;

  readonly definitions_seed: SeedResult;
  readonly start_record: void;
  readonly push_send: NoticeSend | null;
  readonly push_notices: void;
  readonly heartbeat: void;
  readonly takeover_restart: void;
  readonly conversation_task: void;
  readonly reminder_moves: void;
  readonly trigger_sources: void;
  readonly gmail_source: void;
  readonly mail_source: void;
  readonly sandbox_runner: SandboxRunner;
  readonly runners: void;
  readonly coding_sweep: void;
  readonly calls: CallsPart;
  readonly calls_sweep: void;
  readonly device_streams: DeviceStreams;
  readonly seed_poll: void;
  readonly proposal_sweeps: void;
  readonly device_wakes: void;
  readonly device_show_clocks: void;
  readonly spend_watcher: void;
  readonly backups: HostBackups;

  readonly definitions_exports: DefinitionsExportSweep | null;
  readonly ready: void;
}
