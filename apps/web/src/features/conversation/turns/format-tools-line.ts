import { formatTokenCount } from './format-token-count.ts';
import type { PlacedTool, Turn } from './types.ts';

// What the closed line of some tools says: what each worked on, then what the turn came to once it
// ended, such as: Search the notebook for tomatoes · 2 memories · 41k / 200k · 12.3s. shown: how many
// items of each feature the turn was shown.
export function formatToolsLine(
  tools: readonly PlacedTool[],
  totals: Turn | null,
  shown: readonly string[],
): string {
  return [
    ...(tools.length === 0 ? [] : [tools.map((tool) => formatToolWork(tool)).join('; ')]),
    ...(totals === null ? [] : shown),
    ...(totals === null || totals.context === null
      ? []
      : [
          `${formatTokenCount(totals.context.tokens)} / ${formatTokenCount(totals.context.window)}`,
        ]),
    ...(totals === null || totals.endedAtMs === null
      ? []
      : [formatDuration(totals.endedAtMs - totals.startedAtMs)]),
  ].join(' · ');
}

const longestWork = 80;

// A tool whose words nixie keeps back or no longer has shows its name.
function formatToolWork(tool: PlacedTool): string {
  const work = tool.record?.summary?.sentence ?? tool.name.replaceAll(/[_.]+/gu, ' ');

  return work.length > longestWork ? `${work.slice(0, longestWork)}…` : work;
}

function formatDuration(durationMs: number): string {
  const seconds = Math.max(0, durationMs) / 1000;

  return seconds < 60
    ? `${seconds.toFixed(1)}s`
    : `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`;
}
