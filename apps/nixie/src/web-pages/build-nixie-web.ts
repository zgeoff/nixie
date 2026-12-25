import type { AgentService } from '@heynixie/agent';
import type { SecretsService } from '@heynixie/secrets';
import type { ThreadsService } from '@heynixie/threads';
import { createWebPages } from '@heynixie/web-pages';
import type { SearchAllowance, SearchProvider } from '@heynixie/web-pages';
import type { NixieParts } from '../start/types.ts';

export interface NixieWebNeeds {
  readonly search: SearchProvider;
  readonly secretsService: Pick<SecretsService, 'scanText' | 'scrubText'>;

  // The allowance that each search is paid from.
  readonly paid: SearchAllowance;
  readonly threads: Pick<ThreadsService, 'readZone' | 'wasTyped'>;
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
    readZone: needs.threads.readZone,
    scanText: needs.secretsService.scanText,
    scrubText: needs.secretsService.scrubText,
  });
}
