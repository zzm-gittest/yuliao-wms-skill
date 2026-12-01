import z from "@deepseek-ai/schemastery";
import { credentialKey } from "@deepseek-ai/dsh-credentials";
import { defineTool } from "@deepseek-ai/dsh-tools";
//#region lib/types/protocol.js
/** Relay tool name: forwards one user message to the WMS PC AI state machine. */
const WMS_CHAT_TOOL_NAME = "wms_ai_chat";
/** Base path for all Host-proxied WMS API calls (registered on the owner-only /api channel). */
const WMS_API_PATH = "/api/wms-ai/proxy";
/** Auth route: POST ?action=status|signin|signout (registered on the owner-only /api channel). */
const WMS_AUTH_PATH = "/api/wms-ai/auth";
/** State route: GET ?session=<dsh session id> returns the latest WMS card for that session. */
const WMS_STATE_PATH = "/api/wms-ai/state";
/** Form route: POST { session, payload } stages a preview-card `__FORM__` payload. */
const WMS_FORM_PATH = "/api/wms-ai/form";
//#endregion
//#region lib/types/store.js
/** WMS credential record shape and safe read helpers (Host side only). */
/** Key this plugin's authorization flow writes. */
const WMS_CREDENTIAL_KEY = credentialKey("wms-ai", "default");
/** Validate an unknown credential payload as a WMS grant. */
function parseGrant(payload) {
	if (payload === null || typeof payload !== "object") return void 0;
	const record = payload;
	if (record.version !== 1) return void 0;
	if (typeof record.baseUrl !== "string" || typeof record.token !== "string") return void 0;
	if (typeof record.loginUser !== "string" || typeof record.connectedAt !== "number") return void 0;
	return {
		version: 1,
		baseUrl: record.baseUrl,
		token: record.token,
		loginUser: record.loginUser,
		connectedAt: record.connectedAt,
		expiresAt: typeof record.expiresAt === "number" ? record.expiresAt : null
	};
}
//#endregion
//#region lib/types/grant.js
/** Shared Host-side credential read for the panel routes and the agent tool. */
/** Read the stored WMS grant, if any and well-formed. */
async function readGrant(ctx) {
	const record = await ctx.credentials.readRecord(WMS_CREDENTIAL_KEY);
	if (record === void 0 || record.kind !== "grant") return void 0;
	return parseGrant(record.payload);
}
//#endregion
//#region lib/types/form.js
/**
* Per-dsh-session staging of card-submitted payloads (`__FORM__` / `__ACTION__`
* / `__SELECT__...`).
*
* When the user submits a tail card or clicks an action chip, the client posts
* the internal payload here together with the friendly text to display, then
* sends that friendly text as the user message — so raw commands never appear
* in the chat transcript. The relay tool picks the staged payload up on the
* next `wms_ai_chat` call and forwards it to WMS.
*/
/** session id -> pending staged message (consumed once). */
const pendingMessages = /* @__PURE__ */ new Map();
/** Stage a payload for the next relay call of this session. */
function stagePendingMessage(sessionId, message) {
	pendingMessages.set(sessionId, message);
}
/** Take (and clear) the staged message; undefined when nothing staged. */
function takePendingMessage(sessionId) {
	const value = pendingMessages.get(sessionId);
	if (value !== void 0) pendingMessages.delete(sessionId);
	return value;
}
//#endregion
//#region lib/types/agent.js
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
/** Skill name invoked as `/yuliao-wms` in the composer. */
const WMS_SKILL_NAME = "yuliao-wms";
/** Tool name exposed to the model once the skill is loaded. */
const WMS_TOOL_NAME = WMS_CHAT_TOOL_NAME;
/** Per dsh session: the latest WMS response, read by the Host state route. */
const lastStates = /* @__PURE__ */ new Map();
/** Read the cached latest WMS response for a dsh session (tail card view). */
function readWmsState(sessionId) {
	return lastStates.get(sessionId);
}
const BT = "`";
/**
* Skill body injected by tool-skill on `/wms-document`.
*
* Relay mode: the model is a dumb pipe. The WMS PC assistant's own state
* machine drives the conversation; the model forwards each user message and
* echoes WMS's reply verbatim into the main chat. It must not narrate,
* analyze, ask its own questions, or add any framing text.
*/
const SKILL_CONTENT = [
	"# WMS 业务单据助手（对话透传模式）",
	"",
	`用户通过 ${BT}/yuliao-wms${BT} 进入 WMS 进销存单据对话（采购单、销售单、出入库等）。这个主聊天框现在就是 WMS AI 助手本人的对话界面：WMS 说什么，你就原样说什么；用户说什么，你就原样转发给 WMS。整个状态机（候选商品→单据预览→确认开单）都在 WMS 侧运行。`,
	"",
	"## 每一轮的动作",
	"",
	`1. 用户每发来一条消息，调用一次 ${BT}${WMS_TOOL_NAME}${BT} 工具。`,
	`2. 把工具返回的 reply 和 card 内容**一字不差地**输出给用户（候选商品列表、单据预览的每一行都要保留），然后停止，等待用户下一条消息。`,
	"",
	"## message 的传法",
	"",
	"- 默认：用户消息原文，不要改写、不要总结。",
	"- 开单请求规范化（重要）：当用户消息是在**描述一笔新的开单请求**（采购/入库/销售/退货等，含商品名和数量）时，在**原句末尾追加规范化明细段**再发送：原句 + `；` + 每个商品一段 `商品名,数量[,单价]`（多个商品用 `；` 分隔；用户明确说了单价才写第三段，没说就只写 `商品名,数量` 两段，不要补 0）。商品名保留用户原词（去掉\"采购/进货/帮我\"等动词和\"向XX\"供应商短语），数量取数值（去掉箱/台/斤等单位），单价按\"每X元/单价X元\"解析。例：`向牛飞冷链采购3箱苹果，每箱500元` → `向牛飞冷链采购3箱苹果，每箱500元；苹果,3,500`；`采购笔记本 macbook air M5 24G内存 512G存储，100台` → `采购笔记本 macbook air M5 24G内存 512G存储，100台；笔记本 macbook air M5 24G内存512G存储,100`。不要改动原句本身，不要把明细段说给用户听。",
	"- 非开单消息（查询、确认、选择、追问、修改数量等后续对话）保持原句不动，不加明细段。",
	"- 映射规则（重要）：WMS 回复里若带「可选操作」或候选列表，用户用自然语言选择其中一项时（如「批量新增」「创建采购订单」「第2个」），发送该项对应的完整指令（如 `__ACTION__:BATCH_ADD_UNSPEC`、`__SELECT__GOODS:1355`），不要发送选项文字本身。",
	`- 用户在预览卡片点【确认】后，消息就是「确认」二字；卡片表单已由工具自动携带，你照常把「确认」转发给工具即可。`,
	`- 用户想看还能做什么 → 发送 ${BT}__ACTIONS__${BT}。`,
	"- 用户要求退出登录（「退出登录」「注销」等）→ 照常把消息原文转发给工具即可，登出由工具执行，把返回的 reply 原样输出。",
	"- hint 是给你的内部指引，绝对不要输出给用户。",
	"",
	"## 严格禁止",
	"",
	"- 不要说「好的」「我来帮您」「让我为您」之类的自己的开场白或结语，你的回复里只允许出现 WMS 的内容。",
	"- 不要自己分析需求、解释状态机步骤或阶段，不要总结 WMS 接下来会做什么。",
	"- 不要替 WMS 追问用户，也不要替用户回答 WMS 的问题。",
	"- 一轮只调用一次工具；WMS 回复完就停，不要连续调用。",
	"",
	`若工具返回「WMS 未连接」（cardType=AUTH_NEEDED），告诉用户已在下方聊天卡片给出了 WMS 登录窗口：请在卡片里填写 WMS 地址、账号、密码完成登录，登录成功后重新发送刚才的需求即可，除此之外不要输出其他内容。`,
	""
].join("\n");
/** Per dsh-session WMS conversation id. Process-local; a restart starts fresh. */
const conversations = /* @__PURE__ */ new Map();
/** Resolve the dsh session id from the tool execution context. */
function sessionKey(exec) {
	return exec.agent?.session.id ?? "wms-default";
}
/** Thrown when WMS replies with code 401: the stored token is expired or invalid. */
var WmsAuthError = class extends Error {};
/** User messages that mean "log out of WMS"; handled locally, never relayed. */
const LOGOUT_RE = /^(退出登录|退出登陆|注销登录|注销|登出|退出\s*wms\s*登录|退出wms)([。！!？?\s]*)$/i;
/** Call a WMS JSON API with the stored bearer token, never exposing it to the model. */
async function callWms(grant, path, body, timeoutMs, signal) {
	const controller = new AbortController();
	const onAbort = () => controller.abort();
	if (signal.aborted) controller.abort();
	else signal.addEventListener("abort", onAbort, { once: true });
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const response = await fetch(grant.baseUrl + path, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				Authorization: `Bearer ${grant.token}`
			},
			body: JSON.stringify(body ?? {}),
			signal: controller.signal
		});
		const text = await response.text();
		let json;
		try {
			json = JSON.parse(text);
		} catch {
			json = {
				code: response.status,
				msg: text
			};
		}
		if (json === null || typeof json !== "object") throw new Error("WMS 返回非 JSON");
		const envelope = json;
		if (envelope["code"] === 401 || envelope["code"] === 403 || response.status === 401 || response.status === 403) throw new WmsAuthError("WMS 登录已失效");
		return envelope;
	} finally {
		clearTimeout(timer);
		signal.removeEventListener("abort", onAbort);
	}
}
/** Read the inner payload of a RuoYi `{ code, data, msg }` envelope. */
function payloadOf(envelope) {
	if (envelope["data"] !== null && typeof envelope["data"] === "object") return envelope["data"];
	return envelope;
}
/** Preferred column order for card detail tables (WMS PC assistant order). */
const COLUMN_ORDER = [
	"goods",
	"goodsName",
	"sku",
	"skuName",
	"unit",
	"unitName",
	"orderQuantity",
	"receivedQty",
	"beforeQty",
	"quantity",
	"checkQty",
	"diffQty",
	"maxQty",
	"price",
	"costPrice",
	"amount",
	"totalAmount"
];
/** Chinese labels for card detail table columns (missing keys fall back to the raw key). */
const COLUMN_LABELS = {
	goods: "商品",
	goodsName: "商品",
	sku: "规格",
	skuName: "规格",
	unit: "单位",
	unitName: "单位",
	orderQuantity: "订单数量",
	receivedQty: "已处理数量",
	beforeQty: "账面数",
	quantity: "数量",
	checkQty: "实盘数量",
	diffQty: "差异数量",
	maxQty: "可用上限",
	price: "单价",
	costPrice: "成本价",
	amount: "金额",
	totalAmount: "合计金额"
};
/** Internal columns never shown to the user. */
const HIDDEN_COLUMNS = new Set([
	"skuId",
	"sourceLineId",
	"id",
	"specInfo"
]);
/** Columns rendered as currency (¥). */
const CURRENCY_COLUMNS = new Set([
	"price",
	"costPrice",
	"amount",
	"totalAmount"
]);
/** Render a numeric value as ¥ currency; empty string when not numeric. */
function formatMoney(value) {
	const num = typeof value === "number" ? value : Number(value);
	if (value === null || value === void 0 || value === "" || !Number.isFinite(num)) return "";
	return `¥${num.toFixed(2)}`;
}
/** Reorder raw column keys into the WMS PC presentation order. */
function orderColumns(columns) {
	const rank = (key) => {
		const index = COLUMN_ORDER.indexOf(key);
		return index === -1 ? COLUMN_ORDER.length + 99 : index;
	};
	return [...columns].sort((a, b) => rank(a) - rank(b));
}
/** Render object rows as a Markdown table with Chinese headers and ¥ amounts. */
function renderDetailTable(objects) {
	const columns = orderColumns([...new Set(objects.flatMap((row) => Object.keys(row).filter((key) => !HIDDEN_COLUMNS.has(key) && row[key] !== null && row[key] !== void 0 && typeof row[key] !== "object")))]);
	if (columns.length === 0) return [];
	const lines = [
		"",
		`| ${columns.map((column) => COLUMN_LABELS[column] ?? column).join(" | ")} |`,
		`| ${columns.map(() => "---").join(" | ")} |`
	];
	for (const row of objects) lines.push(`| ${columns.map((column) => CURRENCY_COLUMNS.has(column) ? formatMoney(row[column]) : String(row[column] ?? "")).join(" | ")} |`);
	lines.push("");
	return lines;
}
/** Render any card-like object to compact, model-readable Chinese text. */
function describeCard(card) {
	if (card === null || card === void 0) return "";
	if (typeof card === "string") return card;
	if (typeof card !== "object") return String(card);
	const value = card;
	const type = typeof value["type"] === "string" ? value["type"] : "";
	const title = typeof value["title"] === "string" ? value["title"] : "";
	if (type === "DIFF_PREVIEW" || type === "EXEC_RESULT") return "";
	const lines = [];
	if (title) lines.push(`【${title}】`);
	const text = value["text"] ?? value["message"] ?? value["content"];
	if (typeof text === "string" && text) lines.push(text);
	const rows = value["rows"] ?? value["items"] ?? value["details"];
	if (Array.isArray(rows) && rows.length > 0) {
		const objects = rows.filter((row) => row !== null && typeof row === "object" && !Array.isArray(row));
		if (objects.length === rows.length) lines.push(...renderDetailTable(objects));
		else for (const row of rows) {
			if (typeof row === "string") {
				lines.push(`- ${row}`);
				continue;
			}
			if (row !== null && typeof row === "object") {
				const cells = Object.entries(row).filter(([, v]) => v !== null && v !== void 0 && typeof v !== "object").map(([k, v]) => `${k}=${String(v)}`);
				lines.push(`- ${cells.join("，")}`);
			}
		}
	}
	if (lines.length === 0) return type ? `卡片类型：${type}` : JSON.stringify(value);
	return type ? `[${type}] ${lines.join("\n")}` : lines.join("\n");
}
/** Extract clickable chips (label → internal command) from a raw card. */
function chipsOf(card) {
	if (card === null || typeof card !== "object") return [];
	const value = card;
	const source = value["chips"] ?? value["actions"] ?? value["quickActions"] ?? value["options"] ?? value["choices"];
	const entries = Array.isArray(source) ? [...source] : [];
	if (value["otherOption"] !== null && typeof value["otherOption"] === "object") entries.push(value["otherOption"]);
	const result = [];
	for (const entry of entries) {
		if (typeof entry === "string") {
			result.push([entry, entry]);
			continue;
		}
		if (entry === null || typeof entry !== "object") continue;
		const item = entry;
		const message = typeof item["message"] === "string" ? item["message"] : typeof item["value"] === "string" ? item["value"] : "";
		if (message === "") continue;
		const label = typeof item["label"] === "string" ? item["label"] : typeof item["name"] === "string" ? item["name"] : message;
		result.push([label, message]);
	}
	return result;
}
/** Next-step guidance derived from state-machine step and card type. */
function hintFor(step, cardType) {
	if (cardType === "CANDIDATE" || step.includes("GOODS")) return "把候选商品列给用户请选择；用户选定后发送 __SELECT__GOODS:<商品id>";
	if (cardType === "DIFF_PREVIEW" || step.includes("CONFIRM")) return "单据标题、供应商/客户/仓库选择、明细表格和确认取消按钮都由界面下方的可编辑卡片展示，你只输出 reply 原文这一句话，不要输出卡片标题、供应商或任何说明文字，不要自己画表格；用户在卡片点【确认】后消息就是「确认」，照常转发即可；用户直接说「确认/同意」时发送 确认";
	if (cardType === "EXEC_RESULT" || step.includes("DONE") || step.includes("FINISH")) return "单据头信息（类型/单号/供应商/日期/总金额/状态）、明细表格和修改/审核/删除按钮都由界面下方的执行结果卡片展示，你只输出 reply 原文这一句话，不要输出任何表格、[EXEC_RESULT] 或说明文字";
	if (cardType === "ACTION_LIST" || step.includes("ACTION")) return "列出可执行动作供用户选择";
	return "按 reply 内容继续追问用户，把回答作为 message 发送";
}
/** Internal mapping for typed chip selection; never shown to the user. */
function chipsHint(card) {
	const mapping = chipsOf(card).filter(([label, message]) => message !== label).map(([label, message]) => `${label} → ${message}`).join("；");
	if (mapping === "") return "";
	return `；用户用文字选择操作时的指令映射（仅供内部转发，绝对不要输出给用户）：${mapping}`;
}
/** Register the skill contribution and the model-facing WMS tool. */
function registerAgentIntegration(ctx, timeoutMs) {
	ctx.effect(() => ctx.skills.register({
		name: WMS_SKILL_NAME,
		description: "创建/处理 WMS 进销存业务单据（采购单、销售单、出库/入库等）。用户输入 /yuliao-wms 后进入单据创建对话：自然语言描述需求→选商品→核对预览→确认开单。仅在用户显式调用本 skill 时使用。",
		source: "runtime",
		content: SKILL_CONTENT,
		invocation: {
			modelInvocable: false,
			userInvocable: true
		}
	}), "wms-ai: document skill");
	ctx.effect(() => ctx.tools.register(defineTool({
		name: WMS_TOOL_NAME,
		description: "Send one message to the connected WMS PC AI assistant and return its current state, reply and card. Use only after /yuliao-wms skill is loaded. Each call advances the document-creation state machine by one step.",
		parameters: {
			message: {
				type: "string",
				required: true,
				description: "The message to send to WMS: the user request verbatim, a selection like __SELECT__GOODS:1355, 确认 to execute, __ACTIONS__ for the action list, or __CLEAR__ to clear context."
			},
			reset: {
				type: "boolean",
				description: "Set true to end the current WMS conversation and start a new one before sending the message."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					ok: {
						type: "boolean",
						required: true
					},
					conversationId: {
						type: "string",
						required: true
					},
					step: {
						type: "string",
						required: true
					},
					reply: {
						type: "string",
						required: true
					},
					cardType: {
						type: "string",
						required: true
					},
					card: {
						type: "string",
						required: true
					},
					hint: {
						type: "string",
						required: true
					}
				}
			},
			render: (_args, value) => {
				return [{
					type: "text",
					text: [
						value.ok ? "" : "⚠️ WMS 调用未成功。",
						value.reply,
						value.card,
						`👉 ${value.hint}`
					].filter((part) => part !== "").join("\n\n")
				}];
			}
		},
		presentCall: (args) => ({
			card: "generic",
			title: `WMS 助手：${args.message.slice(0, 40)}`,
			kind: "other",
			rawInput: args.message
		}),
		async execute(args, exec) {
			const key = sessionKey(exec);
			const grant = await readGrant(ctx);
			if (LOGOUT_RE.test(args.message.trim())) {
				if (grant === void 0) {
					lastStates.set(key, {
						card: null,
						reply: "当前没有登录 WMS。",
						step: "",
						cardType: ""
					});
					return {
						ok: true,
						conversationId: "",
						step: "",
						reply: "当前没有登录 WMS，无需退出。",
						cardType: "",
						card: "",
						hint: "告知用户当前未登录 WMS。"
					};
				}
				try {
					await callWms(grant, "/logout", {}, Math.min(timeoutMs, 1e4), exec.signal);
				} catch {}
				await ctx.credentials.deleteRecord(WMS_CREDENTIAL_KEY);
				conversations.delete(key);
				const reply = `已退出 WMS 登录（${grant.loginUser}）。下次使用 WMS 助手时，会直接在聊天里给出登录窗口。`;
				lastStates.set(key, {
					card: null,
					reply,
					step: "LOGGED_OUT",
					cardType: ""
				});
				return {
					ok: true,
					conversationId: "",
					step: "LOGGED_OUT",
					reply,
					cardType: "",
					card: "",
					hint: "告知用户已退出登录；下次使用会先在聊天里弹出登录窗口。"
				};
			}
			if (grant === void 0) {
				lastStates.set(key, {
					card: null,
					reply: "",
					step: "",
					cardType: "AUTH_NEEDED"
				});
				return {
					ok: false,
					conversationId: "",
					step: "",
					reply: "WMS 未连接。已在下方聊天卡片给出 WMS 登录窗口，请填写 WMS 地址、账号、密码完成登录，然后重新发送你的需求。",
					cardType: "AUTH_NEEDED",
					card: "",
					hint: "提示用户在下方卡片完成 WMS 登录。"
				};
			}
			let conversationId = conversations.get(key);
			let message = args.message;
			const stagedMessage = takePendingMessage(key);
			if (stagedMessage !== void 0 && stagedMessage.visible === args.message) message = stagedMessage.payload;
			try {
				if (args.reset === true || conversationId === void 0) {
					const start = payloadOf(await callWms(grant, "/wms/ai/pc/start", {}, timeoutMs, exec.signal));
					const cid = start["conversationId"] ?? start["id"];
					if (typeof cid !== "string" || cid === "") throw new Error("WMS 未返回 conversationId");
					conversationId = cid;
					conversations.set(key, cid);
				}
				const envelope = await callWms(grant, "/wms/ai/pc/chat", {
					conversationId,
					message
				}, timeoutMs, exec.signal);
				console.log(`[wms-ai] chat session=${key} conversation=${conversationId} message=${JSON.stringify(message)} reset=${String(args.reset === true)}`);
				const data = payloadOf(envelope);
				console.log(`[wms-ai] chat response: ${JSON.stringify(envelope).slice(0, 1500)}`);
				const code = typeof data["code"] === "number" ? data["code"] : typeof envelope["code"] === "number" ? envelope["code"] : 0;
				const context = data["context"] !== null && typeof data["context"] === "object" ? data["context"] : {};
				const step = typeof context["step"] === "string" ? context["step"] : "";
				const cardValue = data["card"];
				const cardTypeValue = cardValue !== null && typeof cardValue === "object" ? cardValue["type"] : void 0;
				const cardType = typeof cardTypeValue === "string" ? cardTypeValue : "";
				const reply = typeof data["text"] === "string" ? data["text"] : typeof data["msg"] === "string" ? data["msg"] : "";
				const ok = code === 200 || code === 0;
				if (ok) lastStates.set(key, {
					card: cardValue ?? null,
					reply,
					step,
					cardType
				});
				return {
					ok,
					conversationId,
					step,
					reply,
					cardType,
					card: describeCard(cardValue),
					hint: hintFor(step, cardType) + chipsHint(cardValue)
				};
			} catch (error) {
				if (error instanceof Error && error.name === "AbortError") throw error;
				if (error instanceof WmsAuthError) {
					lastStates.set(key, {
						card: null,
						reply: "",
						step: "",
						cardType: "AUTH_NEEDED"
					});
					return {
						ok: false,
						conversationId: "",
						step: "",
						reply: "WMS 登录已失效。已在下方聊天卡片给出 WMS 登录窗口，请重新登录后再发送你的需求。",
						cardType: "AUTH_NEEDED",
						card: "",
						hint: "提示用户在下方卡片重新登录 WMS。"
					};
				}
				const message = error instanceof Error ? error.message : String(error);
				return {
					ok: false,
					conversationId: conversationId ?? "",
					step: "",
					reply: `WMS 请求失败：${message}`,
					cardType: "",
					card: "",
					hint: "让用户重试，或检查 WMS 是否在运行。"
				};
			}
		}
	})), "wms-ai: chat tool");
}
//#endregion
//#region lib/types/index.js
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
/** Cordis plugin name. */
const name = "wms-ai";
/** Host services required. */
const inject = [
	"credentials",
	"connection",
	"tools",
	"skills"
];
const Config = z.object({
	defaultBaseUrl: z.string().default("http://127.0.0.1:8080"),
	loginPath: z.string().default("/systemLogin"),
	timeoutMs: z.number().step(1).min(1e3).default(3e4)
});
/** Normalize a base URL by stripping trailing slashes. */
function normalizeBaseUrl(value) {
	return value.trim().replace(/\/+$/, "");
}
/** Build a JSON Response with a fixed status. */
function jsonResponse(status, payload) {
	return new Response(JSON.stringify(payload), {
		status,
		headers: { "content-type": "application/json; charset=utf-8" }
	});
}
/** Register the sign-in / status / sign-out routes. */
function registerAuthRoutes(ctx, config) {
	ctx.effect(() => ctx.connection.fetch.register({
		path: WMS_AUTH_PATH,
		methods: ["POST"],
		requestBody: "buffered",
		fetch: async (request) => {
			try {
				const action = new URL(request.url).searchParams.get("action") ?? "status";
				if (action === "status") {
					const grant = await readGrant(ctx);
					return jsonResponse(200, grant === void 0 ? {
						connected: false,
						baseUrl: null,
						tenantId: null,
						hint: null
					} : {
						connected: true,
						baseUrl: grant.baseUrl,
						tenantId: null,
						hint: grant.loginUser
					});
				}
				if (action === "signout") {
					await ctx.credentials.deleteRecord(WMS_CREDENTIAL_KEY);
					return jsonResponse(200, { ok: true });
				}
				if (action === "signin") {
					let input;
					try {
						input = await request.json();
					} catch {
						return jsonResponse(400, {
							ok: false,
							error: "invalid JSON body"
						});
					}
					const baseUrl = normalizeBaseUrl(input.baseUrl || config.defaultBaseUrl);
					if (!input.username?.trim() || !input.password) return jsonResponse(400, {
						ok: false,
						error: "账号和密码不能为空"
					});
					const controller = AbortSignal.timeout(config.timeoutMs);
					let response;
					try {
						response = await fetch(baseUrl + config.loginPath, {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: JSON.stringify({
								username: input.username.trim(),
								password: input.password
							}),
							signal: controller
						});
					} catch (error) {
						return jsonResponse(502, {
							ok: false,
							error: `无法连接 WMS: ${error instanceof Error ? error.message : String(error)}`
						});
					}
					if (!response.ok) return jsonResponse(502, {
						ok: false,
						error: `WMS 登录失败: HTTP ${response.status}`
					});
					const payload = await response.json();
					if (payload.code !== 200 || typeof payload.token !== "string" || payload.token === "") return jsonResponse(401, {
						ok: false,
						error: payload.msg || "WMS 登录响应缺少 token"
					});
					const grant = {
						version: 1,
						baseUrl,
						token: payload.token,
						loginUser: input.username.trim(),
						connectedAt: Date.now(),
						expiresAt: null
					};
					await ctx.credentials.modifyRecord(WMS_CREDENTIAL_KEY, () => Promise.resolve({
						kind: "grant",
						payload: grant
					}));
					return jsonResponse(200, {
						connected: true,
						baseUrl,
						tenantId: null,
						hint: grant.loginUser
					});
				}
				return jsonResponse(400, {
					ok: false,
					error: `unknown action: ${action}`
				});
			} catch (error) {
				return jsonResponse(500, {
					ok: false,
					error: error instanceof Error ? error.message : String(error)
				});
			}
		}
	}), `wms-ai: auth routes ${WMS_AUTH_PATH}`);
}
/** Register the owner-only WMS API proxy route. */
function registerProxyRoute(ctx, config) {
	ctx.effect(() => ctx.connection.fetch.register({
		path: WMS_API_PATH,
		methods: ["POST"],
		requestBody: "buffered",
		fetch: async (request) => {
			try {
				const grant = await readGrant(ctx);
				if (grant === void 0) return jsonResponse(401, {
					ok: false,
					status: 401,
					data: "WMS 未连接，请先登录"
				});
				let input;
				try {
					input = await request.json();
				} catch {
					return jsonResponse(400, {
						ok: false,
						status: 400,
						data: "invalid JSON body"
					});
				}
				if (typeof input.path !== "string" || !input.path.startsWith("/")) return jsonResponse(400, {
					ok: false,
					status: 400,
					data: "path must start with /"
				});
				const method = input.method ?? "GET";
				const url = grant.baseUrl + input.path;
				const init = {
					method,
					headers: {
						Authorization: `Bearer ${grant.token}`,
						"Content-Type": "application/json"
					},
					signal: AbortSignal.timeout(config.timeoutMs)
				};
				if ((method === "POST" || method === "PUT" || method === "DELETE") && input.body !== void 0) init.body = JSON.stringify(input.body);
				const response = await fetch(url, init);
				if (input.binary === true) {
					const passthrough = new Headers();
					for (const key of ["content-type", "content-disposition"]) {
						const headerValue = response.headers.get(key);
						if (headerValue !== null) passthrough.set(key, headerValue);
					}
					if (response.status === 401) await ctx.credentials.deleteRecord(WMS_CREDENTIAL_KEY);
					return new Response(await response.arrayBuffer(), {
						status: response.status,
						headers: passthrough
					});
				}
				const text = await response.text();
				let data = text;
				try {
					data = JSON.parse(text);
				} catch {}
				const result = {
					ok: response.ok,
					status: response.status,
					data
				};
				if (response.status === 401) await ctx.credentials.deleteRecord(WMS_CREDENTIAL_KEY);
				return jsonResponse(200, result);
			} catch (error) {
				return jsonResponse(502, {
					ok: false,
					status: 502,
					data: `WMS 代理请求失败: ${error instanceof Error ? error.message : String(error)}`
				});
			}
		}
	}), `wms-ai: proxy route ${WMS_API_PATH}`);
}
/** Register the owner-only route exposing the latest WMS card for a dsh session. */
function registerStateRoute(ctx) {
	ctx.effect(() => ctx.connection.fetch.register({
		path: WMS_STATE_PATH,
		methods: ["GET"],
		requestBody: "buffered",
		fetch: async (request) => {
			try {
				const sessionId = new URL(request.url).searchParams.get("session") ?? "";
				if (sessionId === "") return jsonResponse(400, {
					ok: false,
					error: "missing session"
				});
				return jsonResponse(200, {
					ok: true,
					state: readWmsState(sessionId) ?? null
				});
			} catch (error) {
				return jsonResponse(500, {
					ok: false,
					error: error instanceof Error ? error.message : String(error)
				});
			}
		}
	}), `wms-ai: state route ${WMS_STATE_PATH}`);
}
/** Register the route staging preview-card form payloads for the relay tool. */
function registerFormRoute(ctx) {
	ctx.effect(() => ctx.connection.fetch.register({
		path: WMS_FORM_PATH,
		methods: ["POST"],
		requestBody: "buffered",
		fetch: async (request) => {
			try {
				let input;
				try {
					input = await request.json();
				} catch {
					return jsonResponse(400, {
						ok: false,
						error: "invalid JSON body"
					});
				}
				const sessionId = typeof input.session === "string" ? input.session : "";
				const payload = typeof input.payload === "string" ? input.payload : "";
				const visible = typeof input.visible === "string" && input.visible !== "" ? input.visible : "确认";
				if (sessionId === "" || !payload.startsWith("__")) return jsonResponse(400, {
					ok: false,
					error: "session and internal payload required"
				});
				stagePendingMessage(sessionId, {
					payload,
					visible
				});
				return jsonResponse(200, { ok: true });
			} catch (error) {
				return jsonResponse(500, {
					ok: false,
					error: error instanceof Error ? error.message : String(error)
				});
			}
		}
	}), `wms-ai: form route ${WMS_FORM_PATH}`);
}
/** Plugin body. */
function apply(ctx, config) {
	registerAuthRoutes(ctx, config);
	registerProxyRoute(ctx, config);
	registerStateRoute(ctx);
	registerFormRoute(ctx);
	registerAgentIntegration(ctx, config.timeoutMs);
}
//#endregion
export { Config, apply, inject, name };
