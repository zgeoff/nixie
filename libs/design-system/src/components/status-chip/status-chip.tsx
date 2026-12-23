import { css } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';

const chipStyles = css({ height: '[36px]', position: 'relative', width: '[152px]' });

const slipStyles = css({
  backgroundColor: 'bg.slip',
  borderRadius: 'chip',
  height: 'full',
  left: '7',
  position: 'absolute',
  top: '8',
  width: 'full',
});

const faceStyles = css({
  backgroundColor: 'bg.card',
  borderColor: 'border.card',
  borderRadius: 'chip',
  borderStyle: 'solid',
  borderWidth: 'block',
  boxShadow: '[inset 0 0 0 0.25px {colors.border.card}]',
  height: 'full',
  position: 'relative',
  width: 'full',
});

const stateStyles = css({
  left: '14',
  position: 'absolute',
  textStyle: 'chip',
  top: '[6.5px]',
  whiteSpace: 'nowrap',
});

const barStyles = css({
  backgroundColor: 'bright.blank',
  borderColor: 'border.block',
  borderRadius: '[3px]',
  borderStyle: 'solid',
  borderWidth: 'picture',
  height: '[8px]',
  left: '[96px]',
  position: 'absolute',
  top: '[calc({borderWidths.picture} - 8px)]',
  width: '42',
});

const waitingStyles = css({
  backgroundColor: 'bright.pink',
  borderColor: 'border.block',
  borderRadius: '[7px]',
  borderStyle: 'solid',
  borderWidth: 'picture',
  boxShadow: '[inset 0 -3px 0 {colors.lip.pink}]',
  height: '22',
  left: '[105px]',
  position: 'absolute',
  top: '[calc(2 * {borderWidths.picture} - 30px)]',
  width: '24',
});

const sheenStyles = css({
  fill: '[none]',
  height: '22',
  left: '[calc(-1 * {borderWidths.picture})]',
  position: 'absolute',
  stroke: '[#ffffffb0]',
  strokeLinecap: 'round',
  strokeWidth: '[1.8px]',
  top: '[calc(-1 * {borderWidths.picture})]',
  width: '24',
});

export interface StatusChipProps extends Omit<
  ComponentProps<'section'>,
  'children' | 'className' | 'style'
> {
  readonly isWaiting: boolean;
  readonly state: string;
}

// nixie's card on a phone
export function StatusChip(props: StatusChipProps) {
  const { isWaiting, state, ...sectionProps } = props;

  return (
    <section aria-label="nixie" {...sectionProps} className={chipStyles}>
      <div aria-hidden="true" className={slipStyles} />
      <div className={faceStyles}>
        <p className={stateStyles}>{state}</p>
      </div>
      {isWaiting && (
        <div aria-hidden="true">
          <div className={barStyles} />
          <div className={waitingStyles}>
            <svg className={sheenStyles} viewBox="0 0 24 22">
              <path d="M5 9q0.5-3.5 4-4" />
            </svg>
          </div>
        </div>
      )}
    </section>
  );
}
