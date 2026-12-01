import type { ImageProvider, ImagesConfig } from '@heynixie/connectors/image';
import type { AudioListener } from '@heynixie/connectors/listen';
import type { SearchProvider } from '@heynixie/connectors/search';

export interface ConversationSearch {
  readonly provider: SearchProvider;
  readonly dailyCallCap: number;
  readonly priceMicros: number;
}

export interface ConversationListen {
  readonly listener: AudioListener;
  readonly priceMicrosPerSecond: number;
  readonly priceMicrosPerCall: number;
}

export interface ConversationImages {
  readonly config: ImagesConfig;
  readonly providers: Readonly<Record<string, ImageProvider>>;
}
