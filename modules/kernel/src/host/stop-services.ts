import { toErrorFields } from '@heynixie/logger';
import { describeError } from '../act/describe-error.ts';
import type { Log } from '../types.ts';
import type { NamedService } from './create-host.ts';

// Each service's own stop, which keeps to the timeout itself. A throw lands in the report.
export async function stopServices(
  services: readonly NamedService[],
  timeoutMs: number,
  log: Log,
): Promise<string[]> {
  const reports = await Promise.all(
    services.map(async (service) => {
      try {
        const failed = await service.running.stop?.(timeoutMs);

        if (failed !== undefined && failed.length > 0) {
          log(
            'kernel.stop_failed',
            { step: 'service', service: service.name, failures: failed.length },
            'error',
          );
        }

        return failed ?? [];
      } catch (error) {
        const fields = { step: 'service', service: service.name, ...toErrorFields(error) };

        log('kernel.stop_failed', fields, 'error');

        return [`service ${service.name}: ${describeError(error)}`];
      }
    }),
  );

  return reports.flat();
}
