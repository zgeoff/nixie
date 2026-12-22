import { WringerError } from '@wringer/core';
import type { HttpClient } from '@wringer/http';
import { controlRoutes } from './harness/control-routes.ts';
import { postControl } from './post-control.ts';

// Lists the signed-in devices, and fails with `check-failed` when none has the device name.
export async function readDeviceCheck(client: HttpClient, device: string) {
  const listed = await postControl(client, controlRoutes.devices, {});

  if (!listed.devices.some((signedIn) => signedIn.name === device)) {
    throw new WringerError('check-failed', {
      message: `no signed-in device has the name ${device}`,
      data: listed,
    });
  }

  return listed;
}
