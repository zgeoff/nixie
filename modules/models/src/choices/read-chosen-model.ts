import type { ModelChoice } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { resolveAccount } from '../accounts/create-accounts.ts';
import { makeSend } from '../providers/make-send.ts';
import type {
  AskedFor,
  ContextWindows,
  ModelsDeps,
  ModelsScope,
  ReadModel,
  WaitingModel,
} from '../types.ts';
import { findAdded } from './find-added.ts';
import { listOffered } from './list-offered.ts';
import { pickAskedChoice } from './pick-asked-choice.ts';
import { pickEffort } from './pick-effort.ts';
import { readChoices } from './read-choices.ts';
import type { ReadChoices } from './read-choices.ts';

// The model a request goes to now, or why none can go out. null while small requests are off. A turn
// passes the choice it began with, which then holds whatever the user has chosen since.
export async function readChosenModel<Profile>(
  tx: ReadTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
  asked: AskedFor & { readonly purpose?: string; readonly inTurn?: ModelChoice | undefined },
): Promise<ReadModel<Profile> | null> {
  const read = await readChoices(tx, deps);

  const now = pickAskedChoice(read.choices, asked);

  const picked =
    asked.inTurn === undefined
      ? now
      : ({ kind: 'chosen', choice: await readTurnChoice(tx, asked.inTurn) } as const);

  return match(picked)
    .returnType<Promise<ReadModel<Profile> | null>>()
    .with({ kind: 'off' }, () => Promise.resolve(null))
    .with({ kind: 'none-chosen' }, () =>
      Promise.resolve(buildWait(null, 'No model is chosen yet.')),
    )
    .with({ kind: 'name-gone' }, (gone) =>
      Promise.resolve(
        buildWait(
          null,
          `The model named ${gone.name} was removed. Choose a model that is still available.`,
        ),
      ),
    )
    .with({ kind: 'chosen' }, (chosen) =>
      readReady(tx, deps, {
        purpose:
          asked.purpose ??
          ('role' in asked && asked.role === 'small' ? 'activity' : 'conversation'),
        inTurn: asked.inTurn !== undefined,
        choice: chosen.choice,
        added: read.added,
        mostTokens: pickMostTokens(read.contextWindows, asked),
      }),
    )
    .exhaustive();
}

async function readTurnChoice(tx: ReadTx<ModelsScope>, choice: ModelChoice): Promise<ModelChoice> {
  if (choice.connectionID !== undefined) {
    return choice;
  }

  const original = await tx.db
    .selectFrom('models_imports as i')
    .innerJoin('models_grants as g', 'g.connection_id', 'i.connection_id')
    .select(['g.connection_id', 'g.grant_id'])
    .where('i.slot', '=', `text/${choice.provider}`)
    .where('g.purpose', '=', 'conversation')
    .where('g.imported_event_id', 'is not', null)
    .executeTakeFirst();

  return original === undefined
    ? choice
    : { ...choice, connectionID: original.connection_id, grantID: original.grant_id };
}

function buildWait(provider: string | null, text: string): WaitingModel {
  return { kind: 'waiting', provider, text };
}

interface ReadyFacts extends Pick<ReadChoices, 'added'> {
  readonly purpose: string;
  readonly inTurn: boolean;
  readonly choice: ModelChoice;
  readonly mostTokens: number | null;
}

async function readReady<Profile>(
  tx: ReadTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
  facts: ReadyFacts,
): Promise<ReadModel<Profile>> {
  const choice = facts.choice;
  const provider = deps.providers.find((candidate) => candidate.id === choice.provider);

  if (provider === undefined) {
    return buildWait(choice.provider, `This nixie has no provider ${choice.provider}.`);
  }

  const offered = listOffered(provider, facts.added);
  const model = offered.find((candidate) => candidate.id === choice.model);

  if (model === undefined) {
    return buildWait(provider.id, `${provider.name} doesn't offer ${choice.model}.`);
  }

  if (provider.connect.kind !== 'none' && choice.connectionID === undefined) {
    return facts.inTurn
      ? buildLostPermission(provider.id)
      : buildWait(provider.id, `Choose an account for ${provider.name}.`);
  }

  const connection =
    choice.connectionID === undefined
      ? null
      : await resolveAccount(tx, deps, {
          connectionID: choice.connectionID,
          purpose: facts.purpose,
          model: choice.model,
          ...(choice.grantID === undefined ? {} : { grantID: choice.grantID }),
        });

  if (connection !== null && connection.kind !== 'ready') {
    if (facts.inTurn && (connection.kind === 'missing' || connection.kind === 'disallowed')) {
      return buildLostPermission(provider.id);
    }

    return buildWait(provider.id, connection.message);
  }

  if (connection !== null && connection.provider !== provider.id) {
    return buildWait(provider.id, 'Choose an account at the selected provider.');
  }

  const actionID = connection?.actionID ?? null;
  const connectedSeq = connection?.connectedSeq ?? null;

  const effectiveChoice = {
    ...choice,
    effort: pickEffort(choice, model),
    ...(connection === null
      ? {}
      : {
          grantID: connection.route.grantID,
          accountPurpose: facts.purpose,
          priceBasis: choice.priceBasis ?? JSON.stringify(model.prices),
        }),
  };

  // A pinned upstream may not know the provider's tool search.
  const canLoadTools = choice.upstream === undefined ? model.canLoadTools : false;

  return {
    kind: 'ready',
    provider: provider.id,
    choice: effectiveChoice,
    model: model.id,
    contextWindow: Math.min(model.contextWindow, facts.mostTokens ?? Infinity),
    ...(connectedSeq === null ? {} : { connectedSeq }),
    profile: provider.buildProfile(effectiveChoice, findAdded(facts.added, choice)),
    ...(model.pictures === undefined ? {} : { pictures: model.pictures }),
    ...(canLoadTools === undefined ? {} : { canLoadTools }),
    owner: 'models',
    reaches: [
      {
        ...provider.reaches,
        ...(connection === null
          ? {}
          : {
              scope: {
                uses: connection.uses,
                input: {
                  connectionID: connection.route.connectionID,
                  purpose: facts.purpose,
                  provider: connection.provider,
                  model: choice.model,
                },
              },
            }),
        ...(actionID === null ? {} : { coveredBy: actionID }),
      },
    ],
    send: makeSend(connection?.secret ?? null),
  };
}

function buildLostPermission(provider: string): WaitingModel {
  return {
    kind: 'waiting',
    provider,
    requiresNewTurn: true,
    text: 'This turn lost access to its original account. Interrupt the turn and send a new message once your chosen account is ready.',
  };
}

function pickMostTokens(windows: ContextWindows, asked: AskedFor): number | null {
  if ('agentModel' in asked) {
    return windows.conversation;
  }

  return asked.role === 'small' ? null : windows[asked.role];
}
