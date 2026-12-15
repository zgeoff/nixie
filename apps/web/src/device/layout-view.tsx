import type { RegionEventContent } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { DeviceImage } from './device-image';
import { LayoutGrid } from './layout-grid';
import { LiveValue } from './live-value';
import { PageRegion } from './page-region';
import type { DeviceLayout, PageDataNotice, PageDelivery } from './types';
import { useDeviceFeed } from './use-device-feed';
import { useReportRegionError } from './use-report-region-error';

export interface LayoutViewProps {
  readonly layout: NonNullable<DeviceLayout>;

  // each message that the assistant sent into a page since the stream opened
  readonly messages?: readonly PageDelivery[];
  readonly notices?: readonly PageDataNotice[];

  // called when a page's frame sees a touch, which its own window keeps from the device page
  readonly onTouch?: () => void;
}

export function LayoutView(props: LayoutViewProps): ReactNode {
  const report = useReportRegionError();

  return (
    <LayoutGrid
      layout={props.layout}
      renderRegion={(content, region) => (
        <RegionBody
          content={content}
          messages={props.messages ?? []}
          notices={props.notices ?? []}
          onTouch={props.onTouch}
          onFail={(message) => {
            if (region.shown !== null) {
              report({ region: region.name, shown: region.shown, message });
            }
          }}
          region={region.name}
          shown={region.shown}
        />
      )}
    />
  );
}

interface RegionBodyProps {
  readonly content:
    | Exclude<RegionEventContent, { kind: 'markdown' }>
    | { readonly kind: 'unsupported' };
  readonly region: string;
  readonly shown: string | null;
  readonly messages: readonly PageDelivery[];
  readonly notices: readonly PageDataNotice[];
  readonly onFail: (message: string) => void;
  readonly onTouch: (() => void) | undefined;
}

function RegionBody(props: RegionBodyProps): ReactNode {
  const content = props.content;

  if (content.kind === 'image') {
    return <DeviceImage fit={content.fit} image={content.image} onFail={props.onFail} />;
  }

  if (content.kind === 'html') {
    return props.shown === null ? null : (
      <PageRegion
        frame={content.frame}
        page={content.page}
        entry={content.entry}
        inputs={content.inputs}
        key={`${props.shown}/${content.frame}`}
        messages={props.messages}
        notices={props.notices}
        onFail={props.onFail}
        onTouch={props.onTouch}
        region={props.region}
        shown={props.shown}
      />
    );
  }

  if (content.kind === 'live' && (content.live === 'clock' || content.live === 'countdown')) {
    return <LiveValue content={content} />;
  }

  return <UnsupportedRegion shown={props.shown} onFail={props.onFail} />;
}

function UnsupportedRegion(props: Pick<RegionBodyProps, 'shown' | 'onFail'>): ReactNode {
  const feed = useDeviceFeed();
  const shown = props.shown;
  const onFail = props.onFail;

  useEffect(() => {
    if (
      typeof shown === 'string' &&
      shown.trim().length > 0 &&
      shown.length <= 100 &&
      feed.markUnsupported(shown)
    ) {
      onFail('This screen can’t display this content. Refresh the screen.');
    }
  }, [feed, shown, onFail]);

  return null;
}
