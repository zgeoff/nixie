import { adminStore } from './admin-store';
import { deviceStore } from './device-store';
import { mockViewStore } from './mock-view-store';
import { pauseStore } from './pause-store';
import { spendStore } from './spend-store';

// Resets each store that keeps its own state, beside the collections of the main store.
export function resetSubStores(): void {
  deviceStore.reset();
  pauseStore.reset();
  spendStore.reset();
  adminStore.reset();
  mockViewStore.reset();
}
