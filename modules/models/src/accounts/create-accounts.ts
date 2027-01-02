import type { ActionID, Actor, FeatureKit, ReadTx, WriteTx } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { readCatalogues } from '../catalogue/read-catalogues.ts';
import { readConnection } from '../providers/read-connection.ts';
import type { ModelsScope } from '../types.ts';
import { ACCOUNT_KINDS } from './accounts-projection.ts';
import { isInstalled } from './is-installed.ts';
import { readAccount } from './read-account.ts';
import { readHasApproval } from './read-has-approval.ts';
import { readLabel } from './read-label.ts';
import type { AccountDeps, Resolution } from './types.ts';
import { writeGrant } from './write-grant.ts';

interface Decision {
  readonly id: ActionID;
  readonly actor: Actor;
}

interface Selection {
  connectionID: string;
  model: string;
  grantID?: string;
}

interface Access {
  readonly connectionID: string;
  readonly purpose: string;
}

export function createAccounts(
  kit: Pick<FeatureKit<ModelsScope>, 'port' | 'readPort'>,
  deps: AccountDeps,
) {
  const describe = async (tx: ReadTx<ModelsScope>, input: Access) => {
    const row = await readAccount(tx, input.connectionID);

    const product = deps.products.find((candidate) => candidate.id === row?.provider);
    const use = product?.purposes.find((candidate) => candidate.id === input.purpose);

    const grant = await readGrant(tx, input);

    return {
      isAvailable: use !== undefined && isInstalled(tx.wired, use),
      providerID: product?.id ?? null,
      uses: [
        { type: 'models.connection', id: input.connectionID },
        ...(grant === undefined ? [] : [{ type: 'models.permission', id: grant.grant_id }]),
      ],
      label: row === undefined ? input.connectionID : await readLabel(tx, row),
      provider: product?.name ?? row?.provider ?? 'Unknown provider',
      origin: use?.origin ?? null,
      within: use?.within,
      disclosure: use?.disclosure ?? 'This use is unavailable.',
      basis: JSON.stringify([row?.revision, grant?.grant_id, use?.sites]),
    };
  };

  const allow = async (
    tx: WriteTx<ModelsScope>,
    input: Access,
    action: Decision,
    operation: string,
  ) => {
    const row = await readAccount(tx, input.connectionID);

    const product = deps.products.find((candidate) => candidate.id === row?.provider);
    const use = product?.purposes.find((candidate) => candidate.id === input.purpose);

    if (row === undefined || row.ref === null) {
      return 'missing' as const;
    }

    if (
      use === undefined ||
      !isInstalled(tx.wired, use) ||
      (use.allowOperation ?? 'models.allow') !== operation
    ) {
      return 'unsupported' as const;
    }

    const existing = await readGrant(tx, input);

    if (existing !== undefined) {
      const approved = await readHasApproval(tx, existing, use);

      if (approved) {
        return null;
      }

      await revoke(tx, input, action.actor);
    }

    await writeGrant(tx, {
      ...input,
      sites: use.sites,
      actionID: action.id,
      importedEventID: null,
    });

    return null;
  };

  const revoke = async (tx: WriteTx<ModelsScope>, input: Access, actor: Actor) => {
    const grant = await readGrant(tx, input);
    const row = await readAccount(tx, input.connectionID);

    if (row === undefined || grant === undefined) {
      return;
    }

    const product = deps.products.find((candidate) => candidate.id === row.provider);
    const use = product?.purposes.find((candidate) => candidate.id === input.purpose);

    if (use !== undefined && isInstalled(tx.wired, use)) {
      await use.stop?.(tx.wired, grant.grant_id, actor);
    }

    const subject = { type: 'models.permission', id: grant.grant_id } as const;

    await tx.stopCause(subject);
    await tx.withdrawQuestions(subject);

    await tx.append({
      kind: ACCOUNT_KINDS.revoked,
      subject,
      clear: { ...input },
    });

    const ref = row.ref;

    if (ref !== null) {
      tx.afterCommit(() => deps.credentials[row.provider]?.cutGrant(ref, grant.grant_id));
    }
  };

  return {
    products: deps.products,
    describe,
    allow,
    revoke,
    forPurpose: (purpose: string) => ({
      list: kit.readPort(async (tx) => {
        const held = await readCatalogues(tx, { purpose });

        const available = [];

        for (const entry of held) {
          const resolved = await resolveAccount(tx, deps, {
            connectionID: entry.connectionID,
            purpose,
            model: '',
          });

          if (resolved.kind === 'ready') {
            available.push(entry);
          }
        }

        return available;
      }),
      resolve: kit.readPort((tx, selection: Selection) =>
        resolveAccount(tx, deps, { ...selection, purpose }),
      ),
      resolveQueued: kit.readPort(
        async (tx, permission: string, model: string): Promise<Resolution> => {
          // A queued job from before the upgrade names the exact reference of the imported grant.
          const grant = await tx.db
            .selectFrom('models_grants as g')
            .innerJoin('models_connections as c', 'c.connection_id', 'g.connection_id')
            .select(['g.connection_id', 'g.grant_id'])
            .where('g.purpose', '=', purpose)
            .where((builder) =>
              builder.or([
                builder('g.grant_id', '=', permission),
                builder.and([
                  builder('g.imported_event_id', 'is not', null),
                  builder('c.ref', '=', permission),
                ]),
              ]),
            )
            .executeTakeFirst();

          if (grant === undefined) {
            return {
              kind: 'disallowed',
              message: 'Permission to use the account ended. Start another request.',
            };
          }

          return resolveAccount(tx, deps, {
            connectionID: grant.connection_id,
            grantID: grant.grant_id,
            model,
            purpose,
          });
        },
      ),
      describe: kit.readPort(async (tx, connectionID: string) => {
        const account = await describe(tx, { connectionID, purpose });

        // Remember the product of a retired choice without putting the credential,
        // permissions or destination back into service.
        if (account.providerID !== null) {
          return { ...account, recordedProvider: account.providerID };
        }

        const saved = await tx.db
          .selectFrom('models_connections')
          .select('provider')
          .where('connection_id', '=', connectionID)
          .executeTakeFirst();

        return { ...account, recordedProvider: saved?.provider ?? null };
      }),
      allow: kit.port((tx, connectionID: string, action: Decision, operation: string) =>
        allow(tx, { connectionID, purpose }, action, operation),
      ),
    }),
  };
}

