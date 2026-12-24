// The few shared pieces: loading, empty, error, toasts.
import { useEffect, useRef, type ReactNode } from "react";
import { useLab } from "../lib/store";
import type { Loaded } from "../lib/hooks";

export function Quiet({ label = "One moment" }: { label?: string }) {
  return <p className="loading" role="status">{label}</p>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="empty">
      <h2>{title}</h2>
      <div>{children}</div>
    </section>
  );
}

/** Shows loading and error states, then the content. */
export function Resource<T>({ res, children }: { res: Loaded<T>; children: (data: T) => ReactNode }) {
  const { online } = useLab();
  if (res.data !== null) return <>{children(res.data)}</>;
  if (res.error && online) {
    return (
      <Empty title="This could not be opened">
        <p>{res.error}</p>
        <button className="link" onClick={res.reload}>Try again</button>
      </Empty>
    );
  }
  return <Quiet />;
}

export function Toasts() {
  const { toasts, dismiss } = useLab();
  // The top layer, so a message is still seen while the side panel is open.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el?.showPopover) return;
    if (el.matches(":popover-open")) el.hidePopover();
    if (toasts.length) el.showPopover();
  }, [toasts]);
  return (
    <div ref={box} {...{ popover: "manual" }} className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div className="toast" key={t.id}>
          <span>{t.text}</span>
          {t.action && (
            <button
              className="link"
              onClick={() => {
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
