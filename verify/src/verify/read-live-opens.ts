import type { HttpClient } from '@wringer/http';
import { controlRoutes } from './harness/control-routes';
import { postControl } from './post-control';
import { refuseHarnessless } from './refuse-harnessless';

interface LiveOpensContext {
  readonly target: string;
  readonly drivers: { readonly http: HttpClient };
}

export function readLiveOpens(ctx: LiveOpensContext): Promise<{ opened: number }> {
  refuseHarnessless(ctx.target, 'live opens');

  return postControl(ctx.drivers.http, controlRoutes.liveOpens, {});
}
