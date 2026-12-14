import { collectModuleRecordTopicMaps } from '@heynixie/api';
import { callRecordTopics } from '@heynixie/calls';
import { codingRecordTopics } from '@heynixie/coding';
import { connectionRecordTopics } from '@heynixie/connections/runtime';
import { computerTakeoverRecordTopics } from '@heynixie/connectors/computer';
import { imagesRecordTopics } from '@heynixie/connectors/image';
import type { FeatureID } from '@heynixie/contract';
import { credentialRecordTopics } from '@heynixie/credentials';
import { devicesRecordTopics } from '@heynixie/devices';
import { registerRecordTopics } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import { mailRecordTopics } from '@heynixie/mail';
import { mcpRecordTopics } from '@heynixie/mcp';
import { phoneRecordTopics } from '@heynixie/phone';
import { projectRecordTopics } from '@heynixie/projects';
import { sandboxRecordTopics } from '@heynixie/sandbox';
import { spendRecordTopics } from '@heynixie/spend';
import { vaultRecordTopics } from '@heynixie/vault';
import { walletRecordTopics } from '@heynixie/wallet';
import { serverRecordTopics } from './server-record-topics';

// Gives the log the topics of every record kind a module owns, so each committed record marks them.
// A feature that is off writes none of its records, so its topics stay out.
export function registerServerRecordTopics(
  writer: Pick<Writer, 'commits'>,
  features: readonly FeatureID[],
): void {
  for (const topics of [
    ...collectModuleRecordTopicMaps(),
    ...(features.includes('computer') ? [computerTakeoverRecordTopics] : []),
    ...(features.includes('images') ? [imagesRecordTopics] : []),
    ...(features.includes('voice') ? [callRecordTopics] : []),
    ...(features.includes('devices') ? [devicesRecordTopics] : []),
    ...(features.includes('coding') ? [codingRecordTopics] : []),
    ...(features.includes('mail') ? [mailRecordTopics] : []),
    ...(features.includes('mcp') ? [mcpRecordTopics] : []),
    ...(features.includes('phone') ? [phoneRecordTopics] : []),
    ...(features.includes('vault') ? [vaultRecordTopics] : []),
    ...(features.includes('wallet') ? [walletRecordTopics] : []),
    ...(features.includes('spend') ? [spendRecordTopics] : []),
    connectionRecordTopics,
    projectRecordTopics,
    credentialRecordTopics,
    sandboxRecordTopics,
    serverRecordTopics,
  ]) {
    registerRecordTopics(writer, topics);
  }
}
