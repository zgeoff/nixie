import { match } from 'ts-pattern';
import type { HoldState } from '../../../system/timeline/types.ts';
import type { ConversationControl } from './types.ts';

export function collectOfferedControls(state: HoldState): readonly ConversationControl[] {
  return match(state)
    .returnType<readonly ConversationControl[]>()
    .with('none', () => ['pause', 'stop'])
    .with('paused', () => ['resume', 'stop'])
    .with('stopped', () => ['restart'])
    .with('paused-by-nixie', () => ['resume', 'pause', 'stop'])
    .exhaustive();
}
