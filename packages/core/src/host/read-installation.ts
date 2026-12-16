import { getText } from '../rows/get-text.ts';
import type { Sql, Store } from '../types.ts';

// Empty means no schema object at all, as a new store opens. Partial means tables with no
// installation row: an install or import stopped part way, and only the operator can say which.
export type InstallationState =
  | { readonly kind: 'empty' }
  | { readonly kind: 'partial' }
  | { readonly kind: 'staged'; readonly installationID: string }
  | { readonly kind: 'active'; readonly installationID: string };

export function readInstallation(store: Store, sql: Sql): InstallationState {
  const catalog = store.readCatalog(sql);

  if (catalog.length === 0) {
    return { kind: 'empty' };
  }

  const hasTable = catalog.some(
    (entry) => entry.type === 'table' && entry.name === 'core_installation',
  );

  if (!hasTable) {
    return { kind: 'partial' };
  }

  const row = sql.get('SELECT installation_id, activated_at_ms FROM core_installation');

  if (row === undefined) {
    return { kind: 'partial' };
  }

  const installationID = getText(row, 'installation_id');

  if (row['activated_at_ms'] === null) {
    return { kind: 'staged', installationID };
  }

  return { kind: 'active', installationID };
}

export const PARTIAL_STORE =
  'the store holds tables but no installation, left by an install or import that stopped part way; move the file aside and check what it holds before you run again';
