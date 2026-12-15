import { cardProvider } from '../feature/card-provider';
import type { CardProvider } from '../feature/card-provider';
import type { AnyPartDeclaration } from '../types';
import { callsPartDeclarations } from './calls-part-declarations';
import { channelsPartDeclarations, pushSendPartDeclarations } from './channels-part-declarations';
import { devicesPartDeclarations } from './devices-part-declarations';
import { frontPartDeclarations } from './front-part-declarations';
import { memoryPartDeclarations } from './memory-part-declarations';
import { restartSweepPartDeclarations } from './restart-sweep-part-declarations';
import type { ServerPartValues } from './server-part-values';
import { toolPartDeclarations } from './tool-part-declarations';
import { workPartDeclarations } from './work-part-declarations';

export const serverPartDeclarations = buildServerPartDeclarations(cardProvider);

export function buildServerPartDeclarations(
  cards: CardProvider,
): readonly AnyPartDeclaration<ServerPartValues>[] {
  return [
    cards,
    ...frontPartDeclarations,

    // the feature parts that core parts read through uses come before them, because a part reads only
    // the parts that started ahead of it
    ...pushSendPartDeclarations,
    ...callsPartDeclarations,
    ...devicesPartDeclarations,
    ...toolPartDeclarations,
    ...restartSweepPartDeclarations,
    ...memoryPartDeclarations,
    ...workPartDeclarations,
    ...channelsPartDeclarations,
  ];
}
