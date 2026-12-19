import type { SendOut } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import type { KeyedFetch } from '@heynixie/secrets';
import { readConnection } from '../providers/read-connection.ts';
import type { Keyrings } from '../providers/read-connection.ts';
import { modelsSettings } from '../settings/models-settings.ts';
import type {
  AskedModel,
  Choice,
  FirstModel,
  ModelRole,
  ModelsScope,
  Provider,
  RoleModel,
} from '../types.ts';

export interface RoleModelDeps<Profile> {
  readonly providers: readonly Provider<Profile>[];
  readonly keyrings: Keyrings;
  readonly first: FirstModel | null;
  readonly fetch: KeyedFetch;
}

export interface PickedChoice {
  readonly choice: Choice | null;
  readonly changedAtMs: number | null;
}

// What a role runs on: the model asked for this once, such as for one task, else the role's own choice,
// else the conversation's for a task, else what the deployment set up. Settings that can't be read
// count as no choice.
export async function readChoice<Profile>(
  tx: ReadTx<ModelsScope>,
  deps: Pick<RoleModelDeps<Profile>, 'first' | 'providers'>,
  role: ModelRole,
  asked: AskedModel | null,
): Promise<PickedChoice> {
  if (asked !== null) {
    const offered = deps.providers
      .find((provider) => provider.id === asked.provider)
      ?.models.find((model) => model.id === asked.model);

    const effort = asked.effort ?? offered?.efforts[0] ?? '';

    return { choice: { ...asked, effort }, changedAtMs: null };
  }

  const first = deps.first;

  const read = await modelsSettings.read(tx);

  const values = read.values;
  const kept = role === 'task' ? (values.task ?? values.conversation) : values.conversation;

  if (kept === null) {
    return { choice: first?.choice ?? null, changedAtMs: null };
  }

  const { changedAtMs, ...choice } = kept;

  return { choice, changedAtMs };
}

// The model a role's next request goes to, with a way to send that holds the provider's credential, or
// why the role waits.
export async function readRoleModel<Profile>(
  tx: ReadTx<ModelsScope>,
  deps: RoleModelDeps<Profile>,
  role: ModelRole,
  asked: AskedModel | null = null,
): Promise<RoleModel<Profile>> {
  const picked = await readChoice(tx, deps, role, asked);

  const choice = picked.choice;

  if (choice === null) {
    return { kind: 'waiting', reason: 'No model is chosen yet.' };
  }

  const provider = deps.providers.find((candidate) => candidate.id === choice.provider);

  if (provider === undefined) {
    return { kind: 'waiting', reason: `This nixie no longer has ${choice.provider}.` };
  }

  const offered = provider.models.find((model) => model.id === choice.model);

  if (offered === undefined) {
    return { kind: 'waiting', reason: `${provider.name} no longer offers ${choice.model}.` };
  }

  const keyring = deps.keyrings[provider.id];

  const connection = await readConnection(tx, keyring);

  if (connection.state !== 'connected') {
    const what = connection.state === 'ended' ? 'ended its sign-in' : "isn't connected";

    return { kind: 'waiting', reason: `${provider.name} ${what}.` };
  }

  return {
    kind: 'set',
    choice,
    profile: provider.buildProfile(choice.model, choice.effort),
    contextWindow: offered.contextWindow,
    isPriced: offered.prices !== null,
    send: buildSend(deps.fetch, keyring, connection.ref),
    changedAtMs: picked.changedAtMs,
  };
}

function buildSend(
  fetch: KeyedFetch,
  keyring: Keyrings[string] | undefined,
  ref: string | null,
): SendOut {
  if (keyring === undefined || ref === null) {
    return (url, init) => fetch(url, init);
  }

  const key = keyring.key(ref);

  return (url, init) => fetch(url, { ...init, key });
}
