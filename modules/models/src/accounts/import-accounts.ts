import type { ModelChoice } from '@heynixie/agent';
import type { FeatureKit, WriteTx } from '@heynixie/kernel';
import type { SecretsService, Sites } from '@heynixie/secrets';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { pickChoices } from '../choices/pick-choices.ts';
import { SIGN_IN_KINDS, SIGN_IN_SUBJECT_TYPE } from '../constants.ts';
import { parseConnectedPayload } from '../providers/parse-connected-payload.ts';
import { modelsSettings } from '../settings/models-settings.ts';
import type { ModelsDeps, ModelsScope } from '../types.ts';
import { ACCOUNT_KINDS } from './accounts-projection.ts';
import { TEXT_USES } from './build-products.ts';
import { writeGrant } from './write-grant.ts';

interface FormerKey {
  readonly catalogue?: string | null;
  readonly slot: string;
  readonly provider: string;
  readonly subjectID: string;
  readonly ref: string;
  readonly actionID: string | null;
  readonly eventID: string | null;
  readonly purpose: string;
  readonly from: string;
}

export function importAccounts(
  kit: Pick<FeatureKit<ModelsScope>, 'port'>,
  deps: ModelsDeps<unknown>,
) {
  const importText = kit.port(async (tx) => {
    const whole = await tx.readIsWhole(['providers', 'sign-ins', 'connections']);

    invariant(whole, 'Cannot import incomplete model account history.');

    const rows = await tx.db
      .selectFrom('models_providers')
      .selectAll()
      .where('is_connected', '=', 1)
      .execute();

    const pending = await tx.db.selectFrom('models_sign_ins').selectAll().execute();

    const ids = new Map<string, string>();

    for (const provider of deps.providers) {
      const old = rows.find((item) => item.provider === provider.id);
      const attempt = pending.find((item) => item.provider === provider.id);

      if ((old === undefined && attempt === undefined) || provider.connect.kind === 'none') {
        continue;
      }

      const slot = `text/${provider.id}`;

      if ((await readImport(tx, slot)) !== undefined) {
        continue;
      }

      const handle = deps.credentials[provider.id];

      invariant(handle !== undefined);

      const list = await handle.list(tx);

      invariant(list.kept.length <= 1, 'More than one key belongs to a legacy provider.');

      const [kept] = list.kept;
      const subjectID = old?.subject_id ?? attempt?.subject_id ?? null;

      if (kept === undefined && attempt === undefined) {
        await writeImport(tx, slot, subjectID, null);

        continue;
      }

      const connectionID = await createAccount(tx, provider.id, `${provider.name} · Text`);

      if (old !== undefined && kept !== undefined) {
        const opened =
          old.account_event_id === null ? null : await tx.readPayload(old.account_event_id);

        const account =
          opened?.kind === 'present' ? parseConnectedPayload(opened.payload).account : undefined;

        await tx.append({
          kind: ACCOUNT_KINDS.activated,
          subject: { type: 'models.connection', id: connectionID },
          clear: {
            ref: kept.ref,
            revision: 1,
            actionID: old.action_id,
            lastDay: old.last_day,
            fingerprint: old.fingerprint,
            refusedAtMs: old.refused_at_ms,
          },
          payload: account === undefined ? {} : { account },
        });

        if (old.action_id !== null && kept.sites !== null) {
          for (const use of TEXT_USES) {
            await writeGrant(tx, {
              connectionID,
              purpose: use.id,
              sites: kept.sites,
              actionID: old.action_id,
              importedEventID: old.account_event_id,
            });
          }
        }

        ids.set(provider.id, connectionID);
      }

      if (attempt !== undefined) {
        await tx.dropWords({ type: SIGN_IN_SUBJECT_TYPE, id: attempt.subject_id });

        await tx.append({
          kind: SIGN_IN_KINDS.failed,
          subject: tx.newSubject(SIGN_IN_SUBJECT_TYPE),
          clear: {
            connectionID,
            actionID: attempt.action_id,
            revision: kept === undefined ? 0 : 1,
          },
          payload: { reason: 'This sign-in ended during the upgrade. Start a new sign-in.' },
        });
      }

      await writeImport(tx, slot, subjectID, connectionID);
    }

    if (ids.size > 0) {
      await bindChoices(tx, deps, ids);
    }
  });

  const importKey = kit.port(async (tx, key: FormerKey, transfer: SecretsService['transfer']) => {
    const done = await readImport(tx, key.slot);

    if (done !== undefined) {
      return { kind: 'imported' as const, connectionID: done.connection_id };
    }

    const product = deps.products.find((item) => item.id === key.provider);
    const use = product?.purposes.find((item) => item.id === key.purpose);

    if (product === undefined || use === undefined) {
      return { kind: 'absent' as const };
    }

    const sites = await transfer(tx.wired, {
      ref: key.ref,
      from: key.from,
      to: `models/${product.id}/`,
    });

    const raw =
      key.catalogue === null || key.catalogue === undefined
        ? null
        : z
            .string()
            .transform((text, ctx) => {
              try {
                const parsed: unknown = JSON.parse(text);

                return parsed;
              } catch {
                ctx.addIssue({ code: 'custom', message: 'Unreadable earlier catalogue.' });

                return z.NEVER;
              }
            })
            .pipe(z.array(z.unknown()))
            .safeParse(key.catalogue);

    const catalogue = raw?.success === true ? (use.catalogue?.validate(raw.data) ?? null) : null;

    const bound =
      sites === null
        ? { connectionID: null, permission: null }
        : await importKeyAccount(
            tx,
            key,
            { name: product.name, origin: use.origin, catalogue },
            sites,
          );

    await writeImport(tx, key.slot, key.subjectID, bound.connectionID);

    return { kind: 'converted' as const, ...bound };
  });

  const startImport = kit.port(async (tx, slot: string) => {
    const previous = await readImport(tx, slot);

    if (previous !== undefined) {
      return false;
    }

    await writeImport(tx, slot, null, null);

    return true;
  });

  return { importText, importKey, startImport };
}

