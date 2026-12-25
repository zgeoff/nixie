import { useQuery } from '@tanstack/react-query';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { buildFileInfoKey } from './build-file-info-key.ts';

// What nixie answers about a file, such as its size, without its bytes.
export function useFileInfo(fileID: string) {
  const nixie = useNixieClient();

  return useQuery({
    queryKey: buildFileInfoKey(fileID),
    queryFn: () => nixie.client.act('files.open', { file: fileID }),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}
