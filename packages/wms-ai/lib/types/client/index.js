import { WmsChatTail } from "./WmsChatTail.js";
import { bindTailContext } from "./WmsChatTail.js";
import { wmsChatTurnDefinition } from "./turn-wms.js";
/** Required browser services: slots, the turn-data registry, and session sends. */
export const inject = ['slots', 'uiConversation', 'sessions'];
/**
 * Client plugin body.
 * @param ctx - client root context carrying the slot and tab registries.
 */
export function apply(ctx) {
    bindTailContext(ctx);
    // Relay mode: the main chat itself is the WMS conversation (skill
    // `/yuliao-wms` + `wms_ai_chat` tool, host half). The turn tail renders
    // the latest WMS card as a table with clickable actions that send their
    // message into the conversation as the user; when the tool reports
    // AUTH_NEEDED it renders the inline WMS sign-in card instead.
    ctx.effect(() => ctx.uiConversation.events.register(wmsChatTurnDefinition), 'wms-ai: relay turn definition');
    ctx.effect(() => ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({ name: 'conversation.chat.turnTail', id: '@deepseek-ai/dsh-wms-ai' }, WmsChatTail)), 'wms-ai: relay turn-tail card');
}
//# sourceMappingURL=index.js.map