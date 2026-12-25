import { skipToken, useQuery } from '@tanstack/react-query';
import { runRead } from '../act/run-read.ts';
import type { ReadAct } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from './use-nixie-client.ts';

// The zone nixie is set to, or null until the module that reads it answers. When no module reads it,
// or the read fails, the browser's own.
export function useNixieZone(): string | null {
  const nixie = useNixieClient();
  const read: ReadAct = (name, input) => runRead(nixie, name, input);
  const readZone = useWebModules().find((module) => module.readZone !== undefined)?.readZone;

  const zone = useQuery({
    queryKey: ['zone'],
    queryFn: readZone === undefined ? skipToken : () => readZone(read),
  });

  if (readZone !== undefined && zone.isPending) {
    return null;
  }

  return zone.data ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;
}
