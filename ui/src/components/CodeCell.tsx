import { useEffect, useRef } from "react";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap, lineNumbers, drawSelection, highlightActiveLine } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, HighlightStyle, indentOnInput, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { python } from "@codemirror/lang-python";
import { tags as t } from "@lezer/highlight";
import type { RunOutput } from "../types";

const colours = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword], color: "var(--amber)" },
  { tag: [t.string, t.special(t.string)], color: "var(--code-string)" },
  { tag: [t.number, t.bool, t.null], color: "var(--code-number)" },
  { tag: t.comment, color: "var(--quiet)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.definition(t.variableName), t.className], color: "var(--code-name)" },
]);

interface Props {
  source: string;
  output: RunOutput;
  onChange: (source: string) => void;
  onRun: () => void;
}

export function CodeCell({ source, output, onChange, onRun }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const handlers = useRef({ onChange, onRun });
  handlers.current = { onChange, onRun };

  useEffect(() => {
    view.current = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: source,
        extensions: [
          Prec.highest(keymap.of([
            { key: "Shift-Enter", run: () => (handlers.current.onRun(), true) },
            // Escape leaves the editor, so Tab never traps the keyboard.
            { key: "Escape", run: (v) => (v.contentDOM.closest<HTMLElement>(".node")?.focus(), true) },
          ])),
          lineNumbers(), history(), drawSelection(), indentOnInput(), bracketMatching(), highlightActiveLine(),
          indentUnit.of("    "), python(), syntaxHighlighting(colours),
          keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
          EditorView.contentAttributes.of({ "aria-label": "Python code. Shift Enter runs it, Escape leaves the editor." }),
          EditorView.updateListener.of((u) => u.docChanged && handlers.current.onChange(u.state.doc.toString())),
        ],
      }),
    });
    return () => view.current?.destroy();
    // The editor owns the text after mounting; a restore remounts it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const some = output.stream || output.result || output.error || output.images?.length;
  return (
    <div className="cell">
      <div className="cell-editor" ref={host} />
      <div className="cell-bar">
        <button className="button small" onClick={onRun} disabled={output.running}>{output.running ? "Running" : "Run"}</button>
        <span className="quiet">Shift Enter</span>
      </div>
      {(some || output.running) && (
        <div className="cell-output" aria-live="polite" tabIndex={0}>
          {output.stream && <pre>{output.stream}</pre>}
          {output.result && <pre>{output.result}</pre>}
          {output.images?.map((src, i) => <img key={i} src={src} alt={`Figure ${i + 1} from this cell`} />)}
          {output.error && <pre className="error">{output.error.replace(/\u001b\[[0-9;]*m/g, "")}</pre>}
        </div>
      )}
    </div>
  );
}
