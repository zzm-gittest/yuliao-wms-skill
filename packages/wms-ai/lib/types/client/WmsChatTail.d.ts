import type { ReactNode } from 'react';
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
/** Client root context, assigned by `apply` for scope-addressed sends. */
declare let clientContext: {
    sessions: {
        scope(id: string): {
            get(service: 'conversation'): {
                send(text: string): Promise<void>;
            } | undefined;
        } | undefined;
    };
} | null;
/** Assign the client context used by tail buttons to send user messages. */
export declare function bindTailContext(ctx: NonNullable<typeof clientContext>): void;
/** Props of a `conversation.chat.turnTail` entry plus the session standard kit. */
type WmsTailProps = PropsRuntime<'conversation.chat.turnTail'> & {
    readonly sessionId: string;
};
/**
 * The tail card: editable preview table + confirm/cancel for DIFF_PREVIEW,
 * goods-creation forms, action chips for other cards. Renders nothing for
 * turns that made no relay call or when WMS returned no card.
 */
export declare function WmsChatTail(props: WmsTailProps): ReactNode;
export {};
//# sourceMappingURL=WmsChatTail.d.ts.map