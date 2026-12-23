import { connect } from 'node:net';
import type { Socket } from 'node:net';
import { PlaceRefusedError } from '@heynixie/kernel';
import { readCheckedAddress } from '../read-checked-address.ts';
import type { AddressLookup } from '../read-checked-address.ts';
import type { ProxyTarget } from './parse-proxy-target.ts';
import type { ProxyRefusal } from './types.ts';

const FAILED: ProxyRefusal = { status: '502 Bad Gateway', reason: 'the connection failed' };

// Connects to the address it checked, or says why not. The connection ends with the guest's.
export async function connectChecked(
  client: Socket,
  target: ProxyTarget,
  lookup: Omit<AddressLookup, 'origin'>,
): Promise<Socket | ProxyRefusal> {
  const address = await readAddress(target.host, { ...lookup, origin: target.host });

  if (typeof address === 'object') {
    return address;
  }

  // The guest can leave during the lookup, and then nobody would close the connection.
  if (client.destroyed) {
    return FAILED;
  }

  const state = { isConnected: false };
  const site = connect({ host: address, port: target.port });
  const opened = Promise.withResolvers<Socket | ProxyRefusal>();

  site.once('connect', () => {
    state.isConnected = true;

    opened.resolve(site);
  });

  site.on('error', () => {
    opened.resolve(FAILED);
    site.destroy();
  });

  // After the site has answered in full, the pipe has already ended the guest's side.
  site.once('close', (hasFailed: boolean) => {
    opened.resolve(FAILED);

    if (hasFailed && state.isConnected) {
      client.destroy();
    }
  });

  client.once('close', () => {
    site.destroy();
  });

  return opened.promise;
}

async function readAddress(host: string, lookup: AddressLookup): Promise<string | ProxyRefusal> {
  try {
    return await readCheckedAddress(host, lookup);
  } catch (error) {
    return error instanceof PlaceRefusedError && !error.canClear
      ? { status: '403 Forbidden', reason: error.message }
      : FAILED;
  }
}
