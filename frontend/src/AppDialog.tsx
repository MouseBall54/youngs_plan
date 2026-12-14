import { type ReactNode, useEffect, useRef } from "react";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";

/** Open dialogs, the topmost last. Each has put one step in the browser history. */
const openDialogs: Array<{ close: () => unknown }> = [];
let ownSteps = 0;

window.addEventListener("popstate", () => {
  // The step taken back by a dialog that closed itself.
  if (ownSteps > 0) {
    ownSteps -= 1;
    return;
  }
  const top = openDialogs.pop();
  if (!top || top.close() !== false) return;
  // The user chose to stay, so there has to be a step to go back from again.
  openDialogs.push(top);
  window.history.pushState(null, "");
});

/** Going back closes the dialog instead of leaving the screen. `close` returns false when the user wants to stay. */
function useBackToClose(isOpen: boolean, close: () => unknown) {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!isOpen) return;
    const entry = { close: () => closeRef.current() };
    // Strict mode runs this twice in a row; waiting a moment leaves one step.
    const timer = window.setTimeout(() => {
      openDialogs.push(entry);
      window.history.pushState(null, "");
    });
    return () => {
      window.clearTimeout(timer);
      const index = openDialogs.indexOf(entry);
      if (index < 0) return;
      openDialogs.splice(index, 1);
      ownSteps += 1;
      window.history.back();
    };
  }, [isOpen]);
}

/** Every dialog of the app. One with a form fills a phone's screen and does not close on a tap outside it. */
export function AppDialog({
  isOpen,
  title,
  subtitle,
  isForm = false,
  className = "",
  onClose,
  children
}: {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  isForm?: boolean;
  className?: string;
  /** Returns false to stay open. */
  onClose: () => unknown;
  children: ReactNode;
}) {
  useBackToClose(isOpen, onClose);
  const isFullscreen = isForm && window.matchMedia("(max-width: 760px)").matches;

  return (
    <Dialog
      className={isForm ? "appDialog formDialog" : "appDialog"}
      isOpen={isOpen}
      onOpenChange={(next) => !next && onClose()}
      variant={isFullscreen ? "fullscreen" : "standard"}
      width={isForm ? 560 : 720}
      maxHeight="92dvh"
      padding={4}
      purpose={isForm ? "form" : "info"}
    >
      <DialogHeader title={title} subtitle={subtitle} onOpenChange={(next) => !next && onClose()} />
      {isOpen && <div className={`dialogBody ${className}`}>{children}</div>}
    </Dialog>
  );
}
