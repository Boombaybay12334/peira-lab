// A small markdown reader for text nodes. It builds React elements, so nothing is ever raw HTML.
import type { ReactNode } from "react";
import { safeUrl } from "./format";

function inline(s: string): ReactNode[] {
  return s.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)\s]+\))/).map((p, i) => {
    if (/^`.+`$/.test(p)) return <code key={i}>{p.slice(1, -1)}</code>;
    if (/^\*\*.+\*\*$/.test(p)) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (/^\*.+\*$/.test(p)) return <em key={i}>{p.slice(1, -1)}</em>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(p);
    if (link) {
      const url = safeUrl(link[2]);
      return url ? <a key={i} href={url} target="_blank" rel="noreferrer">{link[1]}</a> : link[1];
    }
    return p;
  });
}

export function Markdown({ text }: { text: string }) {
  const out: ReactNode[] = [];
  const lines = text.split("\n");
  const bullet = /^\s*([-*]|\d+\.) /;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const key = i;
    if (line.startsWith("```")) {
      const code: string[] = [];
      while (++i < lines.length && !lines[i]!.startsWith("```")) code.push(lines[i]!);
      out.push(<pre key={key}>{code.join("\n")}</pre>);
    } else if (/^#{1,6} /.test(line)) {
      out.push(<h3 key={key}>{inline(line.replace(/^#+ /, ""))}</h3>);
    } else if (bullet.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: ReactNode[] = [];
      for (; i < lines.length && bullet.test(lines[i]!); i++) items.push(<li key={i}>{inline(lines[i]!.replace(bullet, ""))}</li>);
      i--;
      out.push(ordered ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>);
    } else if (line.trim()) out.push(<p key={key}>{inline(line)}</p>);
  }
  return <div className="markdown">{out}</div>;
}
