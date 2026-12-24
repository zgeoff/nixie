import type { ActionID, FeatureNetwork, SealedSecret } from '@heynixie/kernel';
import type { SecretHandle, SignInHandle } from '@heynixie/secrets';
import type { z } from 'zod';
import type { leftOutToolSchema } from './schema/left-out-tool-schema.ts';
import type { listedToolSchema } from './schema/listed-tool-schema.ts';
import type { protocolFormSchema } from './schema/protocol-form-schema.ts';
import type { signInSiteSchema } from './schema/sign-in-site-schema.ts';

export interface MCPScope {
  readonly name: 'mcp';
  readonly tables: object;
  readonly subjects: 'mcp.server' | 'mcp.listing';
}

// Where a server is. Each check and each request reads this, and never the text that the user typed.
export interface ServerAddress {
  readonly url: string;
  readonly origin: string;
  readonly path: string;

  // The one private range that its address may be in, or null for a public address.
  readonly within: string | null;
}

export type ListedTool = z.infer<typeof listedToolSchema>;

export type LeftOutTool = z.infer<typeof leftOutToolSchema>;

// Which form of the protocol a server speaks.
export type ProtocolForm = z.infer<typeof protocolFormSchema>;

// Where you sign in to a server, as the server and the site describe themselves.
export type SignInSite = z.infer<typeof signInSiteSchema>;

export interface Listing {
  readonly tools: readonly ListedTool[];
  readonly leftOut: readonly LeftOutTool[];
  readonly protocol: ProtocolForm;
}

interface KeyAccess {
  readonly kind: 'key';
  readonly keyRef: string;
}

export interface SignInAccess {
  readonly kind: 'sign-in';
  readonly clientID: string;
  readonly scopes: readonly string[];
  readonly site: SignInSite | null;

  // The latest sign-in that you began and that has not come back, with the action that began it.
  readonly begun: { readonly signIn: string; readonly actionID: ActionID } | null;

  // The reference of its token, or null until you have signed in. It stays after the site ended the
  // sign-in, so that signing in again renews it.
  readonly tokenRef: string | null;
  readonly isEnded: boolean;
}

export interface ConnectedServer {
  // What the user calls it, such as garden.
  readonly name: string;
  readonly about: string | null;
  readonly id: string;
  readonly address: ServerAddress;
  readonly access: KeyAccess | SignInAccess;

  // The latest action of yours that let nixie go to the address, or null for a server that an import
  // brought and that you have not signed in to.
  readonly coveredBy: ActionID | null;

  // null until its tools are listed, as is the ID of the record that holds them.
  readonly listing: Listing | null;
  readonly listingID: string | null;

  // Each tool that it listed once and has dropped.
  readonly gone: readonly string[];

  // When the last listings that nixie kept came, the oldest first, since the user last changed it.
  readonly keptAtMs: readonly number[];
  readonly isUnhealthy: boolean;
}

export type Keys = Pick<SecretHandle, 'put' | 'remove' | 'seal'>;

export type SignIns = Pick<SignInHandle, 'begin' | 'remove' | 'seal'>;

// What each server's key or token is opened with as a request leaves.
export interface Seals {
  readonly keys: Pick<Keys, 'seal'>;
  readonly signIns: Pick<SignIns, 'seal'>;
}

// One server, over the network of the work that asks.
export interface ServerLine {
  readonly url: string;
  readonly network: FeatureNetwork;
  readonly secret: SealedSecret;
  readonly access: 'key' | 'sign-in';
}

export interface MCPLimits {
  // How long one server may take over all the pages of a listing.
  readonly listingMs: number;

  // How much of a text reply a caller reads.
  readonly textChars: number;
}
