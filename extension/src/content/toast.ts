/** A two-second note inside a closed shadow root. It takes no focus and no clicks. */
let host: HTMLElement | null = null;
let timer: number | undefined;

export function hideToast(): void {
  clearTimeout(timer);
  host?.remove();
  host = null;
}

export function toast(message: string, ms = 2000): void {
  hideToast();
  const el = document.createElement("peira-note");
  el.setAttribute("popover", "manual");
  el.style.cssText =
    "all:initial;position:fixed;inset:auto 20px 20px auto;margin:0;padding:0;border:0;background:none;" +
    "z-index:2147483647;pointer-events:none;overflow:visible";
  const root = el.attachShadow({ mode: "closed" });
  const box = document.createElement("div");
  box.setAttribute("role", "status");
  box.style.cssText =
    "display:flex;gap:9px;align-items:center;max-width:320px;padding:10px 14px;border-radius:8px;" +
    "background:#261a13;border:1px solid #3d2c21;color:#f1e4ce;font:14px/1.4 system-ui,sans-serif;" +
    "box-shadow:0 4px 18px rgba(0,0,0,.35)";
  const dot = document.createElement("span");
  dot.style.cssText = "flex:none;width:8px;height:8px;border-radius:50%;background:#e8a063";
  const text = document.createElement("span");
  text.textContent = message;
  box.append(dot, text);
  root.append(box);
  document.documentElement.append(el);
  try { (el as any).showPopover(); } catch { /* older browsers: the fixed position is enough */ }
  host = el;
  timer = window.setTimeout(hideToast, ms);
}
