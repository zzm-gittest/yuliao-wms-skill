/**
 * Main-chat integration: a user-invocable skill (`/yuliao-wms`) plus a
 * model-facing tool (`wms_ai_chat`).
 *
 * Relay mode: the main dsh chat IS the WMS assistant conversation. Each user
 * message is forwarded verbatim to the WMS PC AI state machine through the
 * tool, and the model echoes WMS's reply back into the chat stream without
 * adding anything. dsh-session -> WMS conversationId mapping lives here so
 * the model never handles ids or tokens.
 */
import type { Context } from '@deepseek-ai/cordis';
/** Skill name invoked as `/yuliao-wms` in the composer. */
export declare const WMS_SKILL_NAME = "yuliao-wms";
/** Tool name exposed to the model once the skill is loaded. */
export declare const WMS_TOOL_NAME = "wms_ai_chat";
/** One cached WMS response for the turn-tail card view (raw card JSON included). */
export interface WmsLastState {
    /** Raw WMS card JSON from the latest `wms_ai_chat` reply, null when the reply had no card. */
    readonly card: unknown;
    /** WMS reply text. */
    readonly reply: string;
    /** State-machine step, e.g. WAIT_CONFIRM_EXEC. */
    readonly step: string;
    /** Card type, e.g. CANDIDATE / DIFF_PREVIEW / EXEC_RESULT. */
    readonly cardType: string;
}
/** Read the cached latest WMS response for a dsh session (tail card view). */
export declare function readWmsState(sessionId: string): WmsLastState | undefined;
/** Register the skill contribution and the model-facing WMS tool. */
export declare function registerAgentIntegration(ctx: Context, timeoutMs: number): void;
//# sourceMappingURL=agent.d.ts.map