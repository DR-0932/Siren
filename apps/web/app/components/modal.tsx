import { useEffect, useRef, type ReactNode } from "react";

// Use the browser's modal focus trap, including when sign-in overlays the builder.
export function Modal({
  id,
  title,
  close,
  children,
}: {
  id: string;
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} id={id} aria-labelledby={id + "Title"} onCancel={close}>
      <div className="flex items-center justify-between gap-3">
        <h2 id={id + "Title"}>{title}</h2>
        <button
          type="button"
          className="close"
          aria-label="Close"
          onClick={close}
        >
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
