import type { LogLevel } from '@heynixie/logger';
import type { TestLease, TestTask } from '@heynixie/tasks/test-utils';
import type { BootFileExtras, TestImpd } from './write-boot-files';

export interface TestRecord {
  readonly sequence: number;
  readonly kind: string;
  readonly thread: string | null;
  readonly stepKey: string | null;
  readonly payload: Readonly<Record<string, unknown>>;
}

export type MatchRecord = (record: TestRecord) => boolean;

export interface AdvanceSteps {
  readonly stepMs: number;
  readonly maxSteps: number;
}

export interface SweptState {
  readonly leases: readonly TestLease[];
  readonly tasks: readonly TestTask[];
}

export interface RepoPackage {
  // the folder from the repo root, such as modules/api
  readonly directory: string;
  readonly name: string;
  readonly tags: readonly string[];

  // the workspace packages it declares, as dependencies or dev dependencies
  readonly dependsOn: readonly string[];
}

export interface ImportLeak {
  readonly directory: string;
  readonly importName: string;
}

// The HTTPS site that a fake Google answers its token, Gmail and every other API request on.
export interface GoogleAPISite {
  readonly url: string;

  // the certificate authority the site signs with
  readonly ca: string;
}

interface ModelRoute {
  readonly baseURL: string;
  readonly config: readonly string[];
}

export interface SpawnedNixieOptions {
  readonly isCheckerScripted?: boolean;

  readonly extraConfig?: readonly string[];

  // the address of a fake Google, which a test build reaches Google's endpoints at
  readonly googleURL?: string;

  // the URL of a plain-http site on a loopback address, which the fetch sandbox's stand-in reads the
  // body and the package of a device page's declared fetch and approved package from, in place of
  // the web
  readonly fetchSiteURL?: string;

  // the HTTPS site of that fake Google, which the credential store's fetcher sends API requests to
  readonly googleAPI?: GoogleAPISite;

  // the URL of a double of atc-gateway that the coding runner calls in place of the configured one
  readonly atcURL?: string;

  // settings of the config's `memory` section beside the checker timeout, by their config names
  readonly memoryConfig?: Readonly<Record<string, number>>;

  // lines for the secrets file, such as a connector credential
  readonly extraSecrets?: readonly string[];

  // Puts a proxy in front of the model double: it takes the double's URL and gives back the base
  // URL the profile names and the config lines the proxy needs.
  readonly routeModel?: (upstreamURL: string) => Promise<ModelRoute>;

  readonly logLevel?: LogLevel;

  // where the model credential lives: the secrets file, or the sandbox backend, which a deployment
  // with a spending gateway uses
  readonly modelCredential?: BootFileExtras['modelCredential'];

  readonly release?: string;

  // leaves the data directory empty, so the first start migrates it from nothing
  readonly isDataEmpty?: boolean;

  // The entry file of the test bundle to run, where a suite gets it from a rig program; the test
  // bundle that the unit run builds otherwise
  readonly entry?: string;

  readonly backups?: boolean;

  // the price of a call in dollars per minute, on the harness's fake speech layer. A test nixie has
  // calls on at 0.05 a minute unless this says otherwise.
  readonly voicePricePerMinute?: number;

  // task definitions that the boot files hold, so the first seed arms their triggers
  readonly taskDefinitions?: BootFileExtras['taskDefinitions'];

  // skills that the boot files hold, which a task definition may list
  readonly skills?: BootFileExtras['skills'];

  // the text of a rules file beside the starter rules
  readonly extraRulesText?: string;

  // leaves the computer or the code tool's section out of the config, which turns the feature off
  readonly isComputerOff?: boolean;
  readonly isCodeOff?: boolean;
  readonly isGoogleOff?: boolean;
  readonly isDevicesOff?: boolean;
  readonly isMcpOff?: boolean;

  // leaves the voice section out of the config, which turns calls off
  readonly isVoiceOff?: boolean;

  // runs the conversation, task and checker roles on the Agent SDK harness, for a suite that tests
  // that harness; left out, they run on the loop harness, with the loop guest in each step's sandbox
  readonly isAgentSDKHarness?: boolean;

  // answers each loop step from a guest that `addLoopReplies` scripts, in place of the loop guest
  readonly isLoopGuestScripted?: boolean;

  // turns tool search on for the loop step's profile, which a test start leaves off
  readonly isLoopToolSearch?: boolean;

  // the roles that run on an agent-sdk profile beside the loop conversation; left out, only the
  // call role does
  readonly agentSDKRoles?: BootFileExtras['agentSDKRoles'];

  // the entry file of a loop guest bundle that writeLoopGuestBundle wrote, which each step's
  // sandbox runs in place of the guest's source, as the image runs it
  readonly loopBundle?: string;

  // runs every sandbox on this impd, and the conversation on the loop step with the guest of the
  // manifest's loop image; each imp nixie creates goes when the test ends
  readonly impd?: TestImpd;

  // the conversation profile's context window, which sets where a compaction starts, and image limit
  readonly conversationContextTokens?: number;
  readonly loopImages?: BootFileExtras['loopImages'];
}
