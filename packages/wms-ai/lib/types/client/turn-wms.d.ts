/**
 * Turn-scoped record of the latest `wms_ai_chat` relay call. The turn-tail
 * slot (`conversation.chat.turnTail`) renders outside the foldable process
 * disclosure, so the WMS card actions (table, confirm/cancel buttons) stay
 * visible after the turn closes. Only calls issued by the relay skill are
 * recorded; the card payload itself is fetched from the Host state route.
 */
import type { ConversationNodeDefinition } from '@deepseek-ai/dsh-client-ui-conversation/client';
/** One captured relay call: its tool-call id and the forwarded message. */
export interface WmsChatTurnData {
    readonly callId: string;
    readonly message: string;
}
/** Definition kind and its owned turn-data key must match (assembler invariant). */
export declare const WMS_CHAT_TURN_DATA_KEY = "wms-chat";
declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
    interface ConversationTurnDataMap {
        /** The relay call this Turn made to the WMS PC assistant. */
        'wms-chat': WmsChatTurnData;
    }
}
interface WmsChatState {
    readonly turn: number;
    readonly calls: Readonly<Record<string, string>>;
}
/**
 * Accumulate relay calls for one Turn. The last call wins; a Turn without a
 * relay call publishes no turn data, so the tail renders nothing for it.
 */
export declare const wmsChatTurnDefinition: ConversationNodeDefinition<WmsChatState>;
export {};
//# sourceMappingURL=turn-wms.d.ts.map