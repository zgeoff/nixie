import type { HealthAnswer } from '@heynixie/contract/host';
import type { HostRequested } from '@heynixie/local-server';

export interface HealthRequest {
  // Asks the nixie that runs beside the socket.
  readonly requestHealth: (socketPath: string) => Promise<HostRequested<HealthAnswer>>;
  readonly socketPath: string;

  // Asks only whether nixie answers, however it is.
  readonly isLiveOnly: boolean;
  readonly print: (line: string) => void;
}

// Asks the running nixie how it is, prints the report as one JSON line and returns the exit code: 0
// when nixie is ready, or whenever it answers for a caller that asks only that.
export async function runHealth(request: HealthRequest): Promise<number> {
  const requested = await request.requestHealth(request.socketPath);

  if (requested.kind === 'not-running') {
    request.print(
      `refused not-running: no nixie answers at ${request.socketPath}; run nixie start first`,
    );

    return 1;
  }

  if (requested.kind === 'failed') {
    request.print(`refused failed: nixie answered ${requested.detail}`);

    // An error is an answer too, so nixie is live.
    return request.isLiveOnly ? 0 : 1;
  }

  request.print(JSON.stringify(requested.value));

  return request.isLiveOnly || requested.value.status === 'ready' ? 0 : 1;
}
