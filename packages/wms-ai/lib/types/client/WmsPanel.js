import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * WMS AI assistant panel. All WMS traffic goes through the Host's proxy route,
 * so the JWT stays in the Host process and this component only ever sees the
 * decoded payloads. Local view state (conversations, turns, draft) lives here;
 * the conversation list is persisted to localStorage like the WMS PC page.
 */
import { useEffect, useRef, useState } from 'react';
import { WMS_API_PATH, WMS_AUTH_PATH } from "../protocol.js";
import css from './WmsPanel.module.css';
const CONVERSATIONS_KEY = 'wms-ai.conversations';
const EMPTY_TURNS = [];
const EMPTY_CHIPS = [];
const ACTION_LABELS = {
    CREATE_PO: '创建采购订单',
    CREATE_PURCHASE_ORDER: '创建采购订单',
    CREATE_SO: '创建销售订单',
    CREATE_SALE_ORDER: '创建销售订单',
    CREATE_INBOUND: '创建入库单',
    CREATE_OUTBOUND: '创建出库单',
    QUERY_STOCK: '查询库存',
    QUERY_ORDER: '查询单据',
    CLEAR_CONTEXT: '清空上下文',
    CONFIRM: '确认开单',
    CANCEL: '取消',
};
let idCounter = 0;
function nextId() {
    idCounter += 1;
    return `wms-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}
function isObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function arrayOf(value) {
    return Array.isArray(value) ? value : [];
}
function firstString(...values) {
    for (const value of values) {
        if (typeof value === 'string' && value !== '')
            return value;
    }
    return '';
}
function cellText(value) {
    if (value === null || value === undefined)
        return '';
    if (typeof value === 'object') {
        try {
            return JSON.stringify(value);
        }
        catch {
            return String(value);
        }
    }
    return String(value);
}
function chipLabel(message) {
    if (message.startsWith('__ACTION__:')) {
        const code = message.slice('__ACTION__:'.length);
        return ACTION_LABELS[code] ?? code;
    }
    if (message.startsWith('__FORM__'))
        return '确认开单';
    return message;
}
function parseChips(value) {
    const chips = [];
    for (const entry of arrayOf(value)) {
        if (typeof entry === 'string') {
            chips.push({ label: chipLabel(entry), message: entry });
            continue;
        }
        if (!isObject(entry))
            continue;
        const message = firstString(entry['message'], entry['value'], entry['action'], entry['code'], entry['id']);
        if (message === '')
            continue;
        const label = firstString(entry['label'], entry['name'], entry['title'], entry['text']) || chipLabel(message);
        chips.push({ label, message });
    }
    return chips;
}
function parseRows(value) {
    const source = isObject(value['table']) ? value['table'] : value;
    for (const key of ['rows', 'details', 'items', 'list', 'records', 'data']) {
        const rows = arrayOf(source[key] ?? value[key]).filter(isObject);
        if (rows.length > 0)
            return rows;
    }
    return [];
}
function parseColumns(value, rows) {
    const source = isObject(value['table']) ? value['table'] : value;
    const explicit = source['columns'] ?? source['headers'];
    if (Array.isArray(explicit) && explicit.length > 0) {
        const columns = [];
        for (const column of explicit) {
            if (typeof column === 'string')
                columns.push({ key: column, label: column });
            else if (isObject(column)) {
                const key = firstString(column['key'], column['field'], column['name'], column['dataIndex'], column['title'], column['label']);
                if (key !== '') {
                    columns.push({ key, label: firstString(column['title'], column['label'], column['name']) || key });
                }
            }
        }
        if (columns.length > 0)
            return columns;
    }
    const first = rows[0];
    return first === undefined ? [] : Object.keys(first).map(key => ({ key, label: key }));
}
function parseConfirm(value) {
    // WMS 的 DIFF_PREVIEW 没有 confirmMessage；它的 formModel 用于预览/编辑，
    // 状态机在 WAIT_CONFIRM_EXEC 阶段只把“确认”当作执行指令（__FORM__ 仅更新预览）。
    if (firstString(value['type'], value['cardType']) === 'DIFF_PREVIEW')
        return '确认';
    for (const candidate of [value['confirmMessage'], value['confirm'], value['submitMessage'], value['form']]) {
        if (typeof candidate === 'string' && candidate !== '')
            return candidate;
        if (isObject(candidate))
            return `__FORM__${JSON.stringify(candidate)}`;
    }
    for (const action of arrayOf(value['actions'])) {
        if (!isObject(action))
            continue;
        const code = firstString(action['id'], action['code'], action['type'], action['key']);
        if (!/confirm|submit|create|ok|commit/i.test(code))
            continue;
        const candidate = action['message'] ?? action['value'] ?? action['form'];
        if (typeof candidate === 'string' && candidate !== '')
            return candidate;
        if (isObject(candidate))
            return `__FORM__${JSON.stringify(candidate)}`;
    }
    return null;
}
function parseCard(value) {
    if (!isObject(value))
        return null;
    const type = firstString(value['type'], value['cardType']);
    if (type === '')
        return null;
    const rows = parseRows(value);
    // CANDIDATE 的选项是 options[{label,value}]；DIFF_PREVIEW 的 items 是商品明细行，
    // 不能当 chip 渲染，否则用户会误以为点一下就是“确认开单”。
    const chips = type === 'CANDIDATE'
        ? (value['options'] ?? value['actions'] ?? value['quickActions'] ?? value['choices'])
        : (value['actions'] ?? value['quickActions'] ?? value['options'] ?? value['choices']);
    return {
        type,
        title: firstString(value['title'], value['name']),
        text: firstString(value['text'], value['message'], value['content'], value['description'], value['msg']),
        columns: parseColumns(value, rows),
        rows,
        chips: parseChips(chips),
        confirmMessage: parseConfirm(value),
        raw: value,
    };
}
/** Strip the RuoYi `{code, msg, data}` envelope while leaving bare objects intact. */
function interpret(payload) {
    if (!isObject(payload))
        return { data: payload, error: '' };
    const code = payload['code'];
    const msg = firstString(payload['msg'], payload['message']);
    if (typeof code === 'number' && code !== 200 && code !== 0) {
        return { data: undefined, error: msg || `WMS 返回错误码 ${code}` };
    }
    if ('data' in payload && (typeof code === 'number' || msg !== '')) {
        return { data: payload['data'], error: '' };
    }
    return { data: payload, error: '' };
}
function messageOf(result) {
    if (result.status === 401)
        return 'WMS 未连接或登录已失效，请在面板中重新连接';
    const data = result.data;
    if (isObject(data)) {
        const message = firstString(data['msg'], data['message']);
        if (message !== '')
            return message;
    }
    return firstString(data) || `请求失败（HTTP ${result.status}）`;
}
/** Call the Host proxy. Its JSON body is a WmsProxyResult even for non-2xx statuses. */
async function callWms(request) {
    let response;
    try {
        response = await fetch(WMS_API_PATH, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(request),
        });
    }
    catch (error) {
        return { ok: false, status: 0, data: `无法连接本地服务：${error instanceof Error ? error.message : String(error)}` };
    }
    let data;
    try {
        data = await response.json();
    }
    catch {
        data = await response.text().catch(() => '');
    }
    if (isObject(data) && typeof data['ok'] === 'boolean' && typeof data['status'] === 'number') {
        return { ok: data['ok'], status: data['status'], data: data['data'] };
    }
    return { ok: response.ok, status: response.status, data };
}
/** A safe connection status with no grant attached. */
const DISCONNECTED = { connected: false, baseUrl: null, tenantId: null, hint: null };
/** Narrow an unknown JSON value to a WMS auth status. */
function isAuthStatus(value) {
    if (!isObject(value) || typeof value['connected'] !== 'boolean')
        return false;
    const baseUrl = value['baseUrl'];
    const tenantId = value['tenantId'];
    const hint = value['hint'];
    return (baseUrl === null || typeof baseUrl === 'string')
        && (tenantId === null || typeof tenantId === 'string')
        && (hint === null || typeof hint === 'string');
}
/**
 * POST an action on the Host auth route. The browser's owner cookie authenticates
 * the request, so no extra auth header is needed.
 */
async function callAuth(action, body) {
    const init = { method: 'POST' };
    if (body !== undefined) {
        init.headers = { 'content-type': 'application/json' };
        init.body = JSON.stringify(body);
    }
    let response;
    try {
        response = await fetch(`${WMS_AUTH_PATH}?action=${action}`, init);
    }
    catch (error) {
        return {
            data: undefined, ok: false, status: 0,
            error: `无法连接本地服务：${error instanceof Error ? error.message : String(error)}`,
        };
    }
    let data;
    try {
        data = await response.json();
    }
    catch {
        data = await response.text().catch(() => '');
    }
    if (isObject(data) && data['ok'] === false && typeof data['error'] === 'string') {
        return { data, ok: false, status: response.status, error: data['error'] };
    }
    return { data, ok: response.ok, status: response.status, error: '' };
}
/** Read the current connection status on startup. */
async function readStatus() {
    const call = await callAuth('status');
    if (isAuthStatus(call.data))
        return { status: call.data, error: '' };
    return { status: DISCONNECTED, error: call.error || '无法读取 WMS 连接状态' };
}
/** Submit the login form. */
async function submitSignIn(baseUrl, username, password) {
    const body = { username, password };
    if (baseUrl.trim() !== '')
        body['baseUrl'] = baseUrl.trim();
    const call = await callAuth('signin', body);
    if (isAuthStatus(call.data))
        return { status: call.data, error: '' };
    return { status: DISCONNECTED, error: call.error || '连接失败' };
}
/** Drop the stored WMS grant. */
async function submitSignOut() {
    const call = await callAuth('signout');
    return call.ok ? '' : (call.error || '断开连接失败');
}
function isConversation(value) {
    return isObject(value)
        && typeof value['id'] === 'string'
        && typeof value['title'] === 'string'
        && typeof value['createdAt'] === 'number';
}
function loadConversations() {
    try {
        const raw = globalThis.localStorage?.getItem(CONVERSATIONS_KEY);
        if (raw === undefined || raw === null)
            return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.filter(isConversation) : [];
    }
    catch {
        return [];
    }
}
function saveConversations(conversations) {
    try {
        globalThis.localStorage?.setItem(CONVERSATIONS_KEY, JSON.stringify(conversations));
    }
    catch {
        // Storage may be unavailable or full; the in-memory list still works.
    }
}
/** A WMS card drawn under its turn's text bubble. */
function CardView({ card, onSend, busy }) {
    const table = card.type === 'DIFF_PREVIEW' || card.type === 'TABLE';
    return (_jsxs("div", { className: css.card, "data-card-type": card.type, children: [card.title !== '' && _jsx("div", { className: css.cardTitle, children: card.title }), card.text !== '' && _jsx("div", { className: css.cardText, children: card.text }), table && card.rows.length > 0 && (_jsx("div", { className: css.tableWrap, children: _jsxs("table", { className: css.table, children: [_jsx("thead", { children: _jsx("tr", { children: card.columns.map(column => _jsx("th", { className: css.th, children: column.label }, column.key)) }) }), _jsx("tbody", { children: card.rows.map((row, index) => (_jsx("tr", { children: card.columns.map(column => _jsx("td", { className: css.td, children: cellText(row[column.key]) }, column.key)) }, firstString(row['id'], row['key'], row['sku']) || String(index)))) })] }) })), card.type === 'DIFF_PREVIEW' && (_jsx("div", { className: css.cardActions, children: _jsx("button", { type: "button", className: css.primaryButton, disabled: busy, onClick: () => { void onSend(card.confirmMessage ?? '__ACTION__:CONFIRM_CREATE_PO'); }, children: "\u786E\u8BA4\u5F00\u5355" }) })), (card.type === 'ACTION_LIST' || card.type === 'CANDIDATE' || card.type === 'EXEC_RESULT')
                && card.chips.length > 0 && (_jsx("div", { className: css.chips, children: card.chips.map(chip => (_jsx("button", { type: "button", className: css.chip, disabled: busy, onClick: () => { void onSend(chip.message); }, children: chip.label }, `${chip.message}-${chip.label}`))) }))] }));
}
/**
 * The registered body of the `wms-assistant` right-sidebar tab, also reused
 * verbatim as the `/wms-document` in-chat tool card. All WMS traffic still goes
 * through the Host proxy, so the UI and its state-machine flow are identical
 * whether shown in the sidebar or inline in the chat stream.
 * @returns the panel: conversation picker, message stream, and composer.
 */
export function WmsPanel({ initialMessage, bootstrapKey } = {}) {
    const [authStatus, setAuthStatus] = useState(null);
    const [checking, setChecking] = useState(true);
    const [authBusy, setAuthBusy] = useState(false);
    const [authError, setAuthError] = useState('');
    const [baseUrl, setBaseUrl] = useState('');
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [conversations, setConversations] = useState(loadConversations);
    const [activeId, setActiveId] = useState(() => loadConversations()[0]?.id ?? '');
    const [history, setHistory] = useState({});
    const [input, setInput] = useState('');
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const [actions, setActions] = useState(EMPTY_CHIPS);
    const listEnd = useRef(null);
    const bootstrapped = useRef(false);
    const turns = activeId === '' ? EMPTY_TURNS : history[activeId] ?? EMPTY_TURNS;
    const connected = authStatus?.connected === true;
    function updateTurns(id, updater) {
        setHistory(previous => ({ ...previous, [id]: updater(previous[id] ?? EMPTY_TURNS) }));
    }
    async function refreshStatus() {
        const { status } = await readStatus();
        setAuthStatus(status);
    }
    /** Proxy a WMS call; re-check auth when the grant has been dropped (401). */
    async function runWms(request) {
        const result = await callWms(request);
        if (result.status === 401)
            await refreshStatus();
        return result;
    }
    async function signIn() {
        if (authBusy)
            return;
        setAuthBusy(true);
        setAuthError('');
        try {
            const { status, error } = await submitSignIn(baseUrl, username, password);
            setAuthStatus(status);
            setAuthError(error);
            if (status.connected) {
                setPassword('');
                setNotice('');
            }
        }
        finally {
            setAuthBusy(false);
        }
    }
    async function signOut() {
        if (authBusy)
            return;
        setAuthBusy(true);
        try {
            const error = await submitSignOut();
            if (error !== '') {
                setNotice(error);
                return;
            }
            setAuthStatus(DISCONNECTED);
            setAuthError('');
            setHistory({});
            setActions(EMPTY_CHIPS);
            setInput('');
            setNotice('');
        }
        finally {
            setAuthBusy(false);
        }
    }
    useEffect(() => {
        let live = true;
        void (async () => {
            const { status, error } = await readStatus();
            if (!live)
                return;
            setAuthStatus(status);
            setAuthError(error);
            setChecking(false);
        })();
        return () => { live = false; };
    }, []);
    useEffect(() => {
        if (!connected)
            return;
        let live = true;
        void (async () => {
            const result = await runWms({ path: '/wms/ai/pc/actions', method: 'GET' });
            if (!live)
                return;
            if (!result.ok) {
                setNotice(messageOf(result));
                return;
            }
            const { data, error } = interpret(result.data);
            if (error !== '') {
                setNotice(error);
                return;
            }
            setActions(parseChips(data));
        })();
        return () => { live = false; };
    }, [connected]);
    // One-shot: when embedded in the /wms-document card with a first message,
    // open a fresh WMS conversation and send it, so the card reproduces the PC
    // assistant's exact flow instead of the model narrating the state machine.
    useEffect(() => {
        if (!connected || initialMessage === undefined || initialMessage.trim() === '' || bootstrapped.current)
            return;
        const key = bootstrapKey === undefined ? null : `wms-ai.bootstrapped.${bootstrapKey}`;
        if (key !== null) {
            try {
                if (globalThis.localStorage?.getItem(key) === '1') {
                    bootstrapped.current = true;
                    return;
                }
            }
            catch {
                // Storage unavailable; fall back to the in-memory guard only.
            }
        }
        bootstrapped.current = true;
        let live = true;
        void (async () => {
            const id = await createConversation();
            if (!live || id === '')
                return;
            await sendTo(id, initialMessage);
            if (key !== null) {
                try {
                    globalThis.localStorage?.setItem(key, '1');
                }
                catch { /* best effort */ }
            }
        })();
        return () => { live = false; };
    }, [connected, initialMessage, bootstrapKey]);
    useEffect(() => {
        listEnd.current?.scrollIntoView?.({ block: 'end' });
    }, [turns]);
    function switchConversation(id) {
        if (id === activeId)
            return;
        setActiveId(id);
        setNotice('');
    }
    async function createConversation() {
        if (busy)
            return '';
        setBusy(true);
        setNotice('');
        try {
            const result = await runWms({ path: '/wms/ai/pc/start', method: 'POST' });
            if (!result.ok) {
                setNotice(messageOf(result));
                return '';
            }
            const { data, error } = interpret(result.data);
            if (error !== '') {
                setNotice(error);
                return '';
            }
            const id = firstString(isObject(data) ? data['conversationId'] : undefined);
            if (id === '') {
                setNotice('WMS 未返回会话 ID，请检查服务');
                return '';
            }
            const conversation = { id, title: `新对话 ${conversations.length + 1}`, createdAt: Date.now() };
            const next = [conversation, ...conversations];
            setConversations(next);
            saveConversations(next);
            setActiveId(id);
            setNotice('');
            return id;
        }
        finally {
            setBusy(false);
        }
    }
    async function sendTo(conversationId, message) {
        const text = message.trim();
        if (text === '' || conversationId === '' || busy)
            return;
        const userTurn = { id: nextId(), role: 'user', text, card: null, quickActions: [], error: false };
        const pendingId = nextId();
        const pending = {
            id: pendingId, role: 'assistant', text: '正在思考…', card: null, quickActions: [], error: false,
        };
        updateTurns(conversationId, previous => [...previous, userTurn, pending]);
        setInput('');
        setBusy(true);
        setNotice('');
        try {
            const result = await runWms({
                path: '/wms/ai/pc/chat',
                method: 'POST',
                body: { conversationId, message: text },
            });
            let reply;
            if (!result.ok) {
                reply = { ...pending, text: messageOf(result), error: true };
            }
            else {
                const { data, error } = interpret(result.data);
                if (error !== '') {
                    reply = { ...pending, text: error, error: true };
                }
                else {
                    const object = isObject(data) ? data : {};
                    reply = {
                        ...pending,
                        text: firstString(object['text'], object['answer'], object['content'], object['message']) || '（无文本回复）',
                        card: parseCard(object['card']),
                        quickActions: parseChips(object['quickActions'] ?? object['actions']),
                    };
                }
            }
            updateTurns(conversationId, previous => previous.map(turn => turn.id === pendingId ? reply : turn));
        }
        catch (error) {
            const failure = `发送失败：${error instanceof Error ? error.message : String(error)}`;
            updateTurns(conversationId, previous => previous.map(turn => turn.id === pendingId ? { ...pending, text: failure, error: true } : turn));
        }
        finally {
            setBusy(false);
        }
    }
    /** Send in the currently active conversation. */
    function send(message) {
        return sendTo(activeId, message);
    }
    async function clearContext() {
        if (activeId === '' || busy)
            return;
        setBusy(true);
        setNotice('');
        try {
            const result = await runWms({ path: `/wms/ai/pc/context/${encodeURIComponent(activeId)}`, method: 'DELETE' });
            if (!result.ok) {
                setNotice(messageOf(result));
                return;
            }
            updateTurns(activeId, () => EMPTY_TURNS);
        }
        finally {
            setBusy(false);
        }
    }
    if (checking) {
        return (_jsx("div", { className: css.root, children: _jsx("div", { className: css.empty, children: "\u6B63\u5728\u68C0\u67E5 WMS \u8FDE\u63A5\u72B6\u6001\u2026" }) }));
    }
    if (!connected) {
        return (_jsx("div", { className: css.root, children: _jsxs("form", { className: css.login, onSubmit: (event) => {
                    event.preventDefault();
                    void signIn();
                }, children: [_jsx("div", { className: css.loginTitle, children: "\u8FDE\u63A5 WMS" }), _jsx("div", { className: css.loginSubtitle, children: "\u8FDE\u63A5\u540E\u5373\u53EF\u4F7F\u7528\u8FDB\u9500\u5B58 AI \u52A9\u624B" }), authError !== '' && _jsx("div", { className: css.notice, role: "alert", children: authError }), _jsxs("label", { className: css.loginField, children: [_jsx("span", { className: css.loginLabel, children: "WMS \u5730\u5740" }), _jsx("input", { className: css.loginInput, value: baseUrl, placeholder: "http://127.0.0.1:8080", onChange: (event) => { setBaseUrl(event.target.value); } })] }), _jsxs("label", { className: css.loginField, children: [_jsx("span", { className: css.loginLabel, children: "\u8D26\u53F7" }), _jsx("input", { className: css.loginInput, value: username, autoComplete: "username", onChange: (event) => { setUsername(event.target.value); } })] }), _jsxs("label", { className: css.loginField, children: [_jsx("span", { className: css.loginLabel, children: "\u5BC6\u7801" }), _jsx("input", { className: css.loginInput, type: "password", value: password, autoComplete: "current-password", onChange: (event) => { setPassword(event.target.value); } })] }), _jsx("button", { type: "submit", className: `${css.primaryButton} ${css.loginButton}`, disabled: authBusy, children: authBusy ? '连接中…' : '连接' })] }) }));
    }
    return (_jsxs("div", { className: css.root, children: [notice !== '' && _jsx("div", { className: css.notice, role: "status", children: notice }), _jsxs("div", { className: css.header, children: [_jsx("select", { className: css.select, value: activeId, "aria-label": "\u9009\u62E9\u4F1A\u8BDD", onChange: (event) => { switchConversation(event.target.value); }, children: conversations.length === 0
                            ? _jsx("option", { value: "", children: "\u6682\u65E0\u4F1A\u8BDD" })
                            : conversations.map(conversation => (_jsx("option", { value: conversation.id, children: conversation.title }, conversation.id))) }), _jsx("button", { type: "button", className: css.primaryButton, disabled: busy, onClick: () => { void createConversation(); }, children: "\u65B0\u5EFA\u5BF9\u8BDD" }), _jsx("button", { type: "button", className: css.secondaryButton, disabled: authBusy, onClick: () => { void signOut(); }, children: "\u65AD\u5F00\u8FDE\u63A5" })] }), _jsxs("div", { className: css.messages, children: [actions.length > 0 && (_jsxs("div", { className: css.actions, children: [_jsx("span", { className: css.actionsLabel, children: "\u53EF\u7528\u64CD\u4F5C" }), _jsx("div", { className: css.chips, children: actions.map(chip => (_jsx("button", { type: "button", className: css.chip, disabled: busy || activeId === '', onClick: () => { void send(chip.message); }, children: chip.label }, `${chip.message}-${chip.label}`))) })] })), turns.length === 0 && (_jsx("div", { className: css.empty, children: activeId === '' ? '点击「新建对话」开始使用 WMS AI 助手' : '输入消息开始对话，或点击上方快捷操作' })), turns.map(turn => (_jsxs("div", { className: `${css.row} ${turn.role === 'user' ? css.rowUser : css.rowAssistant}`, children: [_jsx("div", { className: `${css.bubble} ${turn.role === 'user' ? css.bubbleUser : css.bubbleAssistant}${turn.error ? ` ${css.bubbleError}` : ''}`, children: turn.text }), turn.card !== null && _jsx(CardView, { card: turn.card, onSend: send, busy: busy }), turn.quickActions.length > 0 && (_jsx("div", { className: css.chips, children: turn.quickActions.map(chip => (_jsx("button", { type: "button", className: css.chip, disabled: busy, onClick: () => { void send(chip.message); }, children: chip.label }, `${chip.message}-${chip.label}`))) }))] }, turn.id))), _jsx("div", { ref: listEnd })] }), _jsxs("div", { className: css.footer, children: [_jsxs("div", { className: css.inputRow, children: [_jsx("input", { className: css.input, value: input, placeholder: "\u8F93\u5165\u6D88\u606F\uFF0C\u4F8B\u5982\uFF1A\u5E2E\u6211\u5EFA\u4E00\u5F20\u91C7\u8D2D\u8BA2\u5355", onChange: (event) => { setInput(event.target.value); }, onKeyDown: (event) => {
                                    if (event.key === 'Enter' && !event.shiftKey) {
                                        event.preventDefault();
                                        void send(input);
                                    }
                                } }), _jsx("button", { type: "button", className: css.primaryButton, disabled: busy || input.trim() === '' || activeId === '', onClick: () => { void send(input); }, children: "\u53D1\u9001" })] }), _jsxs("div", { className: css.footerRow, children: [_jsxs("span", { className: css.hint, children: ["\u5DF2\u8FDE\u63A5 WMS", authStatus.hint ? ` · ${authStatus.hint}` : ''] }), _jsx("button", { type: "button", className: css.secondaryButton, disabled: busy || activeId === '', onClick: () => { void clearContext(); }, children: "\u6E05\u7A7A\u4E0A\u4E0B\u6587" })] })] })] }));
}
//# sourceMappingURL=WmsPanel.js.map