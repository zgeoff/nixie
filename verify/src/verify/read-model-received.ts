import type { HttpClient } from '@wringer/http';
import { controlRoutes } from './harness/control-routes';
import { postControl } from './post-control';
import { refuseHarnessless } from './refuse-harnessless';

interface HarnessContext {
  readonly target: string;
  readonly drivers: { readonly http: HttpClient };
}

// Counts the requests of the scripted model that held the text. It checks no value.
export function readModelReceived(ctx: HarnessContext, text: string) {
  refuseHarnessless(ctx.target, 'model received');

  return postControl(ctx.drivers.http, controlRoutes.modelReceived, { text });
}
