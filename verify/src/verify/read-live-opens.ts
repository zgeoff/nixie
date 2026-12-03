import type { HttpClient } from '@wringer/http';
import { controlRoutes } from './harness/control-routes';
import { pickLiveOpensRefusal } from './pick-live-opens-refusal';
import { postControl } from './post-control';
import { refuseHarnessless } from './refuse-harnessless';
import { throwRefusal } from './throw-refusal';

interface LiveOpensContext {
  readonly target: string;
  readonly drivers: { readonly http: HttpClient };
}

export async function readLiveOpens(
  ctx: LiveOpensContext,
  expected: Parameters<typeof pickLiveOpensRefusal>[1],
): Promise<{ opened: number }> {
  refuseHarnessless(ctx.target, 'live opens');

  const counted = await postControl(ctx.drivers.http, controlRoutes.liveOpens, {});

  throwRefusal(pickLiveOpensRefusal(counted.opened, expected), counted);

  return counted;
}