type Tx = WriteTx<ModelsScope>;

function readImport(tx: Tx, slot: string) {
  return tx.db.selectFrom('models_imports').selectAll().where('slot', '=', slot).executeTakeFirst();
}

async function writeImport(
  tx: Tx,
  slot: string,
  subjectID: string | null,
  connectionID: string | null,
) {
  await tx.append({
    kind: ACCOUNT_KINDS.imported,
    subject: tx.newSubject('models.import'),
    clear: { slot, subjectID, connectionID },
  });
}

async function createAccount(tx: Tx, provider: string, label: string) {
  const subject = tx.newSubject('models.connection');

  await tx.append({
    kind: ACCOUNT_KINDS.created,
    subject,
    clear: { provider },
    payload: { label },
  });

  return subject.id;
}

async function bindChoices(tx: Tx, deps: ModelsDeps<unknown>, ids: ReadonlyMap<string, string>) {
  const read = await modelsSettings.read(tx);

  invariant(
    !read.issues.some((issue) => issue.key === 'choices'),
    'Repair unreadable choices before upgrading.',
  );

  const choices = pickChoices(read.values, deps.first);

  const bind = (choice: ModelChoice) => {
    const connectionID = ids.get(choice.provider);

    return connectionID === undefined || choice.connectionID !== undefined
      ? choice
      : { ...choice, connectionID };
  };

  const result = await modelsSettings.change(tx, {
    choices: {
      conversation: choices.conversation === null ? null : bind(choices.conversation),
      small: choices.small === null ? null : bind(choices.small),
      agentModels: Object.fromEntries(
        Object.entries(choices.agentModels).map(([name, item]) => [
          name,
          { ...item, choice: bind(item.choice) },
        ]),
      ),
    },
  });

  invariant(result.kind !== 'invalid', 'Could not bind existing model choices.');
}

interface FormerProduct {
  readonly origin: string;
  readonly name: string;
  readonly catalogue: string | null;
}

async function importKeyAccount(tx: Tx, key: FormerKey, product: FormerProduct, sites: Sites) {
  const connectionID = await createAccount(tx, key.provider, `${product.name} · ${key.purpose}`);

  await tx.append({
    kind: ACCOUNT_KINDS.activated,
    subject: { type: 'models.connection', id: connectionID },
    clear: {
      ref: key.ref,
      revision: 1,
      actionID: key.actionID,
      lastDay: null,
      fingerprint: null,
      refusedAtMs: null,
    },
  });

  if (key.actionID !== null || (key.purpose === 'pictures' && key.eventID !== null)) {
    const subject = await writeGrant(tx, {
      connectionID,
      purpose: key.purpose,
      sites,
      actionID: key.actionID,
      importedEventID: key.eventID,
    });

    if (product.catalogue !== null) {
      await tx.append({
        kind: ACCOUNT_KINDS.catalogue,
        subject,
        clear: { digest: tx.fingerprint(product.catalogue) },
        payload: { models: product.catalogue },
      });

      await tx.append({ kind: ACCOUNT_KINDS.catalogue, subject, clear: { digest: null } });
    }

    return {
      connectionID,
      permission: { provider: key.provider, origin: product.origin, grantID: subject.id },
    };
  }

  return { connectionID, permission: null };
}
