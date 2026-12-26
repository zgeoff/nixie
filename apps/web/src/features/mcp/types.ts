import type { OutputOf } from '@heynixie/contract';

export type ServersRead = OutputOf<'mcp.list-servers'>;

export type ShownServer = ServersRead['servers'][number];
