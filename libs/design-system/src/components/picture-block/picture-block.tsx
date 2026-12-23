import { cva } from '@heynixie/styled-system';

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

export type PictureTone = 'bare' | 'blank' | 'ground' | 'pink' | 'raised' | 'sky' | 'yellow';

export interface PictureBlockProps {
  readonly border?: number;
  readonly height: number;
  readonly radius: number;
  readonly tone: PictureTone;
  readonly transform?: string;
  readonly width: number;
  readonly x: number;
  readonly y: number;
}

// One rounded shape of a small picture. The border sits inside the box, as a CSS border does.
export function PictureBlock(props: PictureBlockProps) {
  const border = props.border ?? 0;

  return (
    <rect
      className={blockStyles({ tone: props.tone })}
      height={props.height - border}
      rx={Math.max(props.radius - border / 2, 0)}
      strokeWidth={border}
      transform={props.transform}
      width={props.width - border}
      x={props.x + border / 2}
      y={props.y + border / 2}
    />
  );
}
