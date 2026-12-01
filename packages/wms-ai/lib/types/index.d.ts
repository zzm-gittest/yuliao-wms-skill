/**
 * WMS AI assistant plugin, Host half.
 *
 * Two responsibilities, both keeping the WMS JWT inside the Host process:
 *  1. A sign-in route that logs into WMS (/systemLogin, no captcha) and stores
 *     the JWT as a credential record (never returned to the browser).
 *  2. An owner-only connection.fetch route that proxies WMS API calls on behalf
 *     of the browser panel, injecting Authorization header from the stored JWT.
 *
 * The browser half (exports["./client"]) renders the panel, collects the WMS
 * address/credentials through its own form, and calls these routes over the
 * authenticated /api channel. It never receives the JWT.
 */
import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
/** Cordis plugin name. */
export declare const name = "wms-ai";
/** Host services required. */
export declare const inject: string[];
/** Plugin configuration. The WMS default URL is a convenience, not a secret. */
export interface Config {
    /** Default WMS base URL pre-filled in the sign-in form. */
    readonly defaultBaseUrl: string;
    /** Login endpoint path. /systemLogin skips captcha and is intended for system callers. */
    readonly loginPath: string;
    /** Request timeout in milliseconds. */
    readonly timeoutMs: number;
}
export declare const Config: z<Config>;
/** Plugin body. */
export declare function apply(ctx: Context, config: Config): void;
//# sourceMappingURL=index.d.ts.map