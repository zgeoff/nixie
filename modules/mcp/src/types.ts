import type { ActionID, FeatureNetwork, JsonObject, SealedSecret } from '@heynixie/kernel';
import type { SecretHandle, SignInHandle } from '@heynixie/secrets';
import type { z } from 'zod';
import type { toolOverridesSchema } from './corrections/tool-overrides-schema.ts';
import type { callAskSchema } from './schema/call-ask-schema.ts';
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

// The user's corrections, by the full name of each tool, such as garden.water.
export type ToolCorrections = z.output<typeof toolOverridesSchema>;

export type ToolCorrection = ToolCorrections[string];

// A tool as the assistant gets it, once the user's correction took the place of its hints.
export type OfferedTool = ListedTool & {
  readonly correction: ToolCorrection | null;

  // The input form with each argument that the correction hides, so a change of one is a change of the
  // tool.
  readonly listedInput: JsonObject;
};

export interface Offer {
  readonly tools: readonly OfferedTool[];
  readonly leftOut: readonly LeftOutTool[];
}

export type PickOffer = (server: Pick<ConnectedServer, 'name' | 'listing'>) => Offer;

// A digest of the server and where it is, then one of all that the tool is.
export type ToolVersion = `${string}-${string}`;

export interface SignInAccess {
  readonly clientID: string;
  readonly scopes: readonly string[];
  readonly site: SignInSite | null;

  // The latest sign-in that you began and that has not come back, with the action that began it.
  readonly begun: { readonly signIn: string; readonly actionID: ActionID } | null;

  // The reference of its token, or null until you have signed in. It stays after the site ended the
  // sign-in, so that signing in again renews it.
  readonly tokenRef: string | null;

  // The user was signed in before and has to sign in again, because the site or a change of the server
  // ended the sign-in.
  readonly isEnded: boolean;
}

export interface ConnectedServer {
  // What the user calls it, such as garden.
  readonly name: string;
  readonly about: string | null;
  readonly id: string;
  readonly address: ServerAddress;

  // The place in the log of the event that put it at that address.
  readonly addressSeq: number;
  readonly access: SignInAccess & { readonly keyRef?: string };

  // The latest action of yours that let nixie go to the address, or null for a server that an import
  // brought and that you have not signed in to.
  readonly coveredBy: ActionID | null;

  // null until its tools are listed, as is the ID of the record that holds them.
  readonly listing: Listing | null;
  readonly listingID: string | null;

  // The place in the log of the listing since which each tool, by the server's own name for it, stands as
  // it does now.
  readonly toolSeqs: ReadonlyMap<string, number>;

  // Each tool that it listed once and has dropped.
  readonly gone: readonly string[];
  readonly isUnhealthy: boolean;
}

// What an attempt of a call last asked the user.
export type CallAsk = z.output<typeof callAskSchema>;

export type SignIns = Pick<SignInHandle, 'begin' | 'remove' | 'seal'>;

export interface ServerSecrets {
  readonly keys: Pick<SecretHandle, 'put' | 'remove' | 'seal'>;
  readonly signIns: SignIns;
}

// One server, over the network of the work that asks.
export interface ServerLine {
  readonly url: string;
  readonly network: FeatureNetwork;
  readonly secret: SealedSecret;
  readonly usesKey?: boolean;
}
