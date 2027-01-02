import type { Reach, ReadTx, Worker, WorkerContext } from '@heynixie/kernel';
import { SecretRefusedError } from '@heynixie/secrets';
import { toSettledResult } from '@zgeoff/std';
import { ACCOUNT_KINDS } from '../accounts/accounts-projection.ts';
import { resolveAccount } from '../accounts/create-accounts.ts';
import type { AccountDeps, ActiveGrant, Catalogue } from '../accounts/types.ts';
import type { ModelsScope } from '../types.ts';

const DAY_MS = 86_400_000;

export function buildCatalogueWorker(deps: AccountDeps): Worker<ModelsScope> {
  return {
    name: 'catalogues',
    everyMs: DAY_MS,
    wakesOn: { kinds: [ACCOUNT_KINDS.allowed, ACCOUNT_KINDS.activated] },
    reaches: async (tx) => {
      const pending = await readRefreshes(tx, deps);

      return pending.map((item) => item.reach);
    },
    work: async (context) => {
      const pending = await context.read((tx) => readRefreshes(tx, deps));

      for (const item of pending) {
        if (context.closing.aborted) {
          return;
        }

        await refreshCatalogue(context, item);
      }
    },
  };
}

interface Refresh {
  readonly catalogue: Catalogue;
  readonly purpose: string;
  readonly account: ActiveGrant;
  readonly reach: Reach;
}

async function readRefreshes(tx: ReadTx<ModelsScope>, deps: AccountDeps) {
  const grants = await tx.db.selectFrom('models_grants').selectAll().execute();

  const pending: Refresh[] = [];

  for (const grant of grants) {
    const account = await resolveAccount(tx, deps, {
      connectionID: grant.connection_id,
      purpose: grant.purpose,
      model: '',
      grantID: grant.grant_id,
    });

    if (account.kind !== 'ready') {
      continue;
    }

    const product = deps.products.find((entry) => entry.id === account.provider);
    const purpose = product?.purposes.find((use) => use.id === grant.purpose);

    if (purpose?.catalogue !== undefined) {
      const input = {
        connectionID: account.route.connectionID,
        provider: account.provider,
        purpose: purpose.id,
      };

      pending.push({
        account,
        purpose: purpose.id,
        catalogue: purpose.catalogue,
        reach: {
          origin: account.origin,
          ...(purpose.within === undefined ? {} : { within: purpose.within }),
          scope: { uses: account.uses, input },
        },
      });
    }
  }

  return pending;
}

async function refreshCatalogue(context: WorkerContext<ModelsScope>, item: Refresh) {
  const network = context.networkFor(item.reach);

  // A grant made during this round wakes the worker again with its own reach.
  if (network === null) {
    return;
  }

  const account = item.account;
  const connectionID = account.route.connectionID;
  const fields = { connectionID, provider: account.provider, purpose: item.purpose };

  const listed = await toSettledResult(
    item.catalogue.list({
      network,
      signal: context.signal,
      secret: account.secret,
    }),
  );

  let models: string | null = null;

  if (listed.status === 'rejected') {
    const error: unknown = listed.reason;

    const hint =
      error instanceof SecretRefusedError && error.code === 'OUTSIDE_SITES'
        ? { code: error.code, hint: 'Approve this use again.' }
        : {};

    context.log('models.catalogue_failed', { ...fields, ...hint }, 'warn');
  } else if ('status' in listed.value) {
    context.log('models.catalogue_failed', { ...fields, status: listed.value.status }, 'warn');
  } else {
    models = item.catalogue.validate(listed.value);

    if (models === null) {
      context.log('models.invalid_catalogue', fields, 'warn');
    }
  }

  const result = models;

  await context.write(async (tx) => {
    const current = await tx.db
      .selectFrom('models_grants as g')
      .innerJoin('models_connections as c', 'c.connection_id', 'g.connection_id')
      .select(['c.revision', 'g.catalogue_digest', 'g.stale'])
      .where('g.grant_id', '=', account.route.grantID)
      .executeTakeFirst();

    if (current === undefined || current.revision !== account.revision) {
      return;
    }

    const digest = result === null ? null : tx.fingerprint(result);

    if (
      result === null
        ? current.stale === 1
        : current.stale === 0 && current.catalogue_digest === digest
    ) {
      return;
    }

    await tx.append({
      kind: ACCOUNT_KINDS.catalogue,
      subject: { type: 'models.permission', id: account.route.grantID },
      clear: { digest },
      payload: result === null ? {} : { models: result },
    });
  });
}
