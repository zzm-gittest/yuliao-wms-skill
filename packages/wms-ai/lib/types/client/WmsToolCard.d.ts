/**
 * In-chat tool view for `wms_open_wms`. Registered on the keyed
 * `tool.call.toolview` slot, this replaces the otherwise-plain tool row with
 * the full PC assistant panel: its own message stream, cards, confirm button
 * and composer. All WMS traffic still goes through the Host /api proxy, so the
 * interface and its state-machine flow are identical to the standalone PC page.
 */
import type { ReactNode } from 'react';
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client';
/** Render the WMS assistant card for a settled `wms_open_wms` call. */
export declare function WmsToolCard(props: ToolCallViewProps): ReactNode;
//# sourceMappingURL=WmsToolCard.d.ts.map