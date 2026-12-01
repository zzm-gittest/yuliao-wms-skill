import { WMS_CHAT_TOOL_NAME } from "../protocol.js";
/** Definition kind and its owned turn-data key must match (assembler invariant). */
export const WMS_CHAT_TURN_DATA_KEY = 'wms-chat';
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
/** Read the verbatim `message` argument from a tool call's raw JSON arguments. */
function relayMessage(argumentsRaw) {
    if (typeof argumentsRaw !== 'string' || argumentsRaw === '')
        return null;
    let parsed;
    try {
        parsed = JSON.parse(argumentsRaw);
    }
    catch {
        return null;
    }
    if (!isRecord(parsed))
        return null;
    const message = parsed['message'];
    return typeof message === 'string' && message.trim() !== '' ? message : null;
}
/**
 * Accumulate relay calls for one Turn. The last call wins; a Turn without a
 * relay call publishes no turn data, so the tail renders nothing for it.
 */
export const wmsChatTurnDefinition = {
    kind: WMS_CHAT_TURN_DATA_KEY,
    match: (event) => {
        if (event.type === 'turn/start')
            return { id: String(event.data.turn), role: 'start' };
        if (event.type === 'tool/call' && event.data.name === WMS_CHAT_TOOL_NAME) {
            return { id: String(event.data.turn), role: 'update' };
        }
        return null;
    },
    start: (_context, match) => {
        if (match.event.type !== 'turn/start')
            throw new Error('wms-chat start requires turn/start');
        return { turn: match.event.data.turn, calls: {} };
    },
    update: (context, match) => {
        if (match.event.type !== 'tool/call')
            return context.state;
        const callId = String(match.event.data.callId);
        const message = relayMessage(match.event.data.arguments);
        if (message === null)
            return context.state;
        return { ...context.state, calls: { ...context.state.calls, [callId]: message } };
    },
    buildLocationData: (context, scope, previous) => {
        if (scope !== 'turn' || context.state === undefined)
            return null;
        const callIds = Object.keys(context.state.calls);
        if (callIds.length === 0)
            return null;
        const callId = callIds[callIds.length - 1];
        if (callId === undefined)
            return null;
        const message = context.state.calls[callId];
        if (message === undefined)
            return null;
        const value = { callId, message };
        if (previous?.kind === 'turn'
            && previous.key === WMS_CHAT_TURN_DATA_KEY
            && isRecord(previous.value)
            && previous.value['callId'] === value.callId
            && previous.value['message'] === value.message)
            return previous;
        return { kind: 'turn', turn: context.state.turn, key: WMS_CHAT_TURN_DATA_KEY, value };
    },
};
//# sourceMappingURL=turn-wms.js.map