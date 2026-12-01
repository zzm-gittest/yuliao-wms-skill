import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { WmsPanel } from "./WmsPanel.js";
import { WMS_TURN_DATA_KEY } from "./turn-wms.js";
import css from './WmsToolCard.module.css';
/** Read the captured WMS-open call from a turn-tail owner. */
function wmsData(props) {
    const value = props.turn.data.get(WMS_TURN_DATA_KEY);
    if (value === undefined || value === null || typeof value !== 'object')
        return undefined;
    const callId = value['callId'];
    const message = value['message'];
    if (typeof callId !== 'string' || typeof message !== 'string')
        return undefined;
    return { callId, message };
}
/** Render the persistent in-chat WMS assistant card for a turn. */
export function WmsTail(props) {
    const data = wmsData(props);
    if (data === undefined)
        return null;
    return (_jsxs("div", { className: css.card, "data-wms-card": "tail", children: [_jsxs("div", { className: css.head, children: [_jsx("span", { className: css.title, children: "WMS \u667A\u80FD\u52A9\u624B" }), _jsx("span", { className: css.subtitle, children: "\u8FDB\u9500\u5B58\u5355\u636E \u00B7 \u4E0E PC \u7AEF\u4E00\u81F4" })] }), _jsx("div", { className: css.body, children: _jsx(WmsPanel, { initialMessage: data.message, bootstrapKey: data.callId }) })] }));
}
//# sourceMappingURL=WmsTail.js.map