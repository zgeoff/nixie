import type { HttpClient } from '@wringer/http';

export interface CodingContext {
  readonly drivers: { readonly http: HttpClient };
}
