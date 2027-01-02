import type { ComponentProps, ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { css, cva } from '../../../styled-system/css';

const cardStyles = cva({
  base: {
    borderRadius: 'approval',
    minWidth: '0',
    overflowWrap: 'anywhere',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    position: 'relative',
    isolation: 'isolate',
    '& button:focus-visible': {
      outline: '2px solid',
      outlineColor: 'link',
      outlineOffset: '2px',
    },
  },
  variants: {
    expanded: {
      false: {
        paddingInline: '4',
        paddingBlock: '2',
        backgroundColor: 'bg.slip',
      },
      true: {
        padding: '20px',
        marginInlineEnd: '7px',
        marginBottom: '7px',
        _phone: { padding: '14px' },
        borderColor: 'border.card',
        borderWidth: 'block',
      },
    },
    accent: {
      pink: {
        backgroundColor: 'bg.needsYou',
        _dark: { boxShadow: 'inset 0 -2px 0 {colors.bright.pink}' },
      },
      sky: {
        backgroundColor: 'bg.waiting',
        _dark: { boxShadow: 'inset 0 -2px 0 {colors.bright.sky}' },
      },
      none: {},
    },
    drawn: {
      true: {
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        _dark: { boxShadow: 'none' },
      },
    },
  },
});

const shape = css({
  position: 'absolute',
  inset: '-2px',
  zIndex: '-1',
  pointerEvents: 'none',
  overflow: 'visible',
  '& path:last-child': {
    fill: 'bg.approval',
    stroke: 'border.approval',
    strokeWidth: '2.25px',
  },
});

const slip = cva({
  variants: {
    tap: {
      true: { fill: 'bg.approvalSlip' },
      false: { fill: 'bg.waiting', _dark: { fill: 'bright.sky' } },
    },
  },
});

const buttons = css({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  minWidth: '0',
  columnGap: '6',
  rowGap: '3',
  paddingTop: '1',
  '& > *': { maxWidth: 'full' },
});

const primary = css({
  marginInlineStart: 'auto',
  marginInlineEnd: '-21px',
  marginBottom: '-21px',
  alignSelf: 'flex-end',
  display: 'grid',
  maxWidth: 'full',
  _phone: { marginInlineEnd: '-15px', marginBottom: '-15px' },
  '& > button': { minWidth: '6.5rem' },
});

interface ApprovalCardProps extends ComponentProps<'section'> {
  readonly expanded: boolean;
  readonly waiting: boolean;
  readonly needsTap: boolean;
  readonly primary: ReactNode;
  readonly secondary: ReactNode;
}

export function ApprovalCard(props: ApprovalCardProps): ReactNode {
  const { expanded, waiting, needsTap, primary: answer, secondary, children, ...section } = props;
  const accent = needsTap ? 'pink' : 'sky';
  const shapeRef = useRef<SVGSVGElement>(null);
  const button = useRef<HTMLDivElement>(null);
  const [path, setPath] = useState('');
  const hasAnswer = answer !== null;
  const opened = expanded && waiting;

  useLayoutEffect(() => {
    const box = shapeRef.current?.parentElement;
    const choice = button.current;

    if (box === undefined || box === null) {
      return () => {};
    }

    const draw = () => {
      setPath(buildApprovalPath(box.offsetWidth, box.offsetHeight, choice?.offsetWidth ?? 0));
    };

    const observer = new ResizeObserver(draw);

    draw();

    observer.observe(box);

    if (choice !== null) {
      observer.observe(choice);
    }

    return () => {
      observer.disconnect();
    };
  }, [opened, hasAnswer]);

  return (
    <section
      {...section}
      className={cardStyles({
        expanded,
        accent: waiting ? accent : 'none',
        drawn: opened && path !== '',
      })}
    >
      {opened ? (
        <svg aria-hidden="true" className={shape} ref={shapeRef} height="100%" width="100%">
          <path className={slip({ tap: needsTap })} d={path} transform="translate(6 6)" />
          <path d={path} />
        </svg>
      ) : null}
      {children}
      {secondary === null && !hasAnswer ? null : (
        <div className={buttons}>
          {secondary}
          {hasAnswer ? (
            <div ref={button} className={primary}>
              {answer}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

// The outline follows the words and leaves the primary button its own corner.
function buildApprovalPath(width: number, height: number, buttonWidth: number): string {
  if (width < 44 || height < 44) {
    return '';
  }

  const notch = buttonWidth + 12;
  const top = `M22 0h${width - 44}a22 22 0 0 1 22 22`;
  const end = `a22 22 0 0 1-22-22v-${height - 44}a22 22 0 0 1 22-22z`;

  if (buttonWidth === 0 || notch + 44 > width || height < 100) {
    return `${top}v${height - 44}a22 22 0 0 1-22 22h-${width - 44}${end}`;
  }

  return `${top}v${height - 100}a22 22 0 0 1-22 22h-${notch - 40}a18 18 0 0 0-18 18v16a22 22 0 0 1-22 22h-${width - notch - 44}${end}`;
}
