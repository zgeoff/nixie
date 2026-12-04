import type { WriteGuard } from '@heynixie/log/records';

export interface GroupWriteRequest {
  readonly name: string;
  readonly guard: WriteGuard;
}
