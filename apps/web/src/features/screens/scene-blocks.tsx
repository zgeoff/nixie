import { css } from '@heynixie/design-system/css';
import { SCREEN_FILES_PATH } from '@heynixie/screen-page';
import type { SceneBlock } from '@heynixie/screen-page';
import type { ReactNode } from 'react';
import { ReplyText } from '../../system/text/reply-text.tsx';

export interface SceneBlocksProps {
  readonly blocks: readonly SceneBlock[];
}

const screen = css({
  backgroundColor: 'black',
  color: 'white',
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  overflowY: 'auto',
  width: '100%',
});

const text = css({ fontSize: '2xl', padding: '6' });
const picture = css({ flex: '1', minHeight: '0' });
const whole = css({ height: '100%', objectFit: 'contain', width: '100%' });

// covers the screen, and cuts what is over evenly
const fill = css({
  height: '100%',
  objectFit: 'cover',
  objectPosition: 'center',
  width: '100%',
});

// The blocks of a show or of the idle scene from top to bottom, on black. No block is a black screen.
export function SceneBlocks(props: SceneBlocksProps): ReactNode {
  return (
    <div className={screen} data-screen="blocks">
      {props.blocks.map((block, index) =>
        block.kind === 'markdown' ? (
          <div className={text} key={index}>
            <ReplyText text={block.text} />
          </div>
        ) : (
          <div className={picture} key={index}>
            <img
              alt="Picture"
              className={block.fit === 'fill' ? fill : whole}
              src={`${SCREEN_FILES_PATH}${block.path}`}
            />
          </div>
        ),
      )}
    </div>
  );
}
