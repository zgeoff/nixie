import type { ScreenContent } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { DeviceImage } from './device-image';
import { ScreenBlocks } from './screen-blocks';

export interface ScreenViewProps {
  readonly blocks: readonly ScreenContent[];
}

export function ScreenView(props: ScreenViewProps): ReactNode {
  return (
    <ScreenBlocks
      blocks={props.blocks}
      renderImage={(image) => <DeviceImage fit={image.fit} image={image.image} />}
    />
  );
}
