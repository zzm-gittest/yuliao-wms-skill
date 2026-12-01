/**
 * Turn-tail view for the WMS assistant. Rendered through
 * `conversation.chat.turnTail`, which lives outside the foldable process
 * disclosure, so the panel stays visible after the turn closes. Reads the
 * `wms_open_wms` call captured by `turn-wms.ts` and mounts the same PC-assistant
 * `WmsPanel`, driving the WMS state machine inside the chat stream.
 */
import type { ReactNode } from 'react';
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
/** Render the persistent in-chat WMS assistant card for a turn. */
export declare function WmsTail(props: PropsRuntime<'conversation.chat.turnTail'>): ReactNode;
//# sourceMappingURL=WmsTail.d.ts.map