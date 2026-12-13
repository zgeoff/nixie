import type { PageData, ScreenContent } from '@heynixie/contract';
import type { PageFetchReply } from '@heynixie/wire/fetch';
import type { DeviceSurface, RenderFile } from '@heynixie/wire/render';
import type { LayoutView } from '../types';

export type PreviewSurface = DeviceSurface<ScreenContent, LayoutView>;

export interface PreviewPageInput {
  readonly assets: readonly RenderFile[];
  readonly surface: PreviewSurface;

  // the file of each image the surface shows, by the image's short ID; an image with no file draws
  // nothing
  readonly images: ReadonlyMap<string, RenderFile>;

  // the retained message of each page region, by the region's name, which its page takes as its
  // first message
  readonly retained?: ReadonlyMap<string, PageData>;

  // The files of each approved package that the pages name, by the spec, which a page's policy
  // opens to and the render serves under packages/. A package with no entry opens nothing.
  readonly packages?: ReadonlyMap<string, readonly RenderFile[]>;

  // What each page region's declared fetches last returned, by region and URL
  readonly fetchReplies?: ReadonlyMap<string, Readonly<Record<string, PageFetchReply>>>;

  readonly nowMs: number;
  readonly timeZone: string;
  readonly theme: 'light' | 'dark';
}
