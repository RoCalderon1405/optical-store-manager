import { Dialog as Base } from "@base-ui/react/dialog";
import type { ReactNode } from "react";

/**
 * Modal window. Escape or a button closes it; a tap outside does not, so typed data is not lost by accident.
 * The content is unmounted on close, so each opening starts clean.
 */
export function Dialog({ open, onClose, title, children, finalFocus }: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Where the focus goes on closing, if not back to what opened it. */
  finalFocus?: () => HTMLElement | boolean | null;
}) {
  return (
    <Base.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }} disablePointerDismissal>
      <Base.Portal>
        <Base.Backdrop className="ui-backdrop" />
        <Base.Viewport className="ui-dialog-viewport">
          <Base.Popup className="ui-dialog" finalFocus={finalFocus}>
            <Base.Title className="ui-dialog-title">{title}</Base.Title>
            {children}
          </Base.Popup>
        </Base.Viewport>
      </Base.Portal>
    </Base.Root>
  );
}
