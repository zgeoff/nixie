import { css } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { PictureBlock } from '../picture-block/picture-block.tsx';
import { Pressable } from '../pressable/pressable.tsx';
import { TextAction } from '../text-action/text-action.tsx';
import { buildApprovalPath } from './build-approval-path.ts';

const WIDTH = 349;
const HEIGHT = 216;

// the space under the words holds Always allow, the small answers and the notch
const cardStyles = css({
  minHeight: '[216px]',
  paddingBottom: '[116px]',
  paddingTop: '20',
  position: 'relative',
  width: '[349px]',
});

const shapeStyles = css({ left: '0', overflow: 'visible', position: 'absolute', top: '0' });
const slipStyles = css({ fill: 'bg.approvalSlip' });

const faceStyles = css({
  fill: 'bg.approval',
  stroke: 'border.approval',
  strokeWidth: '[2.25px]',
});

const wordsStyles = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '7',
  marginLeft: '22',
  position: 'relative',
  width: '[309px]',
});

const tapStyles = css({ alignItems: 'center', display: 'flex', gap: '8', textStyle: 'tapLabel' });
const tapBlockStyles = css({ height: '14', width: '14' });
const titleStyles = css({ textStyle: 'openedTitle' });
const reasonStyles = css({ textStyle: 'reason' });
const alwaysStyles = css({ bottom: '[54px]', left: '22', position: 'absolute' });

const answersStyles = css({
  display: 'flex',
  gap: '22',
  left: '22',
  position: 'absolute',
  top: '[calc(100% - 38px)]',
});

// a light Approve fills the notch, and a dark one leaves the page showing round it
const approveStyles = css({
  display: 'grid',
  position: 'absolute',
  right: '0',
  top: '[calc(100% - 44px - 2 * {borderWidths.press})]',
  width: '[calc(109px + 2.5 * {borderWidths.press})]',
});

export interface ApprovalCardProps extends Omit<
  ComponentProps<'article'>,
  'children' | 'className' | 'style' | 'title'
> {
  readonly onAlwaysAllow: () => void;
  readonly onApprove: () => void;
  readonly onDecline: () => void;
  readonly onDefer: () => void;
  readonly onEdit: () => void;
  readonly reason: string;
  readonly title: string;
}

// One approval open on a phone, with Approve in a notch cut from the bottom right corner.
export function ApprovalCard(props: ApprovalCardProps) {
  const { onAlwaysAllow, onApprove, onDecline, onDefer, onEdit, reason, title, ...articleProps } =
    props;

  const [height, setHeight] = useState(HEIGHT);
  const shapeRef = useRef<SVGSVGElement>(null);
  const titleID = useId();

  // the words decide the height, so the shape follows the box
  useEffect(() => {
    // found from the shape, so the article's own ref stays the caller's
    const box = shapeRef.current?.parentElement ?? null;

    const observer = new ResizeObserver(() => {
      if (box !== null && box.offsetHeight > 0) {
        setHeight(box.offsetHeight);
      }
    });

    if (box !== null) {
      observer.observe(box);
    }

    return () => {
      observer.disconnect();
    };
  }, []);

  const path = buildApprovalPath(WIDTH, height);

  return (
    <article aria-labelledby={titleID} {...articleProps} className={cardStyles}>
      <svg aria-hidden="true" className={shapeStyles} height={height} ref={shapeRef} width={WIDTH}>
        <path className={slipStyles} d={path} transform="translate(9 10)" />
        <path className={faceStyles} d={path} />
      </svg>
      <div className={wordsStyles}>
        <p className={tapStyles}>
          <svg aria-hidden="true" className={tapBlockStyles} viewBox="0 0 14 14">
            <PictureBlock border={2} height={14} radius={4} tone="pink" width={14} x={0} y={0} />
          </svg>
          Needs your tap
        </p>
        <h2 className={titleStyles} id={titleID}>
          {title}
        </h2>
        <p className={reasonStyles}>{reason}</p>
      </div>
      <div className={alwaysStyles}>
        <Pressable kind="plain" label="Always allow" onClick={onAlwaysAllow} size="small" />
      </div>
      <div className={answersStyles}>
        <TextAction onClick={onEdit} size="quiet">
          Edit
        </TextAction>
        <TextAction onClick={onDefer} size="quiet">
          Defer
        </TextAction>
        <TextAction onClick={onDecline} size="quiet">
          Decline
        </TextAction>
      </div>
      <div className={approveStyles}>
        <Pressable kind="pink" label="Approve" onClick={onApprove} size="notch" />
      </div>
    </article>
  );
}
