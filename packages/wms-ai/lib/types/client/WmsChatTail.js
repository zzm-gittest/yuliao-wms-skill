import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * Turn-tail card for the WMS relay conversation. Rendered through
 * `conversation.chat.turnTail` (outside the foldable process disclosure), it
 * mirrors the WMS PC assistant's interactive cards:
 *  - DIFF_PREVIEW: editable detail table (quantity / price inputs, supplier
 *    picks, live totals) with confirm/cancel;
 *  - GOODS_CREATE_FORM / GOODS_SPEC_FORM / GOODS_SKU_SKU: the single-goods
 *    creation flow (name/unit/category, multi-spec editor, SKU list);
 *  - other cards: clickable action chips.
 *
 * Every internal payload (`__FORM__` / `__ACTION__` / `__SELECT__...`) is
 * staged on the Host first, then sent as a friendly user text, so raw
 * commands never appear in the transcript. The relay tool picks the staged
 * payload up and forwards it to the WMS state machine.
 */
import { useEffect, useMemo, useState } from 'react';
import { WMS_API_PATH, WMS_AUTH_PATH, WMS_FORM_PATH, WMS_STATE_PATH } from "../protocol.js";
import { WMS_CHAT_TURN_DATA_KEY } from "./turn-wms.js";
import css from './WmsPanel.module.css';
/** Client root context, assigned by `apply` for scope-addressed sends. */
let clientContext = null;
/** Assign the client context used by tail buttons to send user messages. */
export function bindTailContext(ctx) {
    clientContext = ctx;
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
/** Numeric id (or null) rendered as a plain string; empty when absent. */
function idString(value) {
    if (typeof value === 'number' && Number.isFinite(value))
        return String(value);
    if (typeof value === 'string' && value.trim() !== '' && value.trim() !== 'null')
        return value.trim();
    return '';
}
/** Sanitize a decimal input like the WMS PC page: digits, one dot, ≤2 decimals. */
function normalizeNumberInput(value) {
    const text = value === undefined || value === null ? '' : String(value);
    const cleaned = text
        .replace(/[^\d.]/g, '')
        .replace(/\.(?=.*\.)/g, '')
        .replace(/^(\d+\.\d{0,2}).*$/, '$1');
    return cleaned.startsWith('.') ? `0${cleaned}` : cleaned;
}
/** Human label for a chip message token. */
function chipLabel(message) {
    if (message.startsWith('__ACTION__:'))
        return message.slice('__ACTION__:'.length);
    if (message.startsWith('__SELECT__GOODS:'))
        return `选择商品 ${message.slice('__SELECT__GOODS:'.length)}`;
    if (message.startsWith('__FORM__'))
        return '按此表单提交';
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
        chips.push({ label: firstString(entry['label'], entry['name'], entry['title'], entry['text']) || chipLabel(message), message });
    }
    return chips;
}
/** Parse a WMS spec form row into the editable spec state. */
function parseSpecRow(row) {
    return {
        specName: typeof row['specName'] === 'string' ? row['specName'] : '',
        values: arrayOf(row['values']).map(value => isObject(value) && typeof value['specValue'] === 'string' ? value['specValue'] : ''),
    };
}
/** Human-readable display of a SKU specInfo (string or object). */
function formatSpecInfo(value) {
    if (typeof value === 'string')
        return value;
    if (Array.isArray(value)) {
        return value.map(entry => formatSpecInfo(entry)).filter(text => text !== '').join('；');
    }
    if (isObject(value)) {
        return Object.entries(value)
            .filter(([key]) => key !== 'id')
            .map(([key, entry]) => `${key}：${String(entry)}`)
            .join('；');
    }
    return '';
}
/** Partner/warehouse meta keys shown for a DIFF_PREVIEW card. The third
 * element is the TailCard flag that replaces the line with a dropdown; ''
 * means always show the meta line. */
