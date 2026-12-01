/** Shared Host-side credential read for the panel routes and the agent tool. */
import { parseGrant, WMS_CREDENTIAL_KEY } from "./store.js";
/** Read the stored WMS grant, if any and well-formed. */
export async function readGrant(ctx) {
    const record = await ctx.credentials.readRecord(WMS_CREDENTIAL_KEY);
    if (record === undefined || record.kind !== 'grant')
        return undefined;
    return parseGrant(record.payload);
}
//# sourceMappingURL=grant.js.map