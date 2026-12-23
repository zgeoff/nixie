import { css } from '@heynixie/styled-system';
import type { ComponentProps, KeyboardEvent } from 'react';
import { useId, useState } from 'react';
import { match } from 'ts-pattern';
import { Message } from '../message/message.tsx';
import type { PictureTone } from '../picture-block/picture-block.tsx';
import { PictureBlock } from '../picture-block/picture-block.tsx';
import { Pressable } from '../pressable/pressable.tsx';
import { SlippedCard } from '../slipped-card/slipped-card.tsx';
import { TextAction } from '../text-action/text-action.tsx';
import type { Memory } from '../types.ts';

// inside the card's border, which the browser draws 2 wide
const insideStyles = css({
  _phone: { width: '[345px]' },
  paddingBottom: '18',
  paddingInline: '18',
  paddingTop: '20',
  position: 'relative',
  width: '[387px]',
});

const blockStyles = css({
  height: '14',
  position: 'absolute',
  right: '[42px]',
  top: '[-16px]',
  width: '[62px]',
});

const titleStyles = css({ textStyle: 'openedTitle' });
const textStyles = css({ marginTop: '8', textStyle: 'memoryWords' });
const sourceStyles = css({ color: 'text.muted', marginTop: '18', textStyle: 'trace' });
const quoteStyles = css({ marginTop: '10' });
const untilStyles = css({ color: 'text.muted', marginTop: '24', textStyle: 'trace' });

const actionsStyles = css({
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '12',
  marginTop: '18',
});

const forgetStyles = css({ marginLeft: '10' });
const askStyles = css({ textStyle: 'reason', width: 'full' });

export interface OpenMemoryProps extends Omit<
  ComponentProps<'article'>,
  'children' | 'className' | 'style'
> {
  readonly memory: Memory;
  readonly onForget: () => void;
  readonly onPin: () => void;
  readonly onPutAway: () => void;
}

// The whole of one memory, where it came from and what the user can do with it. Forget can't be
// undone, so it asks first, in the same place.
export function OpenMemory(props: OpenMemoryProps) {
  const { memory, onForget, onPin, onPutAway, ...articleProps } = props;
  const [step, setStep] = useState<'asking' | 'kept' | 'resting'>('resting');
  const titleID = useId();

  const ownerTone: PictureTone = match(memory.owner)
    .with('nixie', () => 'sky' as const)
    .with('user', () => 'raised' as const)
    .exhaustive();

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      setStep('kept');
    }
  };

  return (
    <article aria-labelledby={titleID} {...articleProps}>
      <SlippedCard variant="card">
        <div className={insideStyles}>
          <svg aria-hidden="true" className={blockStyles} viewBox="0 0 62 14">
            <PictureBlock
              border={2}
              height={14}
              radius={5}
              tone={memory.isPinned ? 'yellow' : ownerTone}
              width={62}
              x={0}
              y={0}
            />
          </svg>
          <h2 className={titleStyles} id={titleID}>
            {memory.title}
          </h2>
          <p className={textStyles}>{memory.text}</p>
          <p className={sourceStyles}>{memory.source}</p>
          <div className={quoteStyles}>
            <Message variant="quote">{memory.words}</Message>
          </div>
          {memory.until !== undefined && <p className={untilStyles}>{memory.until}</p>}
          {step === 'asking' ? (
            <div
              aria-label="Forget this for good?"
              className={actionsStyles}
              onKeyDown={handleKeyDown}
              role="group"
            >
              <p className={askStyles}>Forget this for good?</p>
              <Pressable kind="pink" label="Forget it" onClick={onForget} size="small" />
              <Pressable
                autoFocus
                kind="plain"
                label="Keep it"
                onClick={() => {
                  setStep('kept');
                }}
                size="small"
              />
            </div>
          ) : (
            <div className={actionsStyles}>
              <Pressable
                kind="plain"
                label={memory.isPinned ? 'Unpin' : 'Pin'}
                onClick={onPin}
                size="small"
              />
              <Pressable kind="plain" label="Put away" onClick={onPutAway} size="small" />
              <span className={forgetStyles}>
                <TextAction
                  autoFocus={step === 'kept'}
                  onClick={() => {
                    setStep('asking');
                  }}
                  size="quiet"
                >
                  Forget
                </TextAction>
              </span>
            </div>
          )}
        </div>
      </SlippedCard>
    </article>
  );
}
