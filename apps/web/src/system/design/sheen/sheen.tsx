import { cva } from '../../../styled-system/css';

// The short arc of light over the top left corner of a pressable. It sits inside the border, so it
// starts that far up and left of it to line up with the pressable's own corner.
const sheenStyles = cva({
  base: {
    fill: 'none',
    left: 'calc(-1 * {borderWidths.press})',
    pointerEvents: 'none',
    position: 'absolute',
    strokeLinecap: 'round',
    strokeWidth: '2px',
    top: 'calc(-1 * {borderWidths.press})',
  },
  variants: {
    size: {
      '38': { height: '38px', width: '38px' },
      '40': { height: '40px', width: '40px' },
      '44': { height: '44px', width: '44px' },
      '46': { height: '46px', width: '46px' },
      '48': { height: '48px', width: '48px' },
    },
    tone: {
      bright: { stroke: 'sheen.bright' },
      plain: { stroke: 'sheen.plain' },
    },
  },
});

const arcs = { block: 'M6.2 13.4q0.9-5 5.8-6.6', round: 'M8.6 16.4q1.2-5.2 6-7.8' };

interface SheenProps {
  readonly shape?: keyof typeof arcs;
  readonly size: '38' | '40' | '44' | '46' | '48';
  readonly tone: 'bright' | 'plain';
}

export function Sheen(props: SheenProps) {
  return (
    <svg
      aria-hidden="true"
      className={sheenStyles({ size: props.size, tone: props.tone })}
      viewBox="0 0 42 42"
    >
      <path d={arcs[props.shape ?? 'round']} />
    </svg>
  );
}