function readGrant(tx: ReadTx<ModelsScope>, input: Access) {
  return tx.db
    .selectFrom('models_grants')
    .selectAll()
    .where('connection_id', '=', input.connectionID)
    .where('purpose', '=', input.purpose)
    .executeTakeFirst();
}

export async function resolveAccount(
  tx: ReadTx<ModelsScope>,
  deps: AccountDeps,
  input: Access & { model: string; grantID?: string },
): Promise<Resolution> {
  const connectionID = input.connectionID;
  const purpose = input.purpose;
  const model = input.model;

  const connection = await readConnection(tx, connectionID, deps.credentials);

  const row = connection.row;

  if (row === null) {
    return { kind: 'missing', message: 'Choose an existing account.' };
  }

  const product = deps.products.find((candidate) => candidate.id === row.provider);
  const use = product?.purposes.find((candidate) => candidate.id === purpose);
  const credential = deps.credentials[row.provider];

  if (use === undefined || credential === undefined || !isInstalled(tx.wired, use)) {
    return { kind: 'unsupported', message: 'Choose an account that supports this use.' };
  }

  if (connection.state === 'ended') {
    return { kind: 'expired', message: 'Renew this account before using it.' };
  }

  if (connection.state === 'key-refused') {
    return { kind: 'refused', message: 'The provider refused this key. Check the account.' };
  }

  if (connection.ref === null) {
    return { kind: 'disconnected', message: 'Finish connecting the account.' };
  }

  const grant = await readGrant(tx, input);

  if (grant === undefined || (input.grantID !== undefined && input.grantID !== grant.grant_id)) {
    return {
      kind: 'disallowed',
      message: `Allow ${purpose.replaceAll('-', ' ')} for this account and try again.`,
    };
  }

  const approved = await readHasApproval(tx, grant, use);

  if (!approved) {
    return {
      kind: 'disallowed',
      message: 'Approve the new destination or credential placement for this use.',
    };
  }

  const sealed =
    use.temporaryUploads === true
      ? credential.prepareUpload(connection.ref, purpose, grant.grant_id)
      : { secret: credential.sealFor(connection.ref, purpose, grant.grant_id) };

  return {
    kind: 'ready',
    provider: row.provider,
    label: await readLabel(tx, row),
    uses: [
      { type: 'models.connection', id: connectionID },
      { type: 'models.permission', id: grant.grant_id },
    ],
    revision: row.revision,
    connectedSeq: row.connected_seq ?? 0,
    wasRefused: row.refused_at_ms !== null,
    origin: use.origin,
    route: { connectionID, grantID: grant.grant_id, model },
    actionID: grant.action_id === null ? null : toTagged<ActionID>(grant.action_id),
    ...sealed,
  };
}
