import type { ModelChoice } from '@heynixie/agent';
import type { ActionID, ReadTx } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { makeSend } from '../providers/make-send.ts';
import { readConnection } from '../providers/read-connection.ts';
import type {
  AskedFor,
  ModelsDeps,
  ModelsScope,
  ProviderState,
  ReadModel,
  WaitReason,
  WaitingModel,
} from '../types.ts';
import { pickAskedChoice } from './pick-asked-choice.ts';
import { readChoices } from './read-choices.ts';

// The model a request goes to now, or why none can go out. null while small requests are off. A turn
// passes the choice it began with, which then holds whatever the user has chosen since.
export async function readChosenModel<Profile>(
  tx: ReadTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
  asked: AskedFor & { readonly inTurn?: ModelChoice | undefined },
): Promise<ReadModel<Profile> | null> {
  const read = await readChoices(tx, deps);

  const picked =
    asked.inTurn === undefined
      ? pickAskedChoice(read.choices, asked)
      : ({ kind: 'chosen', choice: asked.inTurn } as const);

  return match(picked)
    .returnType<Promise<ReadModel<Profile> | null>>()
    .with({ kind: 'off' }, () => Promise.resolve(null))
    .with({ kind: 'none-chosen' }, () =>
      Promise.resolve(buildWait(null, 'none-chosen', 'No model is chosen yet.')),
    )
    .with({ kind: 'name-gone' }, (gone) =>
      Promise.resolve(
        buildWait(null, 'model-gone', `There is no model for tasks named ${gone.name} any more.`),
      ),
    )
    .with({ kind: 'chosen' }, (chosen) => readReady(tx, deps, chosen.choice))
    .exhaustive();
}

function buildWait(provider: string | null, reason: WaitReason, text: string): WaitingModel {
  return { kind: 'waiting', provider, reason, text };
}

async function readReady<Profile>(
  tx: ReadTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
  choice: ModelChoice,
): Promise<ReadModel<Profile>> {
  const provider = deps.providers.find((candidate) => candidate.id === choice.provider);

  if (provider === undefined) {
    return buildWait(
      choice.provider,
      'provider-gone',
      `This nixie has no provider ${choice.provider}.`,
    );
  }

  const model = provider.models.find((candidate) => candidate.id === choice.model);

  if (model === undefined) {
    return buildWait(provider.id, 'model-gone', `${provider.name} doesn't offer ${choice.model}.`);
  }

  const connection = await readConnection(tx, provider, deps.credentials);

  if (connection.state !== 'connected') {
    return buildConnectionWait(provider.id, provider.name, connection.state);
  }

  const actionID = connection.row?.action_id ?? null;
  const connectedSeq = connection.row?.connected_seq ?? null;

  // A pinned upstream may not know the provider's tool search.
  const canLoadTools = choice.upstream === undefined ? model.canLoadTools : false;

  return {
    kind: 'ready',
    provider: provider.id,
    choice,
    model: model.id,
    contextWindow: model.contextWindow,
    ...(connectedSeq === null ? {} : { connectedSeq }),
    profile: provider.buildProfile(choice),
    isPriced: model.prices !== null,
    ...(model.pictures === undefined ? {} : { pictures: model.pictures }),
    ...(canLoadTools === undefined ? {} : { canLoadTools }),
    owner: 'models',
    reaches: [
      {
        ...provider.reaches,
        ...(actionID === null ? {} : { coveredBy: toTagged<ActionID>(actionID) }),
      },
    ],
    send: makeSend(deps.credentials[provider.id], connection.ref),
  };
}

function buildConnectionWait(
  provider: string,
  name: string,
  state: Exclude<ProviderState, 'connected'>,
): WaitingModel {
  return match(state)
    .with('not-connected', () => buildWait(provider, 'not-connected', `${name} isn't connected.`))
    .with('ended', () => buildWait(provider, 'sign-in-ended', `${name} ended its sign-in.`))
    .with('key-refused', () => buildWait(provider, 'key-refused', `${name} refused its key.`))
    .exhaustive();
}