const PREVIEW_META = [
    ['supplier', '供应商', 'allowSupplierEdit'],
    ['customer', '客户', 'allowCustomerEdit'],
    ['warehouse', '仓库', 'allowWarehouseEdit'],
    ['outWarehouse', '调出仓库', ''],
    ['inWarehouse', '调入仓库', ''],
    ['linkOrderNo', '关联单号', ''],
];
/** Parse a raw WMS card JSON into the tail view; null when it has no visible content. */
function parseTailCard(raw) {
    if (!isObject(raw))
        return null;
    const type = firstString(raw['type'], raw['cardType']);
    if (type === '')
        return null;
    const formModel = isObject(raw['formModel']) ? raw['formModel'] : {};
    const editable = raw['editable'] === true;
    const rowsSource = editable && Array.isArray(formModel['items']) ? formModel['items'] : raw['items'];
    const meta = [];
    for (const [key, label, editFlag] of PREVIEW_META) {
        // Skip lines that the inline dropdown already covers.
        if (editFlag !== '' && raw[editFlag] === true)
            continue;
        const entry = raw[key];
        if (typeof entry === 'string' && entry !== '')
            meta.push(`${label}：${entry}`);
    }
    const chipsSource = type === 'CANDIDATE'
        ? (raw['options'] ?? raw['choices'] ?? raw['actions'] ?? raw['quickActions'])
        : (raw['actions'] ?? raw['quickActions'] ?? raw['options'] ?? raw['choices']);
    // Candidate cards (goods / supplier / warehouse / customer) carry the
    // "none of these" escape hatch in a separate `otherOption` field.
    const chipEntries = Array.isArray(chipsSource) ? [...chipsSource] : [];
    if (isObject(raw['otherOption']))
        chipEntries.push(raw['otherOption']);
    const specSource = Array.isArray(formModel['specs']) ? formModel['specs'] : raw['specs'];
    const skuSource = Array.isArray(formModel['skuList']) ? formModel['skuList'] : raw['skuList'];
    return {
        type,
        title: firstString(raw['title'], raw['name']),
        domainType: firstString(raw['domainType']),
        meta,
        editable,
        allowPriceEdit: raw['allowPriceEdit'] === true,
        priceRequired: raw['priceRequired'] !== false,
        allowSupplierEdit: raw['allowSupplierEdit'] === true,
        allowCustomerEdit: raw['allowCustomerEdit'] === true,
        allowWarehouseEdit: raw['allowWarehouseEdit'] === true,
        supplierId: idString(formModel['supplierId']),
        warehouseId: idString(formModel['warehouseId']),
        customerId: idString(formModel['customerId']),
        id: idString(raw['id']),
        billNo: firstString(raw['billNo'], raw['orderNo'], raw['inNo'], raw['returnNo'], raw['checkNo']),
        orderDate: firstString(raw['orderDate'], raw['inDate'], raw['returnDate']),
        orderStatus: firstString(raw['orderStatus'], raw['approveStatus'], raw['checkStatus']),
        totalAmount: normalizeNumberInput(raw['totalAmount']),
        partner: firstString(raw['partner'], raw['supplierName'], raw['customerName']),
        warehouseName: firstString(raw['warehouse'], raw['warehouseName']),
        goodsName: typeof formModel['goodsName'] === 'string' ? formModel['goodsName'] : '',
        goodsUnit: typeof formModel['unitName'] === 'string' ? formModel['unitName'] : '',
        categoryId: idString(formModel['categoryId']),
        specs: arrayOf(specSource).filter(isObject).map(parseSpecRow),
        skuRows: arrayOf(skuSource).filter(isObject),
        rows: arrayOf(rowsSource).filter(isObject),
        chips: parseChips(chipEntries),
    };
}
/** Initialize editable row state from the raw card rows. */
function initRows(rows) {
    return rows.map(row => ({
        sourceLineId: idString(row['sourceLineId']),
        skuId: idString(row['skuId']),
        goods: typeof row['goods'] === 'string' ? row['goods'] : '',
        sku: typeof row['sku'] === 'string' ? row['sku'] : '',
        unit: typeof row['unit'] === 'string' ? row['unit'] : '',
        quantity: normalizeNumberInput(row['quantity']),
        price: normalizeNumberInput(row['price']),
        beforeQty: normalizeNumberInput(row['beforeQty']),
        maxQty: normalizeNumberInput(row['maxQty']),
        orderQuantity: normalizeNumberInput(row['orderQuantity']),
        receivedQty: normalizeNumberInput(row['receivedQty']),
        amountRaw: normalizeNumberInput(row['amount']),
    }));
}
/** Initialize editable SKU rows from the GOODS_SKU_FORM card. */
function initSkuRows(rows) {
    return rows.map(row => ({
        specInfo: formatSpecInfo(row['specInfo']),
        skuName: typeof row['skuName'] === 'string' ? row['skuName'] : '',
        unitName: typeof row['unitName'] === 'string' ? row['unitName'] : '',
        quantity: normalizeNumberInput(row['quantity']),
        price: normalizeNumberInput(row['price']),
    }));
}
/** Format a numeric string/number as ¥ currency; em dash when not numeric. */
function money(value) {
    const num = typeof value === 'number' ? value : value === '' || value === null ? Number.NaN : Number(value);
    if (!Number.isFinite(num))
        return '—';
    return `¥${num.toFixed(2)}`;
}
/** Live amount of a row: quantity × price when both are set, else the card amount. */
function rowAmount(row) {
    const quantity = Number(row.quantity);
    const price = Number(row.price);
    if (row.quantity !== '' && row.price !== '' && Number.isFinite(quantity) && Number.isFinite(price)) {
        return quantity * price;
    }
    const raw = Number(row.amountRaw);
    return row.amountRaw !== '' && Number.isFinite(raw) ? raw : null;
}
/** Load a supplier/customer/warehouse/unit option list through the Host WMS proxy. */
async function fetchOptions(path, nameKey) {
    try {
        const response = await fetch(WMS_API_PATH, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path, method: 'GET' }),
        });
        const payload = await response.json();
        if (!isObject(payload) || payload['ok'] !== true)
            return [];
        const data = payload['data'];
        const list = isObject(data)
            ? (Array.isArray(data['data']) ? data['data'] : Array.isArray(data['rows']) ? data['rows'] : [])
            : Array.isArray(data) ? data : [];
        return list.filter(isObject).map(row => ({
            id: idString(row['id']),
            label: firstString(row[nameKey], row['name']),
        })).filter(option => option.id !== '' && option.label !== '');
    }
    catch {
        return [];
    }
}
/** Load the goods category tree through the Host WMS proxy, flattened. */
async function fetchCategoryOptions() {
    try {
        const response = await fetch(WMS_API_PATH, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path: '/wms/goodsCategory/list', method: 'GET' }),
        });
        const payload = await response.json();
        if (!isObject(payload) || payload['ok'] !== true)
            return [];
        const data = payload['data'];
        const tree = isObject(data)
            ? (Array.isArray(data['data']) ? data['data'] : Array.isArray(data['rows']) ? data['rows'] : [])
            : Array.isArray(data) ? data : [];
        const result = [];
        const walk = (items) => {
            for (const item of items) {
                if (!isObject(item))
                    continue;
                if (item['status'] === '1')
                    continue;
                const id = idString(item['id']);
                const label = firstString(item['categoryName'], item['name']);
                if (id !== '' && label !== '')
                    result.push({ id, label });
                if (Array.isArray(item['children']))
                    walk(item['children']);
            }
        };
        walk(tree);
        return result;
    }
    catch {
        return [];
    }
}
/** Create a unit or a top-level goods category through the WMS proxy. Returns the new id or ''. */
async function createUnitOrCategory(path, body) {
    try {
        const response = await fetch(WMS_API_PATH, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path, method: 'POST', body }),
        });
        const payload = await response.json();
        if (!isObject(payload) || payload['ok'] !== true)
            return { ok: false, id: '', msg: '创建失败，请稍后重试' };
        const result = payload['data'];
        if (!isObject(result) || result['code'] !== 200) {
            const msg = isObject(result) && typeof result['msg'] === 'string' ? result['msg'] : '创建失败，请稍后重试';
            return { ok: false, id: '', msg };
        }
        return { ok: true, id: idString(result['data']), msg: '' };
    }
    catch {
        return { ok: false, id: '', msg: '创建失败，请稍后重试' };
    }
}
/** Validate the edited rows with the WMS PC rules; returns an error message or ''. */
function validateRows(card, rows, selection) {
    if (rows.length === 0)
        return '至少保留一条商品明细';
    if (card.allowSupplierEdit && selection.supplierId === '')
        return '请先选择供应商';
    if (card.allowCustomerEdit && selection.customerId === '')
        return '请先选择客户';
    if (card.allowWarehouseEdit && selection.warehouseId === '')
        return '请先选择仓库';
    for (const row of rows) {
        const quantity = Number(row.quantity);
        if (row.quantity === '' || !Number.isFinite(quantity) || quantity <= 0) {
            return `商品【${row.goods || row.sku || '未知'}】数量必须大于 0`;
        }
        const maxQty = row.maxQty === '' ? null : Number(row.maxQty);
        if (maxQty !== null && Number.isFinite(maxQty) && quantity > maxQty) {
            return `商品【${row.goods || row.sku || '未知'}】数量不能超过上限 ${row.maxQty}`;
        }
        if (card.allowPriceEdit && card.priceRequired) {
            const price = Number(row.price);
            if (row.price === '' || !Number.isFinite(price) || price <= 0) {
                return `商品【${row.goods || row.sku || '未知'}】单价必须大于 0，请在卡片中录入`;
            }
        }
    }
    return '';
}
/** Build the `__FORM__` payload the WMS state machine expects on confirm. */
function buildFormPayload(rows, selection) {
    const items = rows.map(row => {
        const item = {};
        if (row.sourceLineId !== '')
            item['sourceLineId'] = Number(row.sourceLineId);
        if (row.skuId !== '')
            item['skuId'] = Number(row.skuId);
        if (row.unit !== '')
            item['unit'] = row.unit;
        item['quantity'] = Number(row.quantity);
        item['price'] = row.price === '' ? null : Number(row.price);
        if (row.maxQty !== '')
            item['maxQty'] = Number(row.maxQty);
        return item;
    });
    const form = { items, _submitAction: 'CONFIRM_EXEC' };
    if (selection.supplierId !== '')
        form['supplierId'] = Number(selection.supplierId);
    if (selection.warehouseId !== '')
        form['warehouseId'] = Number(selection.warehouseId);
    if (selection.customerId !== '')
        form['customerId'] = Number(selection.customerId);
    return '__FORM__' + JSON.stringify(form);
}
/** Build the `__FORM__` payload for the goods create / spec / sku cards. */
function buildGoodsFormPayload(base, submitAction, extra) {
    const form = {
        goodsName: base.goodsName,
        unitName: base.goodsUnit,
        _submitAction: submitAction,
    };
    extra(form);
    return '__FORM__' + JSON.stringify(form);
}
/** Domains whose 修改/审核/删除 actions are wired to WMS REST endpoints. */
const EXEC_DOMAINS = {
    PURCHASE_ORDER: { label: '采购订单', partnerLabel: '供应商', basePath: '/wms/purchaseOrder', hasWarehouse: false },
    PO: { label: '采购订单', partnerLabel: '供应商', basePath: '/wms/purchaseOrder', hasWarehouse: false },
    PURCHASE_IN: { label: '采购入库', partnerLabel: '供应商', basePath: '/wms/purchaseIn', hasWarehouse: true },
    PURCHASE_RETURN: { label: '采购退货', partnerLabel: '供应商', basePath: '/wms/purchaseReturn', hasWarehouse: true },
    SALES_ORDER: { label: '销售订单', partnerLabel: '客户', basePath: '/wms/salesOrder', hasWarehouse: false },
};
/** Call a WMS REST endpoint through the Host proxy; returns the RuoYi payload. */
async function wmsApi(path, method, body) {
    try {
        const response = await fetch(WMS_API_PATH, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ path, method, body }),
        });
        const payload = await response.json();
        if (!isObject(payload) || payload['ok'] !== true)
            return null;
        return isObject(payload['data']) ? payload['data'] : null;
    }
    catch {
        return null;
    }
}
/** Normalize an order object from GET /wms/{domain}/{id} into the ExecView. */
function execViewFromOrder(callKey, domainType, order) {
    const items = arrayOf(order['items']).filter(isObject);
    return {
        callKey,
        domainType,
        id: idString(order['id']),
        billNo: firstString(order['orderNo'], order['inNo'], order['returnNo']),
        partner: firstString(order['supplierName'], order['customerName']),
        warehouse: firstString(order['warehouseName']),
        orderDate: firstString(order['orderDate'], order['inDate'], order['returnDate']).slice(0, 10),
        orderStatus: firstString(order['orderStatus'], order['approveStatus']),
        totalAmount: normalizeNumberInput(order['totalAmount']),
        rows: items,
        deleted: false,
    };
}
/** Read the relay call captured for this turn; undefined when the turn made none. */
function turnData(props) {
    const value = props.turn.data.get(WMS_CHAT_TURN_DATA_KEY);
    if (value === undefined || value === null || typeof value !== 'object')
        return undefined;
    const callId = value['callId'];
    const message = value['message'];
    if (typeof callId !== 'string' || typeof message !== 'string')
        return undefined;
    return { callId, message };
}
/** Send one message into the dsh conversation as the user. */
function sendAsUser(sessionId, text) {
    const conversation = clientContext?.sessions.scope(sessionId)?.get('conversation');
    if (conversation === undefined)
        return;
    void conversation.send(text).catch((error) => {
        console.error('[wms-ai] tail send failed:', error);
    });
}
/** Column headers of the preview table (order mirrors the WMS PC page). */
function previewHeaders(card, rows, editable) {
    const headers = ['商品', '规格', '单位'];
    if (rows.some(row => row.orderQuantity !== ''))
        headers.push('订单数量');
    if (rows.some(row => row.receivedQty !== '')) {
        headers.push(card.domainType === 'SALES_OUT' ? '已出库数量' : '已入库数量');
    }
    if (card.domainType === 'STOCK_CHECK')
        headers.push('账面数');
    headers.push('数量');
    if (rows.some(row => row.maxQty !== '')) {
        headers.push(card.domainType === 'PURCHASE_RETURN' || card.domainType === 'SALES_RETURN'
            ? '可退货数量' : card.domainType === 'SALES_OUT' ? '可出库数量' : '可用上限');
    }
    headers.push('单价', '金额');
    if (editable)
        headers.push('操作');
    return headers;
}
/**
 * Inline WMS sign-in card rendered in the chat tail when the relay tool
 * reports AUTH_NEEDED (no stored grant, or the stored token got a 401).
 * Replaces the old right-sidebar sign-in panel.
 */
