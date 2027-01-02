import type {
  ActionID,
  Actor,
  FeatureNetwork,
  SealedSecret,
  WiredPort,
  WiredReadPort,
} from '@heynixie/kernel';
import type { ScopedHandle, Sites } from '@heynixie/secrets';
import type { Provider } from '../types.ts';

export interface Purpose {
  readonly requires?: string;
  readonly id: string;
  readonly disclosure: string;
  readonly origin: string;
  readonly sites: Sites;
  readonly within?: string;
  readonly allowOperation?: string;
  readonly models?: readonly string[];
  readonly catalogue?: Catalogue;
  readonly temporaryUploads?: true;
  readonly stop?: WiredPort<[grantID: string, actor: Actor], void>;
}

export interface Media {
  readonly products: readonly Product[];
  readonly hasExecutor: (provider: string, purpose: string) => boolean;
}

export interface Product {
  readonly id: string;
  readonly name: string;
  readonly connect: Provider<unknown>['connect'];
  readonly purposes: readonly Purpose[];
}

export interface Selection {
  readonly name: string;
  readonly purpose: string;
  readonly model: string;
  readonly connectionID: string;
  readonly rates: readonly { readonly unit: string; readonly dollars: number | null }[];
}

export interface AccountDeps {
  readonly products: readonly Product[];
  readonly credentials: Readonly<Record<string, ScopedHandle>>;
}

export interface AccountRow {
  connection_id: string;
  provider: string;
  label_event_id: string;
  created_seq: number;
  connected_seq: number | null;
  ref: string | null;
  revision: number;
  retired: number;
  action_id: string | null;
  account_event_id: string | null;
  last_day: string | null;
  fingerprint: string | null;
  refused_at_ms: number | null;
}

export interface Catalogue {
  readonly list: (
    context: CatalogueContext,
  ) => Promise<readonly unknown[] | { readonly status: number }>;
  readonly validate: (rows: readonly unknown[]) => string | null;
}

export interface GrantRow {
  catalogue_event_id: string | null;
  catalogue_digest: string | null;
  stale: number;
  grant_id: string;
  connection_id: string;
  purpose: string;
  event_id: string;
  action_id: string | null;
  imported_event_id: string | null;
}

export interface AccountTables {
  readonly models_connections: AccountRow;
  readonly models_grants: GrantRow;
  readonly models_imports: {
    slot: string;
    connection_id: string | null;
    subject_id: string | null;
  };
}

export interface Route {
  readonly connectionID: string;
  readonly grantID: string;
  readonly model: string;
}

export interface ActiveGrant {
  readonly kind: 'ready';
  readonly label: string;
  readonly uses: readonly { readonly type: string; readonly id: string }[];
  readonly route: Route;
  readonly provider: string;
  readonly origin: string;
  readonly revision: number;
  readonly connectedSeq: number;
  readonly wasRefused: boolean;
  readonly actionID: ActionID | null;
  readonly secret: SealedSecret;
  readonly sealRemoval?: (url: string) => SealedSecret;
}

export type Resolution =
  | ActiveGrant
  | {
      readonly kind:
        | 'missing'
        | 'disconnected'
        | 'expired'
        | 'refused'
        | 'disallowed'
        | 'unsupported';
      readonly message: string;
    };

export type ResolveGrant = WiredReadPort<
  [selection: { connectionID: string; model: string; grantID?: string }],
  Resolution
>;

export interface CatalogueContext {
  readonly network: FeatureNetwork;
  readonly signal: AbortSignal;
  readonly secret: SealedSecret;
}
