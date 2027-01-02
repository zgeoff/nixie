import { Note } from '@heynixie/design-system';
import { css, cx } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { ReadProblem } from '../../../system/act/read-problem.tsx';
import type { TurnPart } from '../turns/collect-turn-parts.ts';
import { collectTurnParts } from '../turns/collect-turn-parts.ts';
import { formatDuration } from '../turns/format-duration.ts';
import { pickToolTone } from '../turns/pick-tool-tone.ts';
import { useTurnTranscript } from '../turns/use-turn-transcript.ts';
import type { ReplyDetails } from './types.ts';

interface TimeStripProps {
  readonly reply: ReplyDetails;
}

// It holds its height while the times load, so the rows under it stay where they are.
const frame = css({ display: 'grid', flexShrink: 0, gap: '1.5', minHeight: '42px' });

const strip = css({
  borderBottomWidth: '2px',
  borderColor: 'border.ground',
  display: 'flex',
  gap: '2px',
});

// The model's blocks are filled and a tool's are striped, so the two differ with no colour.
const block = css({
  backgroundColor: 'bg.raised',
  borderColor: 'border.press',
  borderRadius: '5px',
  borderWidth: 'thin',
  flexBasis: '0',
  height: '14px',
  minWidth: '4px',
  '&[data-kind=tool]': {
    backgroundImage:
      'repeating-linear-gradient(135deg, transparent 0 3px, {colors.text.muted} 3px 4px)',
  },

  // what passed around the rest, which shows as open ground
  '&[data-kind=other]': {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
    minWidth: '0',
  },
  '&[data-tone=yellow]': { backgroundColor: 'bright.yellow', borderColor: 'border.block' },
  '&[data-tone=sky]': { backgroundColor: 'bright.sky', borderColor: 'border.block' },
  '&[data-tone=pink]': { backgroundColor: 'bright.pink', borderColor: 'border.block' },
});

const key = css({ alignItems: 'center', display: 'inline-flex', gap: '1.5', marginInlineEnd: '4' });

const swatch = css({
  flex: '0 0 14px!',
  '&[data-kind=other]': { borderBottomColor: 'border.ground!', borderRadius: '0!' },
});

const KINDS = [
  { kind: 'model', label: 'Model' },
  { kind: 'tool', label: 'Tools' },
  { kind: 'other', label: 'Other' },
] as const;

// Where the time of a reply went: a block for each request and each tool, as wide as it was long, with
// what each kind came to.
export function TimeStrip(props: TimeStripProps): ReactNode {
  const reply = props.reply;
  const turn = reply.turn;
  const transcript = useTurnTranscript({ inboxID: reply.inboxID, turn, takesHeld: true });
  const read = transcript.read;
  const parts = collectTurnParts(read.data ?? [], turn);

  const problem = (
    <ReadProblem read={read} showsEarlier={parts.length > 0}>
      The times did not load.
    </ReadProblem>
  );

  if (parts.length === 0) {
    const isLoading = !read.isError && (read.isFetching || transcript.isShort);

    return isLoading ? <div className={frame} /> : problem;
  }

  return (
    <>
      {problem}
      <div aria-label="Where the time went" className={frame} role="group">
        <div aria-hidden="true" className={strip}>
          {parts.map((part) => (
            <span
              className={block}
              data-kind={part.kind}
              data-tone={pickPartTone(part, reply)}
              key={part.key}
              style={{ flexGrow: part.durationMs }}
              title={`${part.name} · ${formatDuration(part.durationMs)}`}
            />
          ))}
        </div>
        <Note>
          {KINDS.map((shown) => {
            const ofKind = parts.filter((part) => part.kind === shown.kind);
            const totalMs = ofKind.reduce((total, part) => total + part.durationMs, 0);

            return ofKind.length === 0 ? null : (
              <span className={key} key={shown.kind}>
                <span aria-hidden="true" className={cx(block, swatch)} data-kind={shown.kind} />
                {shown.label} {formatDuration(totalMs)}
              </span>
            );
          })}
        </Note>
      </div>
    </>
  );
}

function pickPartTone(part: TurnPart, reply: ReplyDetails) {
  const tool = reply.tools.find(
    (placed) => placed.actionID !== null && placed.actionID === part.actionID,
  );

  return pickToolTone(tool ?? { outcome: part.outcome, record: null });
}
