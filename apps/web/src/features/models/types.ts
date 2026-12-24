import type { OutputOf } from '@heynixie/contract';

export type ModelsRead = OutputOf<'models.read'>;

export type ShownProvider = ModelsRead['providers'][number];

export type ShownModel = ShownProvider['models'][number];

export type ShownChoice = NonNullable<ModelsRead['conversation']['choice']>;
