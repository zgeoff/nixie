import type { FileAsker, FileAskerTx, Files } from '@heynixie/files';
import type {
  ApplyTx,
  ReadTx,
  SubjectID,
  SubjectRef,
  WiredPort,
  WiredRead,
  WiredReadPort,
  WriteTx,
} from '@heynixie/kernel';
import type { VersionsTables } from '@heynixie/versions';
import type { PageData } from './data/create-page-data.ts';
import type { ScreensKit } from './define-screens-kit.ts';
import type { DrawingOptions, DrawingParts } from './draw/types.ts';
import type { LiveScreens } from './live/types.ts';
import type { TapLimits } from './taps/create-tap-limits.ts';
import type { WidgetVersions } from './widgets/create-widget-versions.ts';

interface ScreensOwnTables {
  // One row for each session that ever opened a connection, until its screen is removed.
  screens_screens: {
    screen_id: string;
    session_id: string;

    // 1 for a wall screen, and 0 for a browser of yours
    is_wall: number;
    is_on: number;

    // whether it was connected when nixie last wrote so, and since when
    is_online: number;
    online_changed_at_ms: number;
    show_event_id: string | null;

    // null for a show with no end, or for one that waits for the screen
    show_ends_at_ms: number | null;

    // how long a show lasts that waits for the screen, or null
    show_waits_ms: number | null;
    idle_event_id: string | null;

    // holds the grid, and the names of its regions
    layout_event_id: string | null;

    // when its newest taps woke the assistant, as a JSON list
    woke_at_ms: string;

    // the log's place of the last event that the row holds
    last_seq: number;
  };

  // What each region of a layout shows. The region's name is in the layout's event.
  screens_regions: {
    screen_id: string;
    region_id: string;

    // What was placed there, newest first, as a JSON list. Each one below shows once those above it
    // have ended.
    contents: string;
  };
  screens_layouts: {
    layout_id: string;
    screen_id: string;
    event_id: string;
    saved_at_ms: number;

    // the instance in each region, by the region's ID
    instances: string;
  };
  screens_widgets: {
    widget_id: string;
    revision: number;
    action_id: string;

    // the log's place of its newest publish
    seq: number;
  };
  screens_widget_files: {
    widget_id: string;
    file_id: string;
    digest: string;
    bytes: number;
    is_photo: number;
  };
  screens_instances: {
    instance_id: string;
    widget_id: string;

    // holds the name and the inputs
    event_id: string;
    is_retired: number;
  };
  screens_packages: {
    package_id: string;

    // finds one by its name and version, which its event holds sealed
    digest: string;
    file_id: string;

    // the paths of its files, as a JSON list
    paths: string;
  };
}

export type ScreensTables = ScreensOwnTables & VersionsTables<'screens', 'widget'>;

export interface ScreensScope {
  readonly name: 'screens';
  readonly tables: ScreensTables;
  readonly subjects:
    | 'screens.screen'
    | 'screens.layout'
    | 'screens.widget'
    | 'screens.instance'
    | 'screens.package';
}

export type ScreensRead = ReadTx<ScreensScope>;

export type ScreensWrite = WriteTx<ScreensScope>;

// The write of an action, which says who asked for it.
export type ScreensApply = ScreensWrite & Pick<ApplyTx<ScreensScope, never>, 'action'>;

// A picture that the library holds the bytes of, until a write keeps it.
export interface StagedLibraryPicture {
  readonly kind: 'staged';
  readonly staged: string;
  readonly size: { readonly width: number; readonly height: number };
}

interface KeepOptions {
  readonly hasPhoto: boolean;

  // what the picture shows, so forgetting one of them takes the picture too
  readonly copies: readonly SubjectRef[];
}

// The pictures of the images feature, as far as a screen copies them and a preview joins them.
export interface PictureLibrary {
  // what the ID of a saved picture names
  readonly subjectType: `${string}.${string}`;

  // Outside a transaction, as in a prepare.
  readonly stage: (
    bytes: Uint8Array,
    asker?: FileAsker,
  ) => Promise<StagedLibraryPicture | { readonly kind: 'unreadable'; readonly reason: string }>;
  readonly save: WiredPort<
    [staged: StagedLibraryPicture, options: KeepOptions],
    { readonly imageID: SubjectID<PictureLibrary['subjectType']>; readonly fileID: string }
  >;

  // Whether the file is a photo of yours, or a copy of one, for whoever asks in the transaction.
  readonly isPhoto: (tx: FileAskerTx, fileID: string) => Promise<boolean>;

  // The picture of the library that holds the file, and what that picture was imported from. Empty
  // when none holds it.
  readonly readLineage: WiredReadPort<[fileID: string], readonly SubjectRef[]>;
}

export interface ScreensLimits {
  // the bytes that every revision of one widget may take together
  readonly projectBytes: number;

  // the same of every widget
  readonly totalBytes: number;
}

// What the operations share, once per host.
export interface ScreensParts {
  readonly options: ScreensOptions;
  readonly versions: WidgetVersions;
  readonly live: LiveScreens;
  readonly files: Files;
  readonly taps: TapLimits;
  readonly data: PageData;
  readonly drawing: DrawingParts | null;
  readonly deliver: ScreensKit['uses']['messages']['deliver'];
  readonly fire: ScreensKit['uses']['triggers']['fire'];
}

// How a session ended, as devices tells it.
export type SessionEnd = 'signed-out' | 'lapsed' | 'restored';

interface SecretScan {
  readonly shapes: boolean;
  readonly isAddress?: boolean;
}

export interface ScreensOptions {
  // The thread that hears each tap.
  readonly threadID: string;

  // The session that an action came from, or null.
  readonly pickSessionID: (cause: readonly SubjectRef[]) => string | null;

  // Who acts on a wall screen, which tells one from a browser of yours.
  readonly screenActorID: string;
  readonly isSessionOpen: WiredReadPort<[sessionID: string], boolean>;
  readonly isSessionLive: WiredReadPort<[sessionID: string], boolean>;
  readonly readDeviceName: WiredReadPort<[sessionID: string], string | null>;

  // The session that sent your last message, or null.
  readonly readLastWriter: (wired: WiredRead) => Promise<string | null>;

  // The session whose browser carries your live call, or null.
  readonly readCallSession: (wired: WiredRead) => Promise<string | null>;

  // Null in a nixie without images, where no picture counts as a photo and no preview can be saved there.
  readonly library: PictureLibrary | null;

  // The ID that the assistant reads for a thing, or null. A page's script names a picture by it, and
  // nothing turns an ID inside a script into a full one.
  readonly readShortID: WiredReadPort<[subject: SubjectRef], string | null>;
  readonly limits: ScreensLimits;

  // Null in a nixie that draws no previews, which takes no packages either.
  readonly drawing: DrawingOptions | null;

  // the https address of the npm registry that packages come from
  readonly packageRegistry: string;

  // Finds a secret in an address, or null.
  readonly scanText: (text: string, scan: SecretScan) => unknown;

  // Whether an origin is a site on the internet, which a page may read, and not a machine at home or
  // this one.
  readonly isPublicSite: (origin: string) => boolean;
}
