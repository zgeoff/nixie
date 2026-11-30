import type { ImageProvider, SearchProvider } from '@heynixie/connectors/connector';
import type { ImagesConfig } from '@heynixie/connectors/image';

export interface ConversationSearch {
  readonly provider: SearchProvider;
  readonly dailyCallCap: number;
  readonly priceMicros: number;
}

export interface ConversationImages {
  readonly config: ImagesConfig;
  readonly providers: Readonly<Record<string, ImageProvider>>;
}
