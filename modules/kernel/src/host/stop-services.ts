import { describeError } from '../act/describe-error.ts';
import type { NamedService } from './create-host.ts';

// Each service's own stop, which keeps to the timeout itself. A throw lands in the report.
export async function stopServices(
  services: readonly NamedService[],
  timeoutMs: number,
): Promise<string[]> {
  const reports = await Promise.all(
    services.map(async (service) => {
      try {
        const failed = await service.running.stop?.(timeoutMs);

        return failed ?? [];
      } catch (error) {
        return [`service ${service.name}: ${describeError(error)}`];
      }
    }),
  );

  return reports.flat();
}
