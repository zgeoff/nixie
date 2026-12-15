import { adminStore } from './admin-store';
import { deviceStore } from './device-store';
import { mockViewStore } from './mock-view-store';
import { pauseStore } from './pause-store';
import { pushStore } from './push-store';
import { spendStore } from './spend-store';
import { surroundingsRows } from './surroundings-rows';
import { vaultStore } from './vault-store';
import { walletStore } from './wallet-store';
import { writtenSkillRows } from './written-skill-rows';

// Resets each store that keeps its own state, beside the collections of the main store.
export function resetSubStores(): void {
  deviceStore.reset();
  pauseStore.reset();
  pushStore.reset();
  spendStore.reset();
  surroundingsRows.clear();
  adminStore.reset();
  vaultStore.reset();
  walletStore.reset();
  mockViewStore.reset();
  writtenSkillRows.clear();
}
