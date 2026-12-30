import type { ChatKit } from '../chat/types.ts';
import { buildReadWakeLimit } from './build-read-wake-limit.ts';
import { buildSetWakeLimit } from './build-set-wake-limit.ts';

export function buildWakeLimitOperations(kit: ChatKit) {
  return {
    'conversation.read-wake-limit': kit.operation(buildReadWakeLimit()),
    'conversation.set-wake-limit': kit.operation(buildSetWakeLimit()),
  };
}
