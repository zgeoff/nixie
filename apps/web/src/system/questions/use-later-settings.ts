import { skipToken, useQuery } from '@tanstack/react-query';
import { runRead } from '../act/run-read.ts';
import type { ReadAct } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import type { LaterSettings } from './build-later-times.ts';

// The times nixie is set to put a card off to. Until the module that reads them answers, or when none
// does, the ones this app sets, or undefined for the usual ones.
export function useLaterSettings(): LaterSettings | undefined {
  const nixie = useNixieClient();
  const read: ReadAct = (name, input) => runRead(nixie, name, input);

  const readLaterTimes = useWebModules().find(
    (module) => module.readLaterTimes !== undefined,
  )?.readLaterTimes;

  const settings = useQuery({
    queryKey: ['later-times'],
    queryFn: readLaterTimes === undefined ? skipToken : () => readLaterTimes(read),
  });

  return settings.data ?? nixie.laterTimes;
}
