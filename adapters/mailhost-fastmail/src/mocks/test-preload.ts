import { afterEach } from 'bun:test';
import { addMockHandlers } from '@heynixie/mock-server';
import { jmapHandlers } from './jmap-handlers';
import { jmapStore } from './jmap-store';

addMockHandlers(...jmapHandlers);

afterEach(() => {
  jmapStore.reset();
});
