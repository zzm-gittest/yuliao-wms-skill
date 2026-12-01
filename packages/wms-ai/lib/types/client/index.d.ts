/**
 * WMS AI assistant plugin, browser half: register the relay turn-tail card
 * (table + action buttons, and the inline WMS sign-in card when not
 * authenticated) shown under the assistant's reply for turns that called the
 * `wms_ai_chat` tool. All WMS calls go through the Host's authenticated /api
 * routes; the JWT never reaches the browser.
 *
 * The old right-sidebar panel is gone: the main chat itself is the WMS
 * conversation, and sign-in happens inline in the chat tail when the relay
 * tool reports AUTH_NEEDED.
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis';
/** Required browser services: slots, the turn-data registry, and session sends. */
export declare const inject: string[];
/**
 * Client plugin body.
 * @param ctx - client root context carrying the slot and tab registries.
 */
export declare function apply(ctx: ClientContext): void;
//# sourceMappingURL=index.d.ts.map