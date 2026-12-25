import type { AgentService } from '@heynixie/agent';
import type { SecretsService } from '@heynixie/secrets';
import type { ThreadsService } from '@heynixie/threads';
import { createWebPages } from '@heynixie/web-pages';
import type { PaidPort, SearchProvider } from '@heynixie/web-pages';
import type { NixieParts } from '../start/types.ts';

export interface NixieWebNeeds {
  readonly search: SearchProvider;
  readonly secretsService: Pick<SecretsService, 'scanText' | 'scrubText'>;

  // Records what each search costs.
  readonly paid: PaidPort;
  readonly threads: Pick<ThreadsService, 'wasTyped'>;
  readonly agent: Pick<AgentService, 'readTranscript'>;
}

// Web search, and pages, which nixie reads in a sandbox of its own. With no sandboxes
// every fetch refuses and says so.
export function buildNixieWeb(
  parts: Pick<NixieParts, 'clock' | 'pages' | 'web'>,
  needs: NixieWebNeeds,
) {
  return createWebPages({
    settings: parts.web?.limits ?? {},
    clock: parts.clock,
    reader: parts.pages?.reader ?? null,
    search: needs.search,
    paid: needs.paid,
    wasTyped: needs.threads.wasTyped,
    readTranscript: needs.agent.readTranscript,
    scanText: needs.secretsService.scanText,
    scrubText: needs.secretsService.scrubText,
  });
}
