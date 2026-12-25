import type { FeatureNetwork, SealedSecret } from '@heynixie/kernel';

export interface KagiOptions {
  // What one search costs. Left out, it is what Kagi's price list says.
  readonly dollars?: number;

  // Where a search goes. Left out, it is Kagi's own address.
  readonly address?: string;
}

export interface KagiInput {
  readonly query: string;
  readonly limit: number;

  // the domains to keep the hits to, or none for every site
  readonly sites: readonly string[];
  readonly freshness: 'day' | 'week' | 'month' | null;
}

export interface KagiReach {
  readonly network: Pick<FeatureNetwork, 'fetch'>;
  readonly key: SealedSecret;
  readonly signal: AbortSignal;
}

interface KagiHit {
  readonly title: string;
  readonly url: string;
  readonly snippet: string | null;
  readonly date: string | null;
}

export type KagiReply =
  | { readonly kind: 'hits'; readonly hits: readonly KagiHit[] }
  | {
      readonly kind: 'rate-limited';
      readonly retryAfterMs: number | null;
      readonly detail: string | null;
    }
  | { readonly kind: 'refused' | 'failed'; readonly detail: string | null }

  // an answer that holds no results that nixie can read
  | { readonly kind: 'unreadable'; readonly detail: string };

export interface KagiSearch {
  readonly name: string;
  readonly address: string;
  readonly dollars: number;
  readonly readHits: (input: KagiInput, reach: KagiReach) => Promise<KagiReply>;
}
