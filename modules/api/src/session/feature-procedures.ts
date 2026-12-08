import type { DeviceEvent } from '@heynixie/contract';
import type { APIContext } from '../types';
import type { createCallsOffProcedures } from './create-calls-off-procedures';
import type { createDevicesOffProcedures } from './create-devices-off-procedures';
import type { createHostMcpOffProcedures } from './create-host-mcp-off-procedures';
import type { createHostSpendOffProcedures } from './create-host-spend-off-procedures';
import type { createMcpOffProcedures } from './create-mcp-off-procedures';
import type { createSpendOffProcedures } from './create-spend-off-procedures';
import type { createVaultOffProcedures } from './create-vault-off-procedures';
import type { createWalletOffProcedures } from './create-wallet-off-procedures';

type CallsProcedures = ReturnType<typeof createCallsOffProcedures>;

type DevicesProcedures = ReturnType<typeof createDevicesOffProcedures>;

type McpProcedures = ReturnType<typeof createMcpOffProcedures>;

type HostMcpProcedures = ReturnType<typeof createHostMcpOffProcedures>;

type SpendProcedures = ReturnType<typeof createSpendOffProcedures>;

type VaultProcedures = ReturnType<typeof createVaultOffProcedures>;

type WalletProcedures = ReturnType<typeof createWalletOffProcedures>;

type HostSpendProcedures = ReturnType<typeof createHostSpendOffProcedures>;

interface DeviceStreamRequest {
  readonly sessionToken: string | undefined;
  readonly pixels: {
    readonly width: number;
    readonly height: number;
    readonly pixelRatio: number;
    readonly timeZone?: string;
  };
  readonly signal: AbortSignal | undefined;

  // the refusals of a session that holds no device row
  readonly buildUnauthorized: () => Error;
  readonly buildNotADevice: () => Error;
}

export type DeviceStreamEvent =
  | { readonly kind: 'opened' }
  | { readonly kind: 'device'; readonly event: DeviceEvent };

// The procedures and routes that a feature supplies when it is on. The router mounts the answers of
// a feature that is off in place of one that is missing.
export interface FeatureProcedures {
  readonly calls?: (context: APIContext) => CallsProcedures;
  readonly devices?: (context: APIContext) => DevicesProcedures;
  readonly mcp?: (context: APIContext) => McpProcedures;
  readonly hostMcp?: (context: APIContext) => HostMcpProcedures;
  readonly spend?: (context: APIContext) => SpendProcedures;
  readonly vault?: (context: APIContext) => VaultProcedures;
  readonly wallet?: (context: APIContext) => WalletProcedures;
  readonly hostSpend?: (context: APIContext) => HostSpendProcedures;

  // Answers a request for a device page's frame or file, or null for any other path.
  readonly devicePages?: (context: APIContext, request: Request) => Promise<Response> | null;

  // Opens the device form of the live stream.
  readonly deviceStream?: (
    context: APIContext,
    request: DeviceStreamRequest,
  ) => Promise<AsyncGenerator<DeviceStreamEvent, void, undefined>>;
}
