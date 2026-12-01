/** WMS credential record shape and safe read helpers (Host side only). */
import { type CredentialKey } from '@deepseek-ai/dsh-credentials';
/** The stored grant payload. The JWT never leaves the Host process. */
export interface WmsGrant {
    readonly version: 1;
    readonly baseUrl: string;
    readonly token: string;
    /** RuoYi resolves tenant from the token; kept here for display only. */
    readonly loginUser: string;
    readonly connectedAt: number;
    readonly expiresAt: number | null;
}
/** Key this plugin's authorization flow writes. */
export declare const WMS_CREDENTIAL_KEY: CredentialKey;
/** Validate an unknown credential payload as a WMS grant. */
export declare function parseGrant(payload: unknown): WmsGrant | undefined;
//# sourceMappingURL=store.d.ts.map