function WmsInlineAuthCard() {
    const [baseUrl, setBaseUrl] = useState('');
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [connectedAs, setConnectedAs] = useState(null);
    const submit = async () => {
        if (username.trim() === '' || password === '') {
            setError('请输入账号和密码');
            return;
        }
        setBusy(true);
        setError('');
        try {
            const body = { username: username.trim(), password };
            if (baseUrl.trim() !== '')
                body['baseUrl'] = baseUrl.trim();
            const response = await fetch(`${WMS_AUTH_PATH}?action=signin`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
            });
            const payload = await response.json().catch(() => null);
            if (response.ok && isObject(payload) && payload['connected'] === true) {
                setConnectedAs(typeof payload['hint'] === 'string' && payload['hint'] !== '' ? payload['hint'] : username.trim());
            }
            else {
                setError(isObject(payload) && typeof payload['error'] === 'string' ? payload['error'] : '登录失败，请检查地址、账号和密码');
            }
        }
        catch (submitError) {
            setError(`登录失败：${submitError instanceof Error ? submitError.message : String(submitError)}`);
        }
        finally {
            setBusy(false);
        }
    };
    if (connectedAs !== null) {
        return (_jsxs("div", { className: css.card, "data-wms-tail": "AUTH_OK", children: [_jsx("div", { className: css.cardTitle, children: "WMS \u5DF2\u8FDE\u63A5" }), _jsxs("div", { className: css.cardText, children: ["\u767B\u5F55\u8D26\u53F7\uFF1A", connectedAs, "\u3002\u8BF7\u91CD\u65B0\u53D1\u9001\u4F60\u7684\u9700\u6C42\uFF0C\u7EE7\u7EED\u5904\u7406\u3002"] })] }));
    }
    return (_jsxs("div", { className: css.card, "data-wms-tail": "AUTH_NEEDED", children: [_jsx("div", { className: css.cardTitle, children: "\u8FDE\u63A5 WMS" }), _jsx("div", { className: css.cardText, children: "WMS \u672A\u8FDE\u63A5\u6216\u767B\u5F55\u5DF2\u5931\u6548\uFF0C\u8BF7\u5728\u6B64\u5B8C\u6210\u767B\u5F55\u3002" }), _jsxs("div", { className: css.loginField, children: [_jsx("label", { className: css.loginLabel, children: "WMS \u5730\u5740\uFF08\u7559\u7A7A\u4F7F\u7528\u9ED8\u8BA4\u5730\u5740\uFF09" }), _jsx("input", { className: css.loginInput, value: baseUrl, placeholder: "http://127.0.0.1:8080", disabled: busy, onChange: event => { setError(''); setBaseUrl(event.target.value); } })] }), _jsxs("div", { className: css.loginField, children: [_jsx("label", { className: css.loginLabel, children: "\u8D26\u53F7" }), _jsx("input", { className: css.loginInput, value: username, placeholder: "WMS \u767B\u5F55\u8D26\u53F7", disabled: busy, onChange: event => { setError(''); setUsername(event.target.value); } })] }), _jsxs("div", { className: css.loginField, children: [_jsx("label", { className: css.loginLabel, children: "\u5BC6\u7801" }), _jsx("input", { className: css.loginInput, type: "password", value: password, autoComplete: "current-password", disabled: busy, onChange: event => { setError(''); setPassword(event.target.value); }, onKeyDown: event => { if (event.key === 'Enter')
                            void submit(); } })] }), error !== '' && _jsx("div", { className: css.warnText, children: error }), _jsx("div", { className: css.cardActions, children: _jsx("button", { type: "button", className: css.primaryButton, disabled: busy, onClick: () => void submit(), children: busy ? '登录中…' : '登录' }) })] }));
}
/**
 * The tail card: editable preview table + confirm/cancel for DIFF_PREVIEW,
 * goods-creation forms, action chips for other cards. Renders nothing for
 * turns that made no relay call or when WMS returned no card.
 */
