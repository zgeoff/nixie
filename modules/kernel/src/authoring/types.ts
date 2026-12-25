import type { SubjectRef } from '../core-tier/types.ts';
import type { FileFacts } from '../host/types.ts';
import type { Contact, Destination } from '../places/types.ts';
import type { Issue } from '../types.ts';

// What an operation says about one action before it runs: its impact and its description.

export interface Impact {
  readonly changesData: boolean;
  readonly undoable: boolean;
  readonly destinations: readonly Destination[];
  readonly widensAccess: boolean;

  // The places its requests go to. Left out, https at each destination of kind 'host'. 'any' is a
  // sandbox that may contact any site, and gives the action no request of its own.
  readonly contacts?: readonly Contact[] | 'any';

  // What this one call does, out of the operation's declared effects and those another feature
  // declares on an operation of its own. Left out or empty, the call does everything the operation
  // declares.
  readonly effects?: readonly Effect[];

  // The things this one call uses, such as one connected account, which a rule can name. An operation
  // that sends always says, and [] is none.
  readonly uses?: readonly SubjectRef[];

  // What it costs, in the distribution's one currency, or null when no rate is known, so the rules
  // ask. Left out, it costs nothing, and an operation that sends says 0 instead.
  readonly price?: number | null;

  // A newer proposal about the same thing: when this action raises a question, the open question of
  // the same actor, in work of the same cause, about any of uses closes.
  readonly replacesOlder?: true;
}

export type Effect = `${string}.${string}`;

interface FieldEditFacts {
  readonly path: readonly (string | number)[];

  // Inputs that an edit of this field makes wrong, such as the HTML of a letter whose text changed.
  // The kernel takes them out of the edited input before the schema, the check and the rules see it.
  readonly clears?: readonly (readonly (string | number)[])[];
}

type FieldEdit =
  | (FieldEditFacts & { readonly kind: 'text' | 'time' | 'list' })
  | (FieldEditFacts & { readonly kind: 'schema'; readonly schema: Record<string, unknown> });

// A point on a picture, from 0 to 1 across and down, so it holds at any size.
interface PicturePoint {
  readonly x: number;
  readonly y: number;
}

// One line of a card: words, a form with no words yet, HTML as it will look, or a stored file, whose
// forget withdraws the question. A private line shows its words only once the user opens them, so
// each copy of a card gives its label alone. Its edit starts at an input that content lists.
export type DescriptionField =
  | {
      readonly label: string;
      readonly value: string;
      readonly edit?: FieldEdit;
      readonly isPrivate?: true;
    }
  | { readonly label: string; readonly edit: FieldEdit; readonly isPrivate?: true }
  | { readonly label: string; readonly html: string; readonly isPrivate?: true }
  | {
      readonly label: string;
      readonly file: SubjectRef;
      readonly point?: PicturePoint;

      // The file's name and type, which the kernel reads in when it lists the question; an
      // operation's own value is never kept.
      readonly facts?: FileFacts;
      readonly isPrivate?: true;
    }
  | { readonly label: string; readonly isPrivate: true };

export interface Description {
  readonly sentence: string;
  readonly fields: readonly DescriptionField[];

  // The words on the approve choice, such as 'Post'; 'Approve' when left out.
  readonly approveLabel?: string;

  // A value that changes when what the description was drawn from changes, such as a note's
  // version. It goes into the description's version, so an answer to an older drawing is stale,
  // and nobody is shown it.
  readonly basis?: string;
}

export type SchemaNode = Readonly<Record<string, unknown>>;

// One thing wrong with a call's input, as a check returns it.
export interface InvalidInput {
  readonly kind: 'invalid';
  readonly path: Issue['path'];
  readonly message: string;
}
