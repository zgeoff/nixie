import { match } from 'ts-pattern';
import { formatDate } from './format-date.ts';
import type { ShownTool } from './types.ts';

type StoppedTool = Pick<ShownTool, 'allowances'> & {
  readonly full: NonNullable<ShownTool['full']>;
  readonly today: string;
};

// Why a tool makes no call now, and when it goes on.
export function formatFull(tool: StoppedTool): string {
  const full = tool.full;

  if (full.resetsOn === null) {
    return `Its allowance for a ${full.period} is 0, so this tool is off. Raise the allowance to use it again.`;
  }

  const again = `It works again on ${formatDate(full.resetsOn, tool.today)}.`;

  if (full.isAfterLoss) {
    return `This tool waits for a new ${full.period}, because nixie can't read every charge. ${again}${formatSooner(tool)}`;
  }

  const used = match(full.period)
    .with('day', () => "It has used today's allowance.")
    .with('week', () => "It has used this week's allowance.")
    .with('month', () => "It has used this month's allowance.")
    .exhaustive();

  return `${used} ${again}`;
}

// A shorter allowance may go on waiting once the limit of this period is off.
function formatSooner(tool: StoppedTool): string {
  const shorterThanWeek = tool.allowances.day === null ? null : 'day';
  const shorterThanMonth = tool.allowances.week === null ? shorterThanWeek : 'week';

  return match(tool.full.period)
    .with('day', () => '')
    .with('week', (period) => formatNoLimit(period, shorterThanWeek))
    .with('month', (period) => formatNoLimit(period, shorterThanMonth))
    .exhaustive();
}

function formatNoLimit(period: 'week' | 'month', shorter: 'day' | 'week' | null): string {
  const sooner = ` To use it sooner, choose No limit for the ${period}.`;

  return shorter === null ? sooner : `${sooner} It may then still wait for a new ${shorter}.`;
}
