import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "../app/Icon.jsx";

/**
 * A sheet that slides in from the right over the page. Closes on Esc, the × or a click outside.
 * Drawn at the end of <body>: inside an animated card, "fixed" would mean fixed to that card.
 */
export default function Drawer({ title, onClose, children }) {
  const panelRef = useRef(null);
  const closeRef = useRef(null);
  const [previous] = useState(() => document.activeElement); // gets the focus back afterwards
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    // A field inside with autoFocus keeps the focus it just got.
    if (!panelRef.current?.contains(document.activeElement)) closeRef.current?.focus();
    const onKey = (e) => e.key === "Escape" && onCloseRef.current();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [previous]);

  return createPortal(
    <div className="drawer" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer__panel" ref={panelRef} role="dialog" aria-modal="true" aria-label={title}>
        <button type="button" className="drawer__close" onClick={onClose} ref={closeRef} aria-label="Close">
          <Icon name="close" size={18} />
        </button>
        {children}
      </aside>
    </div>,
    document.body
  );
}
