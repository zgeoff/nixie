import type { HttpClient } from '@wringer/http';

export interface ListenerContext {
  readonly drivers: { readonly http: HttpClient };
}
