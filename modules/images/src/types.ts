import type { FileAskerTx, Files } from '@heynixie/files';
import type {
  Actor,
  Clock,
  FeatureNetwork,
  SubjectRef,
  WiredPort,
  WiredReadPort,
} from '@heynixie/kernel';
import type { SettingsTables } from '@heynixie/settings';
import type { IMAGE_SIZES } from './constants.ts';
import type { ImageID } from './state/to-image-id.ts';

export type ImageSize = (typeof IMAGE_SIZES)[number];

export interface PixelSize {
  readonly width: number;
  readonly height: number;
}

// ---------------------------------------------------------------------------------------------
// What a provider's adapter fills.

export interface DrawRequest {
  readonly format?:
    | {
        readonly aspectRatio: string;
        readonly resolution?: string | undefined;
        readonly canvas: boolean;
      }
    | undefined;
  readonly model: string;
  readonly prompt: string;
  readonly size: ImageSize;

  // The PNG of the picture to edit, or null for a new one.
  readonly source: Uint8Array<ArrayBuffer> | null;

  // Up to 4 PNGs that the provider sees beside the prompt.
  readonly references: readonly Uint8Array<ArrayBuffer>[];
}

interface DrawContext {
  readonly record: (note: WiredPort<[], void>) => Promise<void>;
  readonly network: FeatureNetwork;
  readonly signal: AbortSignal;
}

// message holds the provider's own words. isBilled says that the provider may charge for the call.
export type DrawReply =
  | { readonly kind: 'image'; readonly bytes: Uint8Array; readonly reportedDollars?: number }

  // retryAfterMs is null when the provider names no time
  | {
      readonly kind: 'rate-limited';
      readonly retryAfterMs: number | null;
      readonly message: string;
    }
  | {
      readonly kind: 'refused' | 'failed';
      readonly message: string;
      readonly isBilled: boolean;
      readonly reportedDollars?: number;
    };

interface ImageModel {
  readonly aspectRatios?: readonly string[] | undefined;
  readonly resolutions?: Readonly<Record<string, number | null>> | undefined;
  readonly canvas?: boolean | undefined;
  readonly model: string;
  readonly name: string;
  readonly description: string;
  readonly generate: boolean;
  readonly edit: boolean;
  readonly maxReferences: number;
  readonly dollars: NonNullable<ImageProfile['dollars']>;
  readonly extraReference?: number;
  readonly includedReferences?: number;
  readonly promptLimit?: number;
}

export interface ImageProvider {
  readonly models?: readonly ImageModel[];
  readonly id: string;
  readonly name: string;
  readonly host: string;
  readonly takes: { readonly source: boolean; readonly references: boolean };
}

export interface Drawing {
  readonly connectionID: string;
  readonly grantID: string;
  readonly revision: number;
  readonly provider: string;
  readonly label: string;
  readonly uses: readonly SubjectRef[];
  readonly draw: (request: DrawRequest, context: DrawContext) => Promise<DrawReply>;
}

interface DrawingAccount {
  readonly connectionID: string;
  readonly provider: string;
  readonly models: readonly unknown[];
  readonly isStale: boolean;
}

interface DrawingPrice {
  readonly dollars: number | null;
  readonly references: number;
  readonly included: number;
  readonly extra: number;
}

export interface DrawingService {
  readonly providers: readonly ImageProvider[];
  readonly describe: WiredReadPort<
    [connectionID: string],
    {
      readonly providerID: string | null;
      readonly label: string;
      readonly origin: string | null;
      readonly basis: string;
      readonly uses: readonly SubjectRef[];
    }
  >;
  readonly list: WiredReadPort<[], readonly DrawingAccount[]>;
  readonly resolve: WiredReadPort<
    [profile: ImageProfile],
    Drawing | { readonly kind: string; readonly message: string } | null
  >;
  readonly resolveQueued: WiredReadPort<
    [provider: string, grantID: string, model: string],
    Drawing | null
  >;
  readonly quote: (price: DrawingPrice) => number | null;
}

