/** A small readability-style reader. Form fields and anything typed into the page are never read. */

const SKIP_TAGS = new Set([
  "SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "CANVAS", "IFRAME", "OBJECT", "VIDEO", "AUDIO",
  "INPUT", "TEXTAREA", "SELECT", "OPTION", "DATALIST", "OUTPUT", "BUTTON",
]);
const CHROME_TAGS = new Set(["NAV", "ASIDE", "FOOTER", "DIALOG"]);
const BLOCK = /^(P|DIV|SECTION|ARTICLE|MAIN|HEADER|H[1-6]|LI|UL|OL|PRE|BLOCKQUOTE|TABLE|TR|BR|DT|DD|FIGCAPTION|HR)$/;
const NEGATIVE = /(^|[-_ ])(comment|sidebar|footer|menu|navbar|breadcrumb|advert|ads|promo|share|social|cookie|popup|modal|related|recommend)/i;
const TYPED_ROLES = new Set(["textbox", "searchbox", "combobox"]);
const MAX = 100_000;

export function isTyped(el: Element): boolean {
  if (/^(INPUT|TEXTAREA|SELECT|OPTION|DATALIST)$/.test(el.tagName)) return true;
  const ce = el.getAttribute("contenteditable");
  if (ce !== null && ce !== "false") return true;
  return TYPED_ROLES.has(el.getAttribute("role") ?? "");
}

export function insideTyped(node: Node | null): boolean {
  for (let n: Node | null = node; n; n = n.parentNode) {
    if (n.nodeType === 1 && isTyped(n as Element)) return true;
  }
  return node?.ownerDocument?.designMode === "on";
}

function hidden(el: Element): boolean {
  if (el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true") return true;
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  return !!style && (style.display === "none" || style.visibility === "hidden");
}

function skipped(el: Element): boolean {
  return SKIP_TAGS.has(el.tagName.toUpperCase()) || CHROME_TAGS.has(el.tagName) || isTyped(el) || hidden(el);
}

export function textOf(root: Node): string {
  let out = "";
  const walk = (node: Node, pre: boolean) => {
    if (out.length > MAX) return;
    if (node.nodeType === 3) {
      const t = node.nodeValue ?? "";
      out += pre ? t : t.replace(/\s+/g, " ");
      return;
    }
    if (node.nodeType === 1) {
      const el = node as Element;
      if (skipped(el)) return;
      const block = BLOCK.test(el.tagName);
      if (block) out += "\n";
      for (const c of el.childNodes) walk(c, pre || el.tagName === "PRE");
      if (block) out += "\n";
      return;
    }
    for (const c of node.childNodes) walk(c, pre);
  };
  walk(root, false);
  return out.replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/ {2,}/g, " ").trim().slice(0, MAX);
}

function excluded(el: Element): boolean {
  for (let n: Element | null = el; n && n.tagName !== "BODY" && n.tagName !== "HTML"; n = n.parentElement) {
    if (CHROME_TAGS.has(n.tagName) || isTyped(n) || hidden(n)) return true;
    if (NEGATIVE.test(`${n.id} ${n.getAttribute("class") ?? ""}`)) return true;
  }
  return false;
}

function linkDensity(el: Element): number {
  const all = el.textContent?.length || 1;
  let links = 0;
  for (const a of el.querySelectorAll("a")) links += a.textContent?.length ?? 0;
  return links / all;
}

export function mainElement(doc: Document): Element {
  const scores = new Map<Element, number>();
  const bump = (el: Element | null | undefined, v: number) => {
    if (el && el.tagName !== "HTML") scores.set(el, (scores.get(el) ?? 0) + v);
  };
  const blocks = doc.body.querySelectorAll("p, pre, li, blockquote, td, dd");
  for (let i = 0; i < blocks.length && i < 3000; i++) {
    const b = blocks[i]!;
    const t = (b.textContent ?? "").trim();
    if (t.length < 25 || excluded(b)) continue;
    const v = 1 + (t.split(/[,.;]/).length - 1) * 0.3 + Math.min(t.length / 100, 3);
    bump(b.parentElement, v);
    bump(b.parentElement?.parentElement, v / 2);
    bump(b.parentElement?.parentElement?.parentElement, v / 4);
  }
  let best: Element | null = null, top = 0;
  for (const [el, raw] of scores) {
    let s = raw * (1 - linkDensity(el));
    if (/^(ARTICLE|MAIN)$/.test(el.tagName) || el.getAttribute("role") === "main") s *= 1.4;
    if (s > top) { top = s; best = el; }
  }
  return best ?? doc.querySelector("main, article, [role=main]") ?? doc.body;
}

export function readableText(doc: Document): string {
  if (!doc.body) return "";
  if (doc.designMode === "on") return "";
  const text = textOf(mainElement(doc));
  return text.length >= 200 ? text : textOf(doc.querySelector("main, article") ?? doc.body);
}

export function selectionText(doc: Document): string {
  const sel = doc.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return "";
  if (insideTyped(sel.anchorNode) || insideTyped(sel.focusNode)) return "";
  const parts: string[] = [];
  for (let i = 0; i < sel.rangeCount; i++) parts.push(textOf(sel.getRangeAt(i).cloneContents()));
  return parts.join("\n").trim().slice(0, 20_000);
}

const CARD = /(^|[-_ ])(cc|card)[-_ ]?(num|number|no|cvc|cvv|exp)|cvv|cvc/i;
const PAY_FRAME = /\b(js\.stripe\.com|checkout\.razorpay|api\.razorpay|paypal\.com\/(sdk|smart)|braintreegateway|adyen\.com|securepay|paytm)/i;

/** A page that asks for a password or card details is left out of the reading record. */
export function sensitivePage(doc: Document, visible: (el: Element) => boolean): boolean {
  for (const el of doc.querySelectorAll("input")) {
    const auto = el.getAttribute("autocomplete") ?? "";
    const isSecret =
      el.type === "password" || /(^|\s)cc-|current-password|new-password/.test(auto) ||
      CARD.test(`${el.name} ${el.id}`);
    if (isSecret && visible(el)) return true;
  }
  return [...doc.querySelectorAll("iframe")].some((f) => PAY_FRAME.test(f.src) && visible(f));
}
