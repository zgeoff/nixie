import type { AgentModel } from '@heynixie/agent';
import type { AgentRead } from '@heynixie/agents';
import type { WiredRead, WiredReadPort } from '@heynixie/kernel';
import type { createModels } from '@heynixie/models';

interface ReaderParts<Profile> {
  readonly model: AgentModel<Profile>;
  readonly readProfile: WiredReadPort<[inboxID: string], AgentRead | null>;
  readonly readModel: ReturnType<typeof createModels<Profile>>['readModel'];
  readonly readSandboxHost: () => { readonly isReady: boolean };
}

export async function readProfileModel<Profile>(
  parts: ReaderParts<Profile>,
  wired: WiredRead,
  asked: Parameters<AgentModel<Profile>['readModel']>[1],
): ReturnType<AgentModel<Profile>['readModel']> {
  const profile = await parts.readProfile(wired, asked.threadID);

  const preferred = profile?.kind === 'active' ? profile.profile.model : null;

  if (preferred === null || !parts.readSandboxHost().isReady) {
    return parts.model.readModel(wired, asked);
  }

  const chosen = await parts.readModel(wired, { agentModel: preferred, inTurn: asked.inTurn });

  if (chosen === null) {
    return parts.model.readModel(wired, asked);
  }

  return chosen.kind === 'ready'
    ? chosen
    : { kind: 'model', provider: chosen.provider, text: chosen.text };
}
