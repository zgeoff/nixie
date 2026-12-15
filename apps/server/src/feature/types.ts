import type { BodyFieldReader } from '@heynixie/api';
import type { FeatureID } from '@heynixie/contract';
import type { InForceSeedOptions } from '@heynixie/definitions';
import type { Projection, RecordTopics } from '@heynixie/log/records';
import type { ToolGroup } from '@heynixie/tools/groups';
import type { TextSource } from '@heynixie/triggers/wake';
import type { ServerPartValues } from '../part/server-part-values';
import type { AnyPartDeclaration } from '../types';

// The parts of the deployment config that decide a feature. DeploymentConfig satisfies it.
export interface FeatureConfig {
  readonly computer?: unknown;
  readonly code?: unknown;
  readonly google?: unknown;
  readonly mcp?: unknown;
  readonly voice?: unknown;
  readonly devices?: unknown;
  readonly images: unknown;
  readonly reminders: unknown;
  readonly mail?: unknown;
  readonly phone?: unknown;
  readonly vault?: unknown;
  readonly wallet?: unknown;
  readonly coding?: unknown;
  readonly spendStop?: unknown;
  readonly search?: unknown;
  readonly listen?: unknown;
}

export interface FeatureHistory {
  readonly projections: readonly Projection[];
  readonly afterVault?: true;
  readonly readExtraArmed?: NonNullable<InForceSeedOptions['readExtraArmed']>;
}

export interface EarlyContribution {
  readonly bodyFieldReader?: BodyFieldReader;
  readonly textSource?: TextSource;
  readonly toolGroup?: ToolGroup;
}

export type Installation = AnyPartDeclaration<ServerPartValues> & {
  readonly feature?: never;
  readonly beforeTriggers: boolean;
};

export interface ServerFeature {
  readonly id: FeatureID;
  readonly isEnabled: (config: FeatureConfig) => boolean;
  readonly history: FeatureHistory;
  readonly early: EarlyContribution;
  readonly topics: RecordTopics | null;
  readonly install: readonly Installation[];
  readonly part: Extract<AnyPartDeclaration<ServerPartValues>, { name: `feature:${FeatureID}` }>;
}
