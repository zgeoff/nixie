import { buildServerComposition } from '../feature/build-server-composition';
import { serverAssembly } from '../feature/server-assembly';

export const serverComposition = buildServerComposition(serverAssembly);
export const serverPartDeclarations = serverComposition.declarations;
