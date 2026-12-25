import { SendRefusedError } from '@heynixie/kernel';
import { ServerFaultError } from '../server-fault-error.ts';

// Why a server could not be asked, in nixie's own words. An error that nixie didn't write can hold
// anything, such as the words of a system.
export function toReason(error: unknown): string {
  return error instanceof ServerFaultError || error instanceof SendRefusedError
    ? error.message
    : "nixie couldn't reach the server";
}
