import {
  conversationErasableDescriptor,
  imageErasableDescriptor,
  recordErasableDescriptor,
} from '@heynixie/api';
import { connectionErasableDescriptor } from '@heynixie/connections/runtime';
import type { ErasableDescriptor } from '@heynixie/log/erasure';
import {
  expiryErasableDescriptor,
  memoryItemErasableDescriptor,
  momentErasableDescriptor,
} from '@heynixie/memory';
import { noteErasableDescriptor } from '@heynixie/notebook';
import { phoneTextErasableDescriptor } from '@heynixie/phone';
import { projectErasableDescriptor } from '@heynixie/projects';
import { vaultEntryErasableDescriptor } from '@heynixie/vault';
import { walletRecordErasableDescriptor } from '@heynixie/wallet';

// The static descriptor of every kind nixie can forget, which the list generator and the partition
// test read without starting anything. The locked kinds join when they exist.
export const erasableDescriptors: readonly ErasableDescriptor[] = [
  memoryItemErasableDescriptor,
  momentErasableDescriptor,
  noteErasableDescriptor,
  recordErasableDescriptor,
  walletRecordErasableDescriptor,
  imageErasableDescriptor,
  conversationErasableDescriptor,
  connectionErasableDescriptor,
  phoneTextErasableDescriptor,
  projectErasableDescriptor,
  expiryErasableDescriptor,
  vaultEntryErasableDescriptor,
];
