/** WMS credential record shape and safe read helpers (Host side only). */
import { credentialKey } from '@deepseek-ai/dsh-credentials';
import { CREDENTIAL_ID, CREDENTIAL_SCOPE } from "./protocol.js";
/** Key this plugin's authorization flow writes. */
export const WMS_CREDENTIAL_KEY = credentialKey(CREDENTIAL_SCOPE, CREDENTIAL_ID);
/** Validate an unknown credential payload as a WMS grant. */
export function parseGrant(payload) {
    if (payload === null || typeof payload !== 'object')
        return undefined;
    const record = payload;
    if (record.version !== 1)
        return undefined;
    if (typeof record.baseUrl !== 'string' || typeof record.token !== 'string')
        return undefined;
    if (typeof record.loginUser !== 'string' || typeof record.connectedAt !== 'number')
        return undefined;
    return {
        version: 1,
        baseUrl: record.baseUrl,
        token: record.token,
        loginUser: record.loginUser,
        connectedAt: record.connectedAt,
        expiresAt: typeof record.expiresAt === 'number' ? record.expiresAt : null,
    };
}
//# sourceMappingURL=store.js.map