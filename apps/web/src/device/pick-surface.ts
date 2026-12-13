import type { ScreenContent } from '@heynixie/contract';
import type { DeviceSurface } from '@heynixie/wire/render';
import { pickDeviceSurface } from '@heynixie/wire/render';
import type { DeviceLayout, ScreenEvent } from './types';

export type Surface = DeviceSurface<ScreenContent, NonNullable<DeviceLayout>>;

export function pickSurface(event: ScreenEvent | null, layout: DeviceLayout): Surface {
  return pickDeviceSurface(event, layout);
}
