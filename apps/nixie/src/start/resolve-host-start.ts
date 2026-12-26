import type { SearchService } from '@heynixie/search';
import { closeUnstartedSearch } from './close-unstarted-search.ts';
import type { HostRefusal } from './types.ts';

export interface UnstartedParts {
  readonly search: Pick<SearchService, 'close'>;
  readonly stopNetwork: () => void;
}

// Waits for a host's start. A refused or failed start never ran the services' own stops, so this
// stops the network and closes search's keyword indexes for it. A close that throws joins the
// refusal's detail, and never replaces the refusal or the start's own error.
export async function resolveHostStart<Result extends { readonly kind: 'started' } | HostRefusal>(
  start: Promise<Result>,
  parts: UnstartedParts,
): Promise<Result | HostRefusal> {
  const started = await start.catch(async (error: unknown) => {
    parts.stopNetwork();

    await closeUnstartedSearch(parts.search);

    throw error;
  });

  if (started.kind === 'refused') {
    parts.stopNetwork();

    const closing = await closeUnstartedSearch(parts.search);

    return { ...started, detail: [started.detail, ...closing].join('; ') };
  }

  return started;
}