// ---------------------------------------------------------------------------------------------
// What the distribution passes in.

export interface ImageProfile {
  readonly connectionID?: string | undefined;
  readonly editReferences?: number | undefined;

  // a provider's ID
  readonly provider: string;
  readonly model: string;

  // what one picture of each size costs, or null for a price that nobody has set
  readonly dollars?: Readonly<Record<ImageSize, number | null>> | undefined;
}

export interface ImagesSettings {
  // the name of one of the profiles
  readonly defaultProfile: string;
  readonly profiles: Readonly<Record<string, ImageProfile>>;
}

interface Charge {
  readonly inference: {
    connectionID: string;
    provider: string;
    model: string;
    purpose: string;
    priceBasis: string;
  };
  readonly key: string;

  // null is an unknown price.
  readonly dollars: number | null;
}

// Whoever keeps the records of what drawing costs.
export interface PaidPort {
  // Records the cost once for each key, and refuses nothing.
  readonly charge: WiredPort<[charge: Charge], void>;

  // false takes the cost back.
  readonly settle: WiredPort<
    [key: string, mayBeBilled: boolean, reportedDollars?: number | undefined],
    void
  >;
}

export interface ImagesOptions {
  readonly drawing: DrawingService;

  // What holds until the user changes it.
  readonly defaults: ImagesSettings;

  // Whether the user acts, who may forget any picture.
  readonly isOwner: (actor: Actor) => boolean;

  // Whether a code run wrote the file, so it is no photo of the user's. Left out, every imported
  // picture counts as a photo.
  readonly isCodeFile?: WiredReadPort<[fileID: string], boolean>;
  readonly paid: PaidPort;

  // The ID that the assistant reads for a picture, also once the picture is forgotten.
  readonly readShortID: WiredReadPort<[subject: SubjectRef], string | null>;

  // What an ID that the assistant reads names, or null for nothing that is still there.
  readonly resolveShortID: WiredReadPort<[shortID: string], SubjectRef | null>;

  // Times the waits between the tries of one draw.
  readonly clock: Clock;
}

// ---------------------------------------------------------------------------------------------
// The library, for another feature that keeps a picture in it.

export type StagedPicture =
  | { readonly kind: 'staged'; readonly staged: string; readonly size: PixelSize }

  // no picture that decodes, or one that stays too large at any size
  | { readonly kind: 'unreadable'; readonly reason: string };

export interface KeepOptions {
  // Whether the picture shows a photo of the user's, so a draw from it asks first.
  readonly hasPhoto: boolean;
}

export interface KeptPicture {
  readonly imageID: ImageID;
  readonly fileID: string;
}

// Whether the file must be treated as a photo of the user's, for whoever asks in the transaction.
export type IsPhoto = (tx: FileAskerTx, fileID: string) => Promise<boolean>;

// ---------------------------------------------------------------------------------------------
// State. The tables hold no words: a prompt and a name stay in sealed events.

export interface ImageRow {
  image_id: string;

  // the picture's place in the log, which orders the list
  seq: number;
  origin: 'drawn' | 'imported';
  file_id: string;

  // the picture that an edit started from
  from_image_id: string | null;
  size: string;
  has_photo: number;
  is_pinned: number;
  is_forgotten: number;
  made_at_ms: number;

  // the event that made it, which holds the prompt of a drawing
  event_id: string;
  name_event_id: string | null;
}

export type ImagesTables = SettingsTables<'images', 'settings'> & {
  readonly images_catalogues: {
    provider: string;
    models: string | null;
    connected_event: string | null;
  };
  readonly images_images: ImageRow;

  // each file that a kept picture came from
  readonly images_keys: { provider: string; subject_id: string; ref: string };
};

export interface ImagesScope {
  readonly name: 'images';
  readonly tables: ImagesTables;
  readonly subjects: 'images.image' | 'images.settings' | 'images.connection';
}

// What the operations share.
export interface ImagesParts {
  readonly options: ImagesOptions;
  readonly files: Files;
  readonly isPhoto: IsPhoto;
}
