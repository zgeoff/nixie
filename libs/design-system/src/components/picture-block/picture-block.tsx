import { css, cva, cx } from '@heynixie/styled-system';

const blockStyles = cva({
  variants: {
    tone: {
      bare: { fill: 'bright.bare' },
      blank: { fill: 'bright.blank', stroke: 'border.block' },
      ground: { fill: 'border.ground' },
      pink: { fill: 'bright.pink', stroke: 'border.block' },
      raised: { fill: 'bg.raised', stroke: 'border.press' },
      sky: { fill: 'bright.sky', stroke: 'border.block' },
      yellow: { fill: 'bright.yellow', stroke: 'border.block' },
    },
  },
});

const inLightStyles = css({ opacity: 'inLight' });
const inDarkStyles = css({ opacity: 'inDark' });

interface PictureShape {
  readonly height: number;
  readonly radius: number;
  readonly transform?: string;
  readonly width: number;
  readonly x: number;
  readonly y: number;
}

export type PictureTone = 'bare' | 'blank' | 'ground' | 'pink' | 'raised' | 'sky' | 'yellow';

export interface PictureBlockProps extends PictureShape {
  readonly border?: number;

  // what differs in dark, where the shape has no border and needs a gap from the ones it touches
  readonly dark?: Partial<PictureShape>;
  readonly tone: PictureTone;
}

// One rounded shape of a small picture. The border sits inside the box, as a CSS border does.
export function PictureBlock(props: PictureBlockProps) {
  const { border = 0, dark, tone, ...shape } = props;

  if (border === 0 && dark === undefined) {
    return <PictureRect border={0} className={blockStyles({ tone })} shape={shape} />;
  }

  return (
    <>
      <PictureRect
        border={border}
        className={cx(blockStyles({ tone }), inLightStyles)}
        shape={shape}
      />
      <PictureRect
        border={0}
        className={cx(blockStyles({ tone }), inDarkStyles)}
        shape={{ ...shape, ...dark }}
      />
    </>
  );
}

interface PictureRectProps {
  readonly border: number;
  readonly className: string;
  readonly shape: PictureShape;
}

function PictureRect(props: PictureRectProps) {
  return (
    <rect
      className={props.className}
      height={props.shape.height - props.border}
      rx={Math.max(props.shape.radius - props.border / 2, 0)}
      strokeWidth={props.border}
      transform={props.shape.transform}
      width={props.shape.width - props.border}
      x={props.shape.x + props.border / 2}
      y={props.shape.y + props.border / 2}
    />
  );
}
