/** Shared Host-side credential read for the panel routes and the agent tool. */
import type { Context } from '@deepseek-ai/cordis';
import { type WmsGrant } from './store.ts';
/** Read the stored WMS grant, if any and well-formed. */
export declare function readGrant(ctx: Context): Promise<WmsGrant | undefined>;
//# sourceMappingURL=grant.d.ts.map