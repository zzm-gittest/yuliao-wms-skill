import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { WmsPanel } from "./WmsPanel.js";
import css from './WmsToolCard.module.css';
/** Render the WMS assistant card for a settled `wms_open_wms` call. */
export function WmsToolCard(props) {
    // The first user request lives in the tool call arguments. Preparing calls
    // may only have streamed args; still render the shell so it settles in place.
    const message = props.block.args.text('message') ?? '';
    return (_jsxs("div", { className: css.card, "data-wms-card": "open", children: [_jsxs("div", { className: css.head, children: [_jsx("span", { className: css.title, children: "WMS \u667A\u80FD\u52A9\u624B" }), _jsx("span", { className: css.subtitle, children: "\u8FDB\u9500\u5B58\u5355\u636E \u00B7 \u4E0E PC \u7AEF\u4E00\u81F4" })] }), _jsx("div", { className: css.body, children: _jsx(WmsPanel, { initialMessage: message, bootstrapKey: props.callId }) })] }));
}
//# sourceMappingURL=WmsToolCard.js.map