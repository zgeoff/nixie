import { toServerAddress } from '../address/to-server-address.ts';

interface Server {
  readonly name: string;
  readonly url: string;
  readonly about: string | null;
  readonly clientID: string;
  readonly scopes: readonly string[];
}

export function buildHistoricalConnection(server: Server) {
  return {
    name: server.name,
    about: server.about,
    connectedBy: null,
    address: { ...toServerAddress(new URL(server.url).href, null) },
    access: { clientID: server.clientID, scopes: [...server.scopes], keepsSignIn: false },
  };
}
