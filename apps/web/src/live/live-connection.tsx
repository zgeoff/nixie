import type { ReactNode } from 'react';
import { useLiveConnection } from './use-live-connection';

// Keeps the tab's live stream open while a signed-in page shows.
export function LiveConnection(): ReactNode {
  useLiveConnection();

  return null;
}
