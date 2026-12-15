import { buildWakeSources } from '@heynixie/triggers/wake';
import type { WakeSources } from '@heynixie/triggers/wake';
import type { Contribution } from '../feature/types';
import { mailSource } from './mail-source';
import { textSource } from './text-source';

export function buildServerWakeSources(contributions: readonly Contribution[]): WakeSources {
  return buildWakeSources(mailSource.collect(contributions), textSource.collect(contributions));
}
