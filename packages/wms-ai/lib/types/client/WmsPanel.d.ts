import type { ReactNode } from 'react';
/** Optional props for embedding the panel in a chat tool card. */
export interface WmsPanelProps {
    /**
     * When set and connected, the panel starts a fresh WMS conversation on mount
     * and sends this text as the first message. Used by the `/wms-document` card.
     */
    readonly initialMessage?: string;
    /**
     * Idempotency key (the owning tool call id). Guarantees the first message is
     * sent at most once even when a persisted chat re-renders this card later.
     */
    readonly bootstrapKey?: string;
}
/**
 * The registered body of the `wms-assistant` right-sidebar tab, also reused
 * verbatim as the `/wms-document` in-chat tool card. All WMS traffic still goes
 * through the Host proxy, so the UI and its state-machine flow are identical
 * whether shown in the sidebar or inline in the chat stream.
 * @returns the panel: conversation picker, message stream, and composer.
 */
export declare function WmsPanel({ initialMessage, bootstrapKey }?: WmsPanelProps): ReactNode;
//# sourceMappingURL=WmsPanel.d.ts.map