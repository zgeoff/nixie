import { css, cva, cx } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';
import { match } from 'ts-pattern';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';

const rootStyles = css({
  '--rise': '0px',
  borderRadius: 'block',
  display: 'inline-flex',
  height: 'block',
  maxWidth: 'full',
  minWidth: '[0]',
  padding: '0',
  textAlign: 'left',
});

const pressableStyles = css({
  _active: { '--rise': '0px' },
  _disabled: { _hover: { '--rise': '0px' }, cursor: 'not-allowed', opacity: '[0.45]' },
  _hoverable: { _hover: { '--rise': '-2px' } },
  backgroundColor: '[transparent]',
  cursor: 'pointer',
});

interface SharedBlockProps {
  readonly isKept?: boolean;
  readonly label: string;
  readonly owner: 'nixie' | 'user';
}

interface PressBlockProps
  extends
    SharedBlockProps,
    Omit<
      ComponentProps<'button'>,
      'aria-expanded' | 'children' | 'className' | 'onClick' | 'style'
    > {
  readonly isOpen: boolean;
  readonly onPress: () => void;
}

interface StillBlockProps
  extends SharedBlockProps, Omit<ComponentProps<'div'>, 'children' | 'className' | 'style'> {
  readonly isOpen?: never;
  readonly onPress?: never;
}

export type BlockProps = PressBlockProps | StillBlockProps;

// One real thing. A block has no lip, because it opens something and does not act.
export function Block(props: BlockProps) {
  if (props.onPress === undefined) {
    const { isKept = false, label, owner, ...divProps } = props;

    return (
      <div {...divProps} className={rootStyles}>
        <BlockBody isKept={isKept} isOpen={false} label={label} owner={owner} />
      </div>
    );
  }

  const { isKept = false, isOpen, label, onPress, owner, ...buttonProps } = props;

  return (
    <button
      type="button"
      {...buttonProps}
      aria-expanded={isOpen}
      className={cx(rootStyles, pressableStyles, focusRingStyles)}
      onClick={onPress}
    >
      <BlockBody isKept={isKept} isOpen={isOpen} label={label} owner={owner} />
    </button>
  );
}

const bodyStyles = css({
  _calm: { translate: '[none]' },
  display: 'flex',
  maxWidth: 'full',
  minWidth: '[0]',
  position: 'relative',
  transitionDuration: 'settle',
  transitionProperty: '[translate]',
  transitionTimingFunction: 'spring',
  translate: '[0 var(--rise)]',
});

const outlineStyles = css({
  borderColor: 'border.slip',
  borderRadius: 'block',
  borderStyle: 'solid',
  borderWidth: 'thin',
  boxShadow: '[inset 0 0 0 0.75px {colors.border.slip}]',
  inset: '0',
  position: 'absolute',
});

// the fill slides off the outline when the block is open, and the words stay where they are
const fillStyles = cva({
  base: {
    borderRadius: 'block',
    borderStyle: 'solid',
    borderWidth: 'block',
    inset: '0',
    position: 'absolute',
    transitionDuration: 'settle',
    transitionProperty: '[translate]',
  },
  variants: {
    isOpen: { false: {}, true: { translate: '[5px 5px]' } },
    tone: {
      sky: {
        backgroundColor: 'bright.sky',
        borderColor: 'border.block',
        boxShadow: '[inset 0 0 0 0.25px {colors.border.block}]',
      },
      user: {
        backgroundColor: 'bg.raised',
        borderColor: 'border.press',
        boxShadow: '[inset 0 0 0 0.25px {colors.border.press}]',
      },
      yellow: {
        backgroundColor: 'bright.yellow',
        borderColor: 'border.block',
        boxShadow: '[inset 0 0 0 0.25px {colors.border.block}]',
      },
    },
  },
});

const wordsStyles = cva({
  base: {
    alignSelf: 'center',
    minWidth: '[0]',
    overflow: 'hidden',
    paddingInline: '16',
    position: 'relative',
    textOverflow: 'ellipsis',
    textStyle: 'block',
    whiteSpace: 'nowrap',
  },
  variants: {
    tone: {
      sky: { color: 'text.onBright' },
      user: { color: 'text' },
      yellow: { color: 'text.onBright' },
    },
  },
});

interface BlockBodyProps {
  readonly isKept: boolean;
  readonly isOpen: boolean;
  readonly label: string;
  readonly owner: SharedBlockProps['owner'];
}

function BlockBody(props: BlockBodyProps) {
  const ownerTone = match(props.owner)
    .with('nixie', () => 'sky' as const)
    .with('user', () => 'user' as const)
    .exhaustive();

  const tone = props.isKept ? 'yellow' : ownerTone;

  return (
    <span className={bodyStyles}>
      <span aria-hidden="true" className={outlineStyles} />
      <span aria-hidden="true" className={fillStyles({ isOpen: props.isOpen, tone })} />
      <span className={wordsStyles({ tone })}>{props.label}</span>
    </span>
  );
}
