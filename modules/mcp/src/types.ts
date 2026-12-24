import type { ActionID, FeatureNetwork, SealedSecret } from '@heynixie/kernel';
import type { SecretHandle } from '@heynixie/secrets';
import type { z } from 'zod';
import type { listedToolSchema } from './schema/listed-tool-schema.ts';

export interface MCPScope {
  readonly name: 'mcp';
  readonly tables: object;
  readonly subjects: 'mcp.server';
}

// Where a server is. Each check and each request reads this, and never the text that the user typed.
export interface ServerAddress {
  readonly url: string;
  readonly origin: string;
  readonly path: string;
}

export type ListedTool = z.infer<typeof listedToolSchema>;

export interface ConnectedServer {
  // What the user calls it, such as garden.
  readonly name: string;

  // This one time that it was connected.
  readonly connectionID: string;
  readonly connectedBy: ActionID;
  readonly address: ServerAddress;
  readonly keyRef: string;

  // null until its tools are listed.
  readonly tools: readonly ListedTool[] | null;
}

export type Keys = Pick<SecretHandle, 'put' | 'remove' | 'seal'>;

// One server, over the network of the work that asks.
export interface ServerLine {
  readonly url: string;
  readonly network: FeatureNetwork;
  readonly key: SealedSecret;
}