export function WmsChatTail(props) {
    const data = turnData(props);
    const [state, setState] = useState(undefined);
    const [rows, setRows] = useState(null);
    const [error, setError] = useState('');
    const [submitted, setSubmitted] = useState(false);
    const [options, setOptions] = useState({ suppliers: [], customers: [], warehouses: [], units: [], categories: [] });
    // null = not initialized from the card yet; '' = nothing picked (user must choose).
    const [supplierSel, setSupplierSel] = useState(null);
    const [customerSel, setCustomerSel] = useState(null);
    const [warehouseSel, setWarehouseSel] = useState(null);
    // Goods-creation card states.
    const [goodsForm, setGoodsForm] = useState(null);
    const [specs, setSpecs] = useState(null);
    const [skuRows, setSkuRows] = useState(null);
    // EXEC_RESULT card states (view / inline edit / confirm-before-action).
    const [exec, setExec] = useState(null);
    const [editMode, setEditMode] = useState(false);
    const [editRaw, setEditRaw] = useState(null);
    const [editRows, setEditRows] = useState(null);
    const [editDate, setEditDate] = useState('');
    const [editPartner, setEditPartner] = useState('');
    const [editWarehouse, setEditWarehouse] = useState('');
    const [confirmAsk, setConfirmAsk] = useState('');
    const [execBusy, setExecBusy] = useState(false);
    const [execError, setExecError] = useState('');
    // Inline "add unit / add category" editors of the goods create form.
    const [unitAddOpen, setUnitAddOpen] = useState(false);
    const [unitAddName, setUnitAddName] = useState('');
    const [unitAddBusy, setUnitAddBusy] = useState(false);
    const [categoryAddOpen, setCategoryAddOpen] = useState(false);
    const [categoryAddName, setCategoryAddName] = useState('');
    const [categoryAddBusy, setCategoryAddBusy] = useState(false);
    const callKey = data?.callId ?? '';
    useEffect(() => {
        if (callKey === '')
            return;
        let live = true;
        void (async () => {
            try {
                const response = await fetch(`${WMS_STATE_PATH}?session=${encodeURIComponent(props.sessionId)}`);
                const payload = await response.json();
                if (live)
                    setState(payload.ok === true ? payload.state ?? null : null);
            }
            catch {
                if (live)
                    setState(null);
            }
        })();
        return () => { live = false; };
    }, [callKey, props.sessionId]);
    const card = useMemo(() => state === undefined || state === null ? null : parseTailCard(state.card), [state]);
    // Read-only rows for display when the card is not (or no longer) editable.
    const readOnlyRows = useMemo(() => card === null ? [] : initRows(card.rows), [card]);
    // Initialize editable rows once an editable preview card arrives. The
    // supplier/customer/warehouse dropdowns start empty: the user picks them
    // explicitly (WMS may remember a previous partner but we do not preselect).
    useEffect(() => {
        if (card === null || rows !== null || !card.editable || card.type !== 'DIFF_PREVIEW')
            return;
        setRows(initRows(card.rows));
        setSupplierSel('');
        setCustomerSel('');
        setWarehouseSel('');
    }, [card, rows]);
    // Initialize the goods-creation card states.
    useEffect(() => {
        if (card === null)
            return;
        if (card.type === 'GOODS_CREATE_FORM' && goodsForm === null) {
            setGoodsForm({ goodsName: card.goodsName, unitName: card.goodsUnit, categoryId: card.categoryId });
        }
        if (card.type === 'GOODS_SPEC_FORM' && specs === null)
            setSpecs(card.specs);
        if (card.type === 'GOODS_SKU_FORM' && skuRows === null)
            setSkuRows(initSkuRows(card.skuRows));
    }, [card, goodsForm, specs, skuRows]);
    // Initialize (or rebuild for a newer turn) the EXEC_RESULT view state.
    useEffect(() => {
        if (card === null || card.type !== 'EXEC_RESULT' || card.id === '')
            return;
        if (exec !== null && exec.callKey === callKey)
            return;
        setExec({
            callKey,
            domainType: card.domainType,
            id: card.id,
            billNo: card.billNo,
            partner: card.partner,
            warehouse: card.warehouseName,
            orderDate: card.orderDate.slice(0, 10),
            orderStatus: card.orderStatus,
            totalAmount: card.totalAmount,
            rows: card.rows,
            deleted: false,
        });
        setEditMode(false);
        setEditRaw(null);
        setEditRows(null);
        setConfirmAsk('');
        setExecError('');
    }, [card, exec, callKey]);
    // Load partner/warehouse option lists when the inline editor opens.
    useEffect(() => {
        if (!editMode)
            return;
        const domain = exec === null ? undefined : EXEC_DOMAINS[exec.domainType];
        if (domain === undefined)
            return;
        let live = true;
        void (async () => {
            if (domain.partnerLabel === '供应商' && options.suppliers.length === 0) {
                const suppliers = await fetchOptions('/wms/supplier/list', 'supplierName');
                if (live && suppliers.length > 0)
                    setOptions(current => ({ ...current, suppliers }));
            }
            if (domain.partnerLabel === '客户' && options.customers.length === 0) {
                const customers = await fetchOptions('/wms/customer/list', 'customerName');
                if (live && customers.length > 0)
                    setOptions(current => ({ ...current, customers }));
            }
            if (domain.hasWarehouse && options.warehouses.length === 0) {
                const warehouses = await fetchOptions('/wms/warehouse/list', 'warehouseName');
                if (live && warehouses.length > 0)
                    setOptions(current => ({ ...current, warehouses }));
            }
        })();
        return () => { live = false; };
    }, [editMode, exec, options]);
    // Load option lists through the WMS proxy when the card needs them.
    useEffect(() => {
        if (card === null || card.type !== 'DIFF_PREVIEW' || !card.editable) {
            if (card !== null && card.type === 'GOODS_CREATE_FORM') {
                let live = true;
                void (async () => {
                    if (options.units.length === 0) {
                        const units = await fetchOptions('/wms/unit/list', 'unitName');
                        if (live && units.length > 0)
                            setOptions(current => ({ ...current, units }));
                    }
                    if (options.categories.length === 0) {
                        const categories = await fetchCategoryOptions();
                        if (live && categories.length > 0)
                            setOptions(current => ({ ...current, categories }));
                    }
                })();
                return () => { live = false; };
            }
            return;
        }
        let live = true;
        void (async () => {
            if (card.allowSupplierEdit && options.suppliers.length === 0) {
                const suppliers = await fetchOptions('/wms/supplier/list', 'supplierName');
                if (live && suppliers.length > 0)
                    setOptions(current => ({ ...current, suppliers }));
            }
            if (card.allowCustomerEdit && options.customers.length === 0) {
                const customers = await fetchOptions('/wms/customer/list', 'customerName');
                if (live && customers.length > 0)
                    setOptions(current => ({ ...current, customers }));
            }
            if (card.allowWarehouseEdit && options.warehouses.length === 0) {
                const warehouses = await fetchOptions('/wms/warehouse/list', 'warehouseName');
                if (live && warehouses.length > 0)
                    setOptions(current => ({ ...current, warehouses }));
            }
        })();
        return () => { live = false; };
    }, [card, options]);
    // Inline sign-in card: the relay tool could not reach WMS (no grant or 401).
    // Rendered instead of the regular card; the user signs in and resends.
    if (state != null && state.cardType === 'AUTH_NEEDED')
        return _jsx(WmsInlineAuthCard, {});
    if (data === undefined || state === undefined || state === null || card === null)
        return null;
    const send = (text) => {
        setSubmitted(true);
        sendAsUser(props.sessionId, text);
    };
    /** Stage an internal payload on the Host, then send the friendly text. */
    const stageAndSend = async (payload, visible) => {
        try {
            const response = await fetch(WMS_FORM_PATH, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ session: props.sessionId, payload, visible }),
            });
            if (!response.ok)
                console.error('[wms-ai] stage payload failed: HTTP', response.status);
        }
        catch (stagingError) {
            console.error('[wms-ai] stage payload failed:', stagingError);
        }
        send(visible);
    };
    /** Chip click: internal commands are staged (the label becomes the visible text). */
    const sendChip = (chip) => {
        if (chip.message.startsWith('__') && chip.message !== chip.label) {
            void stageAndSend(chip.message, chip.label);
            return;
        }
        send(chip.message);
    };
    // Non-preview cards: goods-creation forms, then clickable action chips.
    if (card.type === 'GOODS_CREATE_FORM' && goodsForm !== null) {
        const update = (patch) => {
            setGoodsForm(current => current === null ? current : { ...current, ...patch });
        };
        const submitGoods = (action) => {
            if (goodsForm.goodsName.trim() === '') {
                setError('商品名称不能为空');
                return;
            }
            if (goodsForm.categoryId === '') {
                setError('请选择商品分类');
                return;
            }
            const category = options.categories.find(option => option.id === goodsForm.categoryId);
            void stageAndSend(buildGoodsFormPayload({ goodsName: goodsForm.goodsName.trim(), goodsUnit: goodsForm.unitName }, action, form => {
                form['categoryId'] = Number(goodsForm.categoryId);
                if (category !== undefined)
                    form['categoryName'] = category.label;
            }), action === 'GO_MULTI_SPEC' ? '进入多规格设置' : '保存新增商品');
        };
        // Inline-create a unit, then refresh the list and pick the new one.
        const submitNewUnit = async () => {
            const name = unitAddName.trim();
            if (name === '') {
                setError('请输入单位名称');
                return;
            }
            setUnitAddBusy(true);
            setError('');
            const result = await createUnitOrCategory('/wms/unit', { unitName: name });
            const units = result.ok ? await fetchOptions('/wms/unit/list', 'unitName') : options.units;
            setUnitAddBusy(false);
            if (!result.ok) {
                setError(result.msg);
                return;
            }
            if (units.length > 0)
                setOptions(current => ({ ...current, units }));
            update({ unitName: name });
            setUnitAddOpen(false);
            setUnitAddName('');
        };
        // Inline-create a top-level (parentId=0) goods category, refresh and pick it.
        const submitNewCategory = async () => {
            const name = categoryAddName.trim();
            if (name === '') {
                setError('请输入分类名称');
                return;
            }
            setCategoryAddBusy(true);
            setError('');
            const result = await createUnitOrCategory('/wms/goodsCategory', { categoryName: name, parentId: 0 });
            const categories = result.ok ? await fetchCategoryOptions() : options.categories;
            setCategoryAddBusy(false);
            if (!result.ok) {
                setError(result.msg);
                return;
            }
            if (categories.length > 0)
                setOptions(current => ({ ...current, categories }));
            const newId = categories.find(option => option.label === name)?.id ?? result.id;
            update({ categoryId: newId === '' ? result.id : newId });
            setCategoryAddOpen(false);
            setCategoryAddName('');
        };
        return (_jsxs("div", { className: css.card, "data-wms-tail": card.type, children: [card.title !== '' && _jsx("div", { className: css.cardTitle, children: card.title }), _jsxs("div", { className: css.inlineForm, children: [_jsx("label", { className: css.inlineLabel, children: "\u5546\u54C1\u540D\u79F0 *" }), _jsx("input", { className: `${css.cellInput} ${css.grow}`, value: goodsForm.goodsName, placeholder: "\u8BF7\u8F93\u5165\u5546\u54C1\u540D\u79F0", disabled: submitted, onChange: event => { setError(''); update({ goodsName: event.target.value }); } })] }), _jsxs("div", { className: css.inlineForm, children: [_jsx("label", { className: css.inlineLabel, children: "\u5355\u4F4D" }), _jsxs("select", { className: `${css.select} ${css.grow}`, value: goodsForm.unitName, disabled: submitted, onChange: event => { setError(''); update({ unitName: event.target.value }); }, children: [_jsx("option", { value: "", children: "\u8BF7\u9009\u62E9\u5355\u4F4D" }), options.units.map(option => _jsx("option", { value: option.label, children: option.label }, option.id))] }), _jsx("button", { type: "button", className: css.textButton, disabled: submitted, onClick: () => { setError(''); setUnitAddOpen(current => !current); setCategoryAddOpen(false); }, children: "\u65B0\u589E" })] }), unitAddOpen && (_jsxs("div", { className: css.inlineForm, children: [_jsx("label", { className: css.inlineLabel, children: "\u65B0\u5355\u4F4D" }), _jsx("input", { className: `${css.cellInput} ${css.grow}`, value: unitAddName, placeholder: "\u8F93\u5165\u5355\u4F4D\u540D\u79F0\uFF0C\u5982\uFF1A\u7BB1\u3001\u53F0", disabled: unitAddBusy || submitted, onChange: event => { setError(''); setUnitAddName(event.target.value); } }), _jsx("button", { type: "button", className: css.secondaryButton, disabled: unitAddBusy || submitted, onClick: () => void submitNewUnit(), children: "\u786E\u5B9A" }), _jsx("button", { type: "button", className: css.textButton, disabled: unitAddBusy, onClick: () => { setUnitAddOpen(false); setUnitAddName(''); }, children: "\u53D6\u6D88" })] })), _jsxs("div", { className: css.inlineForm, children: [_jsx("label", { className: css.inlineLabel, children: "\u5206\u7C7B *" }), _jsxs("select", { className: `${css.select} ${css.grow}`, value: goodsForm.categoryId, disabled: submitted, onChange: event => { setError(''); update({ categoryId: event.target.value }); }, children: [_jsx("option", { value: "", children: "\u8BF7\u9009\u62E9\u5206\u7C7B" }), options.categories.map(option => _jsx("option", { value: option.id, children: option.label }, option.id))] }), _jsx("button", { type: "button", className: css.textButton, disabled: submitted, onClick: () => { setError(''); setCategoryAddOpen(current => !current); setUnitAddOpen(false); }, children: "\u65B0\u589E" })] }), categoryAddOpen && (_jsxs("div", { className: css.inlineForm, children: [_jsx("label", { className: css.inlineLabel, children: "\u65B0\u5206\u7C7B" }), _jsx("input", { className: `${css.cellInput} ${css.grow}`, value: categoryAddName, placeholder: "\u8F93\u5165\u4E00\u7EA7\u5206\u7C7B\u540D\u79F0", disabled: categoryAddBusy || submitted, onChange: event => { setError(''); setCategoryAddName(event.target.value); } }), _jsx("button", { type: "button", className: css.secondaryButton, disabled: categoryAddBusy || submitted, onClick: () => void submitNewCategory(), children: "\u786E\u5B9A" }), _jsx("button", { type: "button", className: css.textButton, disabled: categoryAddBusy, onClick: () => { setCategoryAddOpen(false); setCategoryAddName(''); }, children: "\u53D6\u6D88" })] })), error !== '' && _jsx("div", { className: css.warnText, children: error }), _jsxs("div", { className: css.cardActions, children: [_jsx("button", { type: "button", className: css.primaryButton, disabled: submitted, onClick: () => { submitGoods('SAVE_NO_SPEC'); }, children: "\u4FDD\u5B58" }), _jsx("button", { type: "button", className: css.secondaryButton, disabled: submitted, onClick: () => { submitGoods('GO_MULTI_SPEC'); }, children: "\u591A\u89C4\u683C\u8BBE\u7F6E" })] })] }));
    }
    if (card.type === 'GOODS_SPEC_FORM' && specs !== null) {
        const submitSpec = (action) => {
            const valid = specs.some(spec => spec.specName.trim() !== '' && spec.values.some(value => value.trim() !== ''));
            if (action === 'GO_SKU_LIST' && !valid) {
                setError('请至少录入一组规格和值');
                return;
            }
            void stageAndSend(buildGoodsFormPayload({ goodsName: card.goodsName, goodsUnit: card.goodsUnit }, action, form => {
                form['specs'] = specs.map(spec => ({
                    specName: spec.specName,
                    values: spec.values.map(value => ({ specValue: value })),
                }));
            }), action === 'GO_SKU_LIST' ? '生成SKU列表' : '返回并按无规格保存');
        };
        return (_jsxs("div", { className: css.card, "data-wms-tail": card.type, children: [card.title !== '' && _jsx("div", { className: css.cardTitle, children: card.title }), _jsxs("div", { className: css.previewMeta, children: ["\u5546\u54C1\uFF1A", card.goodsName || '—', "\u3000\u5355\u4F4D\uFF1A", card.goodsUnit || '个'] }), specs.map((spec, specIndex) => (_jsxs("div", { className: css.specBlock, children: [_jsxs("div", { className: css.formRow, children: [_jsx("input", { className: `${css.cellInput} ${css.grow}`, value: spec.specName, placeholder: "\u89C4\u683C\u540D\u79F0\uFF0C\u5982\uFF1A\u989C\u8272\u3001\u5C3A\u5BF8", disabled: submitted, onChange: event => {
                                        setSpecs(current => current === null ? current : current.map((row, i) => i === specIndex ? { ...row, specName: event.target.value } : row));
                                    } }), _jsx("button", { type: "button", className: css.textButton, disabled: submitted, onClick: () => { setSpecs(current => current === null ? current : current.filter((_, i) => i !== specIndex)); }, children: "\u5220\u9664\u89C4\u683C" })] }), spec.values.map((value, valueIndex) => (_jsxs("div", { className: css.formRow, children: [_jsx("input", { className: `${css.cellInput} ${css.grow}`, value: value, placeholder: "\u89C4\u683C\u503C\uFF0C\u5982\uFF1A\u7EA2\u8272\u3001L", disabled: submitted, onChange: event => {
                                        setSpecs(current => current === null ? current : current.map((row, i) => i === specIndex
                                            ? { ...row, values: row.values.map((v, vi) => vi === valueIndex ? event.target.value : v) }
                                            : row));
                                    } }), _jsx("button", { type: "button", className: css.textButton, disabled: submitted, onClick: () => {
                                        setSpecs(current => current === null ? current : current.map((row, i) => i === specIndex
                                            ? { ...row, values: row.values.filter((_, vi) => vi !== valueIndex) }
                                            : row));
                                    }, children: "\u5220\u9664" })] }, valueIndex))), _jsx("button", { type: "button", className: css.secondaryButton, disabled: submitted, onClick: () => {
                                setSpecs(current => current === null ? current : current.map((row, i) => i === specIndex ? { ...row, values: [...row.values, ''] } : row));
                            }, children: "\u6DFB\u52A0\u89C4\u683C\u503C" })] }, specIndex))), _jsx("button", { type: "button", className: css.secondaryButton, disabled: submitted, onClick: () => { setSpecs(current => current === null ? current : [...current, { specName: '', values: [''] }]); }, children: "\u65B0\u589E\u89C4\u683C" }), error !== '' && _jsx("div", { className: css.warnText, children: error }), _jsxs("div", { className: css.cardActions, children: [_jsx("button", { type: "button", className: css.primaryButton, disabled: submitted, onClick: () => { submitSpec('GO_SKU_LIST'); }, children: "\u4E0B\u4E00\u6B65" }), _jsx("button", { type: "button", className: css.secondaryButton, disabled: submitted, onClick: () => { submitSpec('BACK_TO_NO_SPEC'); }, children: "\u8FD4\u56DE" })] })] }));
    }
    if (card.type === 'GOODS_SKU_FORM' && skuRows !== null) {
        const submitSku = (action) => {
            if (action === 'SAVE_MULTI_SPEC') {
                if (skuRows.length === 0) {
                    setError('请至少保留一条 SKU');
                    return;
                }
                const invalid = skuRows.find(row => row.skuName.trim() === ''
                    || Number(row.quantity) <= 0 || Number(row.price) <= 0);
                if (invalid !== undefined) {
                    setError('SKU名称、数量和采购单价都必须填写且大于0');
                    return;
                }
            }
            void stageAndSend(buildGoodsFormPayload({ goodsName: card.goodsName, goodsUnit: card.goodsUnit }, action, form => {
                form['skuList'] = skuRows.map(row => ({
                    skuName: row.skuName,
                    specInfo: row.specInfo,
                    unitName: row.unitName,
                    quantity: Number(row.quantity),
                    price: Number(row.price),
                }));
            }), action === 'SAVE_MULTI_SPEC' ? '保存多规格商品' : '返回并按无规格保存');
        };
        return (_jsxs("div", { className: css.card, "data-wms-tail": card.type, children: [card.title !== '' && _jsx("div", { className: css.cardTitle, children: card.title }), _jsxs("div", { className: css.previewMeta, children: ["\u5546\u54C1\uFF1A", card.goodsName || '—', "\u3000\u5355\u4F4D\uFF1A", card.goodsUnit || '个'] }), _jsx("div", { className: css.tableWrap, children: _jsxs("table", { className: css.table, children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: css.th, children: "\u89C4\u683C\u7EC4\u5408" }), _jsx("th", { className: css.th, children: "SKU\u540D\u79F0" }), _jsx("th", { className: css.th, children: "\u5355\u4F4D" }), _jsx("th", { className: css.th, children: "\u6570\u91CF" }), _jsx("th", { className: css.th, children: "\u91C7\u8D2D\u5355\u4EF7" }), _jsx("th", { className: css.th, children: "\u64CD\u4F5C" })] }) }), _jsx("tbody", { children: skuRows.map((row, index) => (_jsxs("tr", { children: [_jsx("td", { className: css.td, children: row.specInfo || '—' }), _jsx("td", { className: css.td, children: _jsx("input", { className: css.cellInput, value: row.skuName, placeholder: "\u8BF7\u8F93\u5165SKU\u540D\u79F0", disabled: submitted, onChange: event => {
                                                    setSkuRows(current => current === null ? current : current.map((item, i) => i === index ? { ...item, skuName: event.target.value } : item));
                                                } }) }), _jsx("td", { className: css.td, children: row.unitName || card.goodsUnit || '个' }), _jsx("td", { className: css.td, children: _jsx("input", { className: css.cellInput, value: row.quantity, placeholder: "0", inputMode: "decimal", disabled: submitted, onChange: event => {
                                                    setSkuRows(current => current === null ? current : current.map((item, i) => i === index ? { ...item, quantity: normalizeNumberInput(event.target.value) } : item));
                                                } }) }), _jsx("td", { className: css.td, children: _jsx("input", { className: css.cellInput, value: row.price, placeholder: "0.00", inputMode: "decimal", disabled: submitted, onChange: event => {
                                                    setSkuRows(current => current === null ? current : current.map((item, i) => i === index ? { ...item, price: normalizeNumberInput(event.target.value) } : item));
                                                } }) }), _jsx("td", { className: css.td, children: _jsx("button", { type: "button", className: css.textButton, disabled: submitted, onClick: () => { setSkuRows(current => current === null ? current : current.filter((_, i) => i !== index)); }, children: "\u5220\u9664" }) })] }, index))) })] }) }), error !== '' && _jsx("div", { className: css.warnText, children: error }), _jsxs("div", { className: css.cardActions, children: [_jsx("button", { type: "button", className: css.primaryButton, disabled: submitted, onClick: () => { submitSku('SAVE_MULTI_SPEC'); }, children: "\u4FDD\u5B58" }), _jsx("button", { type: "button", className: css.secondaryButton, disabled: submitted, onClick: () => { submitSku('BACK_TO_NO_SPEC'); }, children: "\u8FD4\u56DE" })] })] }));
    }
    if (card.type === 'EXEC_RESULT' && exec !== null) {
        const domain = EXEC_DOMAINS[exec.domainType];
        const editable = domain !== undefined && !exec.deleted && String(exec.orderStatus) === '0';
        const statusText = exec.deleted ? '已删除' : String(exec.orderStatus) === '1' ? '已审核'
            : String(exec.orderStatus) === '0' ? '待审核' : exec.orderStatus || '—';
        const partnerLabel = domain?.partnerLabel ?? '往来单位';
        const total = exec.rows.reduce((sum, row) => {
            const amount = Number(row['amount']);
            return Number.isFinite(amount) ? sum + amount : sum;
        }, 0);
        /** Re-read the order from WMS and update the view state. */
        const refreshExec = async () => {
            if (domain === undefined)
                return;
            const payload = await wmsApi(`${domain.basePath}/${exec.id}`, 'GET');
            const order = payload !== null && payload['code'] === 200 && isObject(payload['data'])
                ? payload['data'] : null;
            if (order === null) {
                setExecError(firstString(payload?.['msg']) || '刷新单据失败，请稍后重试');
                return;
            }
            setExec(execViewFromOrder(callKey, exec.domainType, order));
        };
        /** Open the inline editor with the full order fetched from WMS. */
        const openEditor = async () => {
            if (domain === undefined)
                return;
            setExecError('');
            setExecBusy(true);
            const payload = await wmsApi(`${domain.basePath}/${exec.id}`, 'GET');
            setExecBusy(false);
            const order = payload !== null && payload['code'] === 200 && isObject(payload['data'])
                ? payload['data'] : null;
            if (order === null) {
                setExecError(firstString(payload?.['msg']) || '读取单据失败，请稍后重试');
                return;
            }
            setEditRaw(order);
            const dateKey = exec.domainType === 'PURCHASE_IN' ? 'inDate'
                : exec.domainType === 'PURCHASE_RETURN' ? 'returnDate' : 'orderDate';
            setEditDate(String(order[dateKey] ?? '').slice(0, 10));
            setEditPartner(idString(order['supplierId'] ?? order['customerId']));
            setEditWarehouse(idString(order['warehouseId']));
            setEditRows(arrayOf(order['items']).filter(isObject).map((item, index) => ({
                index,
                goods: firstString(item['goodsName'], item['goods']),
                sku: firstString(item['skuName'], item['sku']),
                unit: firstString(item['unitName'], item['unit']),
                quantity: normalizeNumberInput(item['quantity']),
                price: normalizeNumberInput(item['price']),
            })));
            setEditMode(true);
        };
        /** PUT the edited order back to WMS, then refresh the view. */
        const saveEdit = async () => {
            if (domain === undefined || editRaw === null || editRows === null)
                return;
            if (editRows.length === 0) {
                setExecError('至少保留一条明细');
                return;
            }
            if (editPartner === '') {
                setExecError(`请选择${domain.partnerLabel}`);
                return;
            }
            const invalid = editRows.find(row => row.quantity === '' || Number(row.quantity) <= 0
                || row.price === '' || Number(row.price) <= 0);
            if (invalid !== undefined) {
                setExecError(`【${invalid.goods || invalid.sku || '未知商品'}】的数量和单价必须大于 0`);
                return;
            }
            setExecError('');
            setExecBusy(true);
            const rawItems = arrayOf(editRaw['items']).filter(isObject);
            const items = rawItems.flatMap((item, index) => {
                const row = editRows.find(entry => entry.index === index);
                if (row === undefined)
                    return [];
                const quantity = Number(row.quantity);
                const price = Number(row.price);
                return [{ ...item, quantity, price, amount: quantity * price }];
            });
            const body = { ...editRaw, items };
            if (domain.partnerLabel === '供应商')
                body['supplierId'] = Number(editPartner);
            else
                body['customerId'] = Number(editPartner);
            if (domain.hasWarehouse && editWarehouse !== '')
                body['warehouseId'] = Number(editWarehouse);
            const dateKey = exec.domainType === 'PURCHASE_IN' ? 'inDate'
                : exec.domainType === 'PURCHASE_RETURN' ? 'returnDate' : 'orderDate';
            if (editDate !== '') {
                const original = String(editRaw[dateKey] ?? '');
                body[dateKey] = original.length > 10 ? `${editDate}${original.slice(10)}` : editDate;
            }
            const payload = await wmsApi(domain.basePath, 'PUT', body);
            setExecBusy(false);
            if (payload === null || payload['code'] !== 200) {
                setExecError(firstString(payload?.['msg']) || '保存修改失败，请稍后重试');
                return;
            }
            setEditMode(false);
            await refreshExec();
        };
        /** Approve the order (POST .../approve/{id}); after this it locks. */
        const approve = async () => {
            if (domain === undefined)
                return;
            setExecError('');
            setExecBusy(true);
            const payload = await wmsApi(`${domain.basePath}/approve/${exec.id}`, 'POST');
            setExecBusy(false);
            if (payload === null || payload['code'] !== 200) {
                setExecError(firstString(payload?.['msg']) || '审核失败，请稍后重试');
                setConfirmAsk('');
                return;
            }
            setConfirmAsk('');
            await refreshExec();
        };
        /** Delete the order (DELETE .../{id}); the card shows the deleted state. */
        const remove = async () => {
            if (domain === undefined)
                return;
            setExecError('');
            setExecBusy(true);
            const payload = await wmsApi(`${domain.basePath}/${exec.id}`, 'DELETE');
            setExecBusy(false);
            if (payload === null || payload['code'] !== 200) {
                setExecError(firstString(payload?.['msg']) || '删除失败，请稍后重试');
                setConfirmAsk('');
                return;
            }
            setConfirmAsk('');
            setExec(current => current === null ? current
                : { ...current, deleted: true, rows: [], orderStatus: 'deleted' });
        };
        /** Print the order: fetch the backend-generated PDF and open a preview. */
        const print = async () => {
            if (domain === undefined)
                return;
            setExecError('');
            setExecBusy(true);
            try {
                const response = await fetch(WMS_API_PATH, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ path: `${domain.basePath}/print/pdf/${exec.id}`, method: 'GET', binary: true }),
                });
                if (!response.ok)
                    throw new Error(`HTTP ${response.status}`);
                const contentType = response.headers.get('content-type') ?? '';
                if (!contentType.includes('application/pdf')) {
                    // The upstream answered JSON instead of a PDF (e.g. an error).
                    const payload = await response.json().catch(() => null);
                    const message = isObject(payload) ? firstString(payload['msg'], payload['data']) : '';
                    throw new Error(message || 'WMS 未返回 PDF，请稍后重试');
                }
                const blob = await response.blob();
                const url = URL.createObjectURL(blob);
                const win = window.open(url, '_blank');
                if (win === null) {
                    // Popup blocked: fall back to a hidden iframe print dialog.
                    const iframe = document.createElement('iframe');
                    iframe.style.display = 'none';
                    iframe.src = url;
                    document.body.appendChild(iframe);
                    iframe.addEventListener('load', () => { iframe.contentWindow?.print(); });
                }
                window.setTimeout(() => URL.revokeObjectURL(url), 60000);
            }
            catch (error) {
                setExecError(error instanceof Error ? error.message : String(error));
            }
            finally {
                setExecBusy(false);
            }
        };
        if (editMode && domain !== undefined && editRows !== null) {
            const editTotal = editRows.reduce((sum, row) => sum + Number(row.quantity || 0) * Number(row.price || 0), 0);
            return (_jsxs("div", { className: css.card, "data-wms-tail": "EXEC_EDIT", children: [_jsxs("div", { className: css.cardTitle, children: ["\u4FEE\u6539", domain.label, "\uFF08\u5355\u53F7\uFF1A", exec.billNo || exec.id, "\uFF09"] }), _jsxs("div", { className: css.inlineForm, children: [_jsx("label", { className: css.inlineLabel, children: domain.partnerLabel }), _jsxs("select", { className: css.select, value: editPartner, disabled: execBusy, onChange: event => { setExecError(''); setEditPartner(event.target.value); }, children: [editPartner === '' && _jsxs("option", { value: "", children: ["\u8BF7\u9009\u62E9", domain.partnerLabel] }), (domain.partnerLabel === '供应商' ? options.suppliers : options.customers).map(option => (_jsx("option", { value: option.id, children: option.label }, option.id)))] }), _jsx("label", { className: css.inlineLabel, children: "\u65E5\u671F" }), _jsx("input", { type: "date", className: css.cellInput, value: editDate, disabled: execBusy, onChange: event => { setExecError(''); setEditDate(event.target.value); } }), domain.hasWarehouse && (_jsxs("select", { className: css.select, value: editWarehouse, disabled: execBusy, onChange: event => { setExecError(''); setEditWarehouse(event.target.value); }, children: [editWarehouse === '' && _jsx("option", { value: "", children: "\u8BF7\u9009\u62E9\u4ED3\u5E93" }), options.warehouses.map(option => (_jsx("option", { value: option.id, children: option.label }, option.id)))] }))] }), _jsx("div", { className: css.tableWrap, children: _jsxs("table", { className: css.table, children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: css.th, children: "\u5546\u54C1" }), _jsx("th", { className: css.th, children: "\u89C4\u683C" }), _jsx("th", { className: css.th, children: "\u5355\u4F4D" }), _jsx("th", { className: css.th, children: "\u6570\u91CF" }), _jsx("th", { className: css.th, children: "\u5355\u4EF7" }), _jsx("th", { className: css.th, children: "\u91D1\u989D" }), _jsx("th", { className: css.th, children: "\u64CD\u4F5C" })] }) }), _jsx("tbody", { children: editRows.map((row, position) => (_jsxs("tr", { children: [_jsx("td", { className: css.td, children: row.goods || '—' }), _jsx("td", { className: css.td, children: row.sku || '—' }), _jsx("td", { className: css.td, children: row.unit || '—' }), _jsx("td", { className: css.td, children: _jsx("input", { className: css.cellInput, value: row.quantity, placeholder: "0", inputMode: "decimal", disabled: execBusy, onChange: event => {
                                                        setEditRows(current => current === null ? current : current.map((item, i) => i === position ? { ...item, quantity: normalizeNumberInput(event.target.value) } : item));
                                                    } }) }), _jsx("td", { className: css.td, children: _jsx("input", { className: css.cellInput, value: row.price, placeholder: "0.00", inputMode: "decimal", disabled: execBusy, onChange: event => {
                                                        setEditRows(current => current === null ? current : current.map((item, i) => i === position ? { ...item, price: normalizeNumberInput(event.target.value) } : item));
                                                    } }) }), _jsx("td", { className: `${css.td} ${css.num}`, children: money(Number(row.quantity || 0) * Number(row.price || 0)) }), _jsx("td", { className: css.td, children: _jsx("button", { type: "button", className: css.textButton, disabled: execBusy, onClick: () => { setEditRows(current => current === null ? current : current.filter((_, i) => i !== position)); }, children: "\u5220\u9664" }) })] }, row.index))) }), _jsx("tfoot", { children: _jsxs("tr", { children: [_jsx("td", { className: `${css.td} ${css.totalTd}`, children: "\u5408\u8BA1" }), _jsx("td", { className: css.td, colSpan: 4 }), _jsx("td", { className: `${css.td} ${css.num} ${css.totalTd}`, children: money(editTotal) }), _jsx("td", { className: css.td })] }) })] }) }), execError !== '' && _jsx("div", { className: css.warnText, children: execError }), _jsxs("div", { className: css.cardActions, children: [_jsx("button", { type: "button", className: css.primaryButton, disabled: execBusy, onClick: () => { void saveEdit(); }, children: "\u4FDD\u5B58\u4FEE\u6539" }), _jsx("button", { type: "button", className: css.secondaryButton, disabled: execBusy, onClick: () => { setEditMode(false); setExecError(''); }, children: "\u53D6\u6D88" })] })] }));
        }
        return (_jsxs("div", { className: css.card, "data-wms-tail": "EXEC_RESULT", children: [_jsx("div", { className: css.cardTitle, children: state.reply !== '' ? state.reply : `${domain?.label ?? '单据'}执行结果` }), _jsxs("div", { className: css.execGrid, children: [_jsxs("span", { className: css.execItem, children: [_jsx("b", { children: "\u7C7B\u578B\uFF1A" }), domain?.label ?? exec.domainType] }), _jsxs("span", { className: css.execItem, children: [_jsx("b", { children: "\u5355\u53F7\uFF1A" }), exec.billNo || exec.id] }), _jsxs("span", { className: css.execItem, children: [_jsxs("b", { children: [partnerLabel, "\uFF1A"] }), exec.partner || '—'] }), _jsxs("span", { className: css.execItem, children: [_jsx("b", { children: "\u4E0B\u5355\u65E5\u671F\uFF1A" }), exec.orderDate || '—'] }), _jsxs("span", { className: css.execItem, children: [_jsx("b", { children: "\u603B\u91D1\u989D\uFF1A" }), money(exec.totalAmount === '' ? null : Number(exec.totalAmount))] }), _jsxs("span", { className: css.execItem, children: [_jsx("b", { children: "\u72B6\u6001\uFF1A" }), statusText] })] }), !exec.deleted && exec.rows.length > 0 && (_jsx("div", { className: css.tableWrap, children: _jsxs("table", { className: css.table, children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: css.th, children: "\u5546\u54C1" }), _jsx("th", { className: css.th, children: "\u89C4\u683C" }), _jsx("th", { className: css.th, children: "\u5355\u4F4D" }), _jsx("th", { className: css.th, children: "\u6570\u91CF" }), _jsx("th", { className: css.th, children: "\u5355\u4EF7" }), _jsx("th", { className: css.th, children: "\u91D1\u989D" })] }) }), _jsx("tbody", { children: exec.rows.map((row, index) => {
                                    const quantity = Number(row['quantity']);
                                    const price = Number(row['price']);
                                    const rawAmount = Number(row['amount']);
                                    const amount = Number.isFinite(rawAmount) ? rawAmount
                                        : Number.isFinite(quantity) && Number.isFinite(price) ? quantity * price : null;
                                    return (_jsxs("tr", { children: [_jsx("td", { className: css.td, children: firstString(row['goods'], row['goodsName']) || '—' }), _jsx("td", { className: css.td, children: firstString(row['sku'], row['skuName']) || '—' }), _jsx("td", { className: css.td, children: firstString(row['unit'], row['unitName']) || '—' }), _jsx("td", { className: css.td, children: Number.isFinite(quantity) ? quantity : '—' }), _jsx("td", { className: css.td, children: Number.isFinite(price) ? money(price) : '—' }), _jsx("td", { className: `${css.td} ${css.num}`, children: money(amount) })] }, index));
                                }) }), _jsx("tfoot", { children: _jsxs("tr", { children: [_jsx("td", { className: `${css.td} ${css.totalTd}`, children: "\u5408\u8BA1" }), _jsx("td", { className: css.td, colSpan: 4 }), _jsx("td", { className: `${css.td} ${css.num} ${css.totalTd}`, children: money(total) })] }) })] }) })), exec.deleted && _jsxs("div", { className: css.previewMeta, children: [domain?.label ?? '单据', "\u5DF2\u5220\u9664\u3002"] }), execError !== '' && _jsx("div", { className: css.warnText, children: execError }), domain !== undefined && !exec.deleted && (_jsxs("div", { className: css.cardActions, children: [confirmAsk === '' && (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", className: css.secondaryButton, disabled: !editable || execBusy, onClick: () => { void openEditor(); }, children: "\u4FEE\u6539" }), _jsx("button", { type: "button", className: css.secondaryButton, disabled: !editable || execBusy, onClick: () => { setConfirmAsk('approve'); }, children: "\u5BA1\u6838" }), _jsx("button", { type: "button", className: css.secondaryButton, disabled: exec.deleted || String(exec.orderStatus) !== '1' || execBusy, onClick: () => { void print(); }, children: "\u6253\u5370" }), _jsx("button", { type: "button", className: css.secondaryButton, disabled: !editable || execBusy, onClick: () => { setConfirmAsk('delete'); }, children: "\u5220\u9664" })] })), confirmAsk === 'approve' && (_jsxs(_Fragment, { children: [_jsxs("span", { className: css.previewMeta, children: ["\u786E\u8BA4\u5BA1\u6838\u901A\u8FC7\u8BE5", domain.label, "\uFF1F\u5BA1\u6838\u540E\u5C06\u4E0D\u53EF\u518D\u4FEE\u6539\u3002"] }), _jsx("button", { type: "button", className: css.primaryButton, disabled: execBusy, onClick: () => { void approve(); }, children: "\u786E\u5B9A" }), _jsx("button", { type: "button", className: css.secondaryButton, disabled: execBusy, onClick: () => { setConfirmAsk(''); }, children: "\u53D6\u6D88" })] })), confirmAsk === 'delete' && (_jsxs(_Fragment, { children: [_jsxs("span", { className: css.previewMeta, children: ["\u786E\u8BA4\u5220\u9664\u8BE5", domain.label, "\uFF1F\u5220\u9664\u540E\u4E0D\u53EF\u6062\u590D\u3002"] }), _jsx("button", { type: "button", className: css.primaryButton, disabled: execBusy, onClick: () => { void remove(); }, children: "\u786E\u5B9A" }), _jsx("button", { type: "button", className: css.secondaryButton, disabled: execBusy, onClick: () => { setConfirmAsk(''); }, children: "\u53D6\u6D88" })] }))] }))] }));
    }
    if (card.type !== 'DIFF_PREVIEW') {
        return (_jsxs("div", { className: css.card, "data-wms-tail": card.type, children: [card.title !== '' && _jsx("div", { className: css.cardTitle, children: card.title }), _jsx("div", { className: css.cardActions, children: card.chips.map(chip => (_jsx("button", { type: "button", className: css.chip, disabled: submitted, onClick: () => { sendChip(chip); }, children: chip.label }, `${chip.message}-${chip.label}`))) })] }));
    }
    // DIFF_PREVIEW: keep showing the user's edited rows even after submitting.
    const editing = card.editable && rows !== null && !submitted;
    const displayRows = card.editable && rows !== null ? rows : readOnlyRows;
    const headers = previewHeaders(card, displayRows, editing);
    const total = displayRows.reduce((sum, row) => {
        const amount = rowAmount(row);
        return amount === null ? sum : sum + amount;
    }, 0);
    const unitEditable = editing && (card.domainType === 'PURCHASE_ORDER' || card.domainType === 'PO');
    const updateRow = (index, field, raw) => {
        setRows(current => current === null ? current : current.map((row, i) => {
            if (i !== index)
                return row;
            if (field === 'unit')
                return { ...row, unit: raw };
            let next = normalizeNumberInput(raw);
            if (field === 'quantity' && next !== '') {
                const maxQty = row.maxQty === '' ? null : Number(row.maxQty);
                const quantity = Number(next);
                if (maxQty !== null && Number.isFinite(maxQty) && Number.isFinite(quantity) && quantity > maxQty) {
                    next = row.maxQty;
                }
            }
            return { ...row, [field]: next };
        }));
    };
    const removeRow = (index) => {
        setRows(current => current === null ? current : current.filter((_, i) => i !== index));
    };
    const selection = {
        supplierId: supplierSel ?? '',
        customerId: customerSel ?? '',
        warehouseId: warehouseSel ?? '',
    };
    // Confirm: stage the __FORM__ payload on the Host (invisible to the chat
    // transcript), then send a plain 「确认」 user message. The relay tool picks
    // the staged payload up and forwards it to WMS.
    const confirm = async () => {
        if (rows === null)
            return;
        const problem = validateRows(card, rows, selection);
        if (problem !== '') {
            setError(problem);
            return;
        }
        setError('');
        await stageAndSend(buildFormPayload(rows, selection), '确认');
    };
    return (_jsxs("div", { className: css.card, "data-wms-tail": card.type, children: [card.title !== '' && _jsx("div", { className: css.cardTitle, children: card.title }), card.meta.length > 0 && _jsx("div", { className: css.previewMeta, children: card.meta.join('　') }), editing && card.allowSupplierEdit && (_jsxs("div", { className: css.inlineForm, children: [_jsx("label", { className: css.inlineLabel, children: "\u4F9B\u5E94\u5546" }), _jsxs("select", { className: css.select, value: selection.supplierId, disabled: submitted, onChange: event => { setError(''); setSupplierSel(event.target.value); }, children: [selection.supplierId === '' && _jsx("option", { value: "", children: "\u8BF7\u9009\u62E9\u4F9B\u5E94\u5546" }), options.suppliers.map(option => (_jsx("option", { value: option.id, children: option.label }, option.id)))] })] })), editing && card.allowCustomerEdit && (_jsxs("div", { className: css.inlineForm, children: [_jsx("label", { className: css.inlineLabel, children: "\u5BA2\u6237" }), _jsxs("select", { className: css.select, value: selection.customerId, disabled: submitted, onChange: event => { setError(''); setCustomerSel(event.target.value); }, children: [selection.customerId === '' && _jsx("option", { value: "", children: "\u8BF7\u9009\u62E9\u5BA2\u6237" }), options.customers.map(option => (_jsx("option", { value: option.id, children: option.label }, option.id)))] })] })), editing && card.allowWarehouseEdit && (_jsxs("div", { className: css.inlineForm, children: [_jsx("label", { className: css.inlineLabel, children: "\u4ED3\u5E93" }), _jsxs("select", { className: css.select, value: selection.warehouseId, disabled: submitted, onChange: event => { setError(''); setWarehouseSel(event.target.value); }, children: [selection.warehouseId === '' && _jsx("option", { value: "", children: "\u8BF7\u9009\u62E9\u4ED3\u5E93" }), options.warehouses.map(option => (_jsx("option", { value: option.id, children: option.label }, option.id)))] })] })), _jsx("div", { className: css.tableWrap, children: _jsxs("table", { className: css.table, children: [_jsx("thead", { children: _jsx("tr", { children: headers.map(header => _jsx("th", { className: css.th, children: header }, header)) }) }), _jsx("tbody", { children: displayRows.map((row, index) => {
                                const amount = rowAmount(row);
                                const cells = [
                                    _jsx("td", { className: css.td, children: row.goods || '—' }, "goods"),
                                    _jsx("td", { className: css.td, children: row.sku || '—' }, "sku"),
                                    _jsx("td", { className: css.td, children: unitEditable
                                            ? _jsx("input", { className: css.cellInput, value: row.unit, placeholder: "\u5355\u4F4D\u53EF\u9009", disabled: submitted, onChange: event => { updateRow(index, 'unit', event.target.value); } })
                                            : (row.unit || '—') }, "unit"),
                                ];
                                if (headers.includes('订单数量'))
                                    cells.push(_jsx("td", { className: css.td, children: row.orderQuantity || 0 }, "oq"));
                                if (headers.includes('已入库数量') || headers.includes('已出库数量')) {
                                    cells.push(_jsx("td", { className: css.td, children: row.receivedQty || 0 }, "rq"));
                                }
                                if (card.domainType === 'STOCK_CHECK')
                                    cells.push(_jsx("td", { className: css.td, children: row.beforeQty || 0 }, "bq"));
                                cells.push(_jsx("td", { className: css.td, children: editing
                                        ? _jsx("input", { className: css.cellInput, value: row.quantity, placeholder: "0", inputMode: "decimal", disabled: submitted, onChange: event => { updateRow(index, 'quantity', event.target.value); } })
                                        : (row.quantity || '—') }, "qty"));
                                if (headers.includes('可用上限') || headers.includes('可退货数量') || headers.includes('可出库数量')) {
                                    cells.push(_jsx("td", { className: css.td, children: row.maxQty || 0 }, "mq"));
                                }
                                cells.push(_jsx("td", { className: css.td, children: editing && card.allowPriceEdit
                                        ? _jsx("input", { className: css.cellInput, value: row.price, placeholder: "0.00", inputMode: "decimal", disabled: submitted, onChange: event => { updateRow(index, 'price', event.target.value); } })
                                        : money(row.price === '' ? null : Number(row.price)) }, "price"));
                                cells.push(_jsx("td", { className: `${css.td} ${css.num}`, children: money(amount) }, "amount"));
                                if (editing) {
                                    cells.push(_jsx("td", { className: css.td, children: _jsx("button", { type: "button", className: css.textButton, disabled: submitted, onClick: () => { removeRow(index); }, children: "\u5220\u9664" }) }, "op"));
                                }
                                return _jsx("tr", { children: cells }, `${row.skuId}-${index}`);
                            }) }), _jsx("tfoot", { children: _jsxs("tr", { children: [_jsx("td", { className: `${css.td} ${css.totalTd}`, children: "\u5408\u8BA1" }), _jsx("td", { className: css.td, colSpan: Math.max(headers.length - 2 - (editing ? 1 : 0), 1) }), _jsx("td", { className: `${css.td} ${css.num} ${css.totalTd}`, children: money(total) }), editing && _jsx("td", { className: css.td })] }) })] }) }), !editing && !submitted && (_jsx("div", { className: css.previewMeta, children: "\u53EF\u5728\u4E0B\u65B9\u70B9\u51FB\u3010\u786E\u8BA4\u3011\u6216\u3010\u53D6\u6D88\u3011\u3002" })), editing && displayRows.length === 0 && (_jsx("div", { className: css.previewMeta, children: "\u5546\u54C1\u9009\u9519\u4E86\uFF1F\u70B9\u3010\u53D6\u6D88\u3011\u7EC8\u6B62\u672C\u6B21\u521B\u5EFA\uFF0C\u518D\u91CD\u65B0\u63CF\u8FF0\u8981\u91C7\u8D2D\u7684\u5546\u54C1\u3002" })), error !== '' && _jsx("div", { className: css.warnText, children: error }), _jsxs("div", { className: css.cardActions, children: [editing && (_jsx("button", { type: "button", className: css.primaryButton, disabled: displayRows.length === 0, onClick: () => { void confirm(); }, children: "\u786E\u8BA4" })), !editing && !submitted && (_jsx("button", { type: "button", className: css.primaryButton, onClick: () => { send('确认'); }, children: "\u786E\u8BA4" })), _jsx("button", { type: "button", className: css.secondaryButton, disabled: submitted, onClick: () => { send('取消'); }, children: "\u53D6\u6D88" })] })] }));
}
//# sourceMappingURL=WmsChatTail.js.map