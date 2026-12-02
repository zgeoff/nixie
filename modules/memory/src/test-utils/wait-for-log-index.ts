import { expect } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import type { LogIndex } from '../log/start-log-index';

// Resolves once the index finished its start build: the word half, or the meaning half.
export async function waitForLogIndex(
  index: Pick<LogIndex, 'isMeaningReady' | 'isReady'>,
  half: 'words' | 'meaning',
): Promise<void> {
  await waitFor(() => {
    const isReady = half === 'words' ? index.isReady() : index.isMeaningReady();

    expect(isReady).toBe(true);
  });
}
