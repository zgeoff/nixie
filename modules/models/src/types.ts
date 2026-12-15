import type {
  CredentialStore,
  FileCredentialRef,
  ResolveCredential,
  StoredCredentialRef,
} from '@heynixie/credentials';
import type { LoopProfile } from './loop/loop-profile';
import type { modelRoles } from './role/model-roles';

export type ModelRole = (typeof modelRoles)[number];

export type ReasoningEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface PriceRates {
  readonly input: number;

  readonly cacheWrite: number;
  readonly cacheWrite1h: number;
  readonly cachedInput: number;
  readonly output: number;
}

interface LongPromptPrices extends PriceRates {
  readonly overTokens: number;
}

export interface ModelPrices extends PriceRates {
  readonly longPrompt?: LongPromptPrices;
}

export interface ModelProfile {
  readonly id: string;
  readonly baseURL: string;
  readonly credential: string;
  readonly model: string;
  readonly prices: ModelPrices | null;
}

export type HarnessProfile = LoopProfile;

export interface SelectableModel {
  readonly name: string;
  readonly profile: string;
  readonly description: string;

  readonly isAsked: boolean;
}

interface DayLimits {
  readonly turns: number;
  readonly turnCap: number;
}

interface MonthLimits {
  readonly turns: number;
}

// A meter with no value has no limit.
export interface TaskRunLimits {
  readonly turns?: number | undefined;
  readonly dollars?: number | undefined;
}

export interface ModelsConfig {
  readonly profiles: Readonly<Record<string, HarnessProfile>>;

  // Only assistant roles fall back to conversation. Without an activity profile we make no call.
  readonly roles: Readonly<Partial<Record<ModelRole, string>>> & {
    readonly conversation: string;
    readonly activity?: string;
  };
  readonly selectable: readonly SelectableModel[];
  readonly limits: {
    readonly taskRun: { readonly default: TaskRunLimits; readonly max: TaskRunLimits };
    readonly day: DayLimits;
    readonly month: MonthLimits;
    readonly unansweredRequests: number;
    readonly modelCallsPerTurn: number;
  };
}

export interface ModelCredentials {
  readonly resolveCredential: ResolveCredential;
  readonly store: CredentialStore;
}

export interface ResolvedProfile {
  readonly profile: HarnessProfile;

  // null when the sandbox host holds the credential; a stored reference names a key that the user
  // stores from the admin page
  readonly credential: FileCredentialRef | StoredCredentialRef | null;
}
