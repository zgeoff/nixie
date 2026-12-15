import type { ScreenContent } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { ReplyLinksEnabled } from '../components/reply-text';
import { DevicePicture } from './device-picture';
import { LayoutGrid } from './layout-grid';
import { PageFrame } from './page-frame';
import { ScreenBlocks } from './screen-blocks';
import { TimeValue } from './time-value';
import type { Surface } from './types';

interface PreviewData {
  readonly surface: Surface;
  readonly nowMs: number;
  readonly timeZone: string;
  readonly images: Readonly<Record<string, string>>;
}

export function PreviewSurface(props: PreviewData): ReactNode {
  const surface = props.surface;

  const renderImage = (content: Extract<ScreenContent, { kind: 'image' }>) => {
    const source = props.images[content.image];

    return typeof source === 'string' ? <DevicePicture fit={content.fit} source={source} /> : null;
  };

  return (
    <ReplyLinksEnabled value={false}>
      {surface.kind === 'blocks' ? (
        <ScreenBlocks blocks={surface.blocks} renderImage={renderImage} />
      ) : (
        <LayoutGrid
          layout={surface.layout}
          renderRegion={(content, region) => {
            if (content.kind === 'image') {
              return renderImage(content);
            }

            if (content.kind === 'html') {
              const source =
                content.entry === undefined
                  ? content.frame
                  : `${content.frame}/${content.entry
                      .split('/')
                      .map((segment) => encodeURIComponent(segment))
                      .join('/')}`;

              return <PageFrame region={region.name} source={source} />;
            }

            if (content.kind === 'unsupported') {
              return null;
            }

            return <TimeValue content={content} nowMs={props.nowMs} timeZone={props.timeZone} />;
          }}
        />
      )}
    </ReplyLinksEnabled>
  );
}
