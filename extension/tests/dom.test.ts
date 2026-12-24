// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { readableText, selectionText, sensitivePage } from "../src/extract";
import { grabFrame, trackLines } from "../src/content/video";

const prose = "Gradient descent moves the parameters a little against the slope, step by step, until the loss stops falling. ".repeat(3);

function page(body: string) {
  document.body.innerHTML = body;
  return document;
}

describe("readable text", () => {
  it("finds the article and leaves out menus, comments and hidden things", () => {
    const text = readableText(page(`
      <nav><p>Home, pricing, about us and a long list of other places to go</p></nav>
      <div class="sidebar"><p>Sidebar chatter that goes on and on, with commas, and more</p></div>
      <article><h1>Optimisers</h1><p>${prose}</p><pre>w -= lr * g</pre><p>${prose}</p>
        <p style="display:none">secret hidden line</p></article>
      <div class="comments"><p>first! great post, really, truly, thanks a lot</p></div>`));
    expect(text).toContain("Optimisers");
    expect(text).toContain("w -= lr * g");
    for (const no of ["pricing", "Sidebar", "first!", "secret"]) expect(text).not.toContain(no);
  });
  it("never includes anything typed or held in a form field", () => {
    const text = readableText(page(`<form><p>${prose}</p>
      <input value="hunter2"><textarea>my private draft</textarea>
      <select><option>chosen-option</option></select>
      <div contenteditable="true">half written message</div>
      <div role="textbox">typed in a custom box</div><p>${prose}</p></form>`));
    expect(text).toContain("Gradient");
    for (const no of ["hunter2", "private draft", "chosen-option", "half written", "custom box"]) expect(text).not.toContain(no);
  });
  it("takes a selection, but not one inside a typing box", () => {
    page(`<p id="a">chosen words</p><div contenteditable="true" id="b">typed words</div>`);
    const select = (id: string) => {
      const r = document.createRange();
      r.selectNodeContents(document.getElementById(id)!);
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(r);
    };
    select("a");
    expect(selectionText(document)).toBe("chosen words");
    select("b");
    expect(selectionText(document)).toBe("");
  });
  it("spots password and card pages", () => {
    const seen = () => true;
    expect(sensitivePage(page(`<input type="password">`), seen)).toBe(true);
    expect(sensitivePage(page(`<input autocomplete="cc-number">`), seen)).toBe(true);
    expect(sensitivePage(page(`<input name="card_number">`), seen)).toBe(true);
    expect(sensitivePage(page(`<input type="password">`), () => false)).toBe(false);
    expect(sensitivePage(page(`<input type="search" name="q">`), seen)).toBe(false);
  });
});

describe("video", () => {
  it("loads a disabled caption track and puts its mode back", async () => {
    const track = {
      kind: "captions", language: "en", mode: "disabled",
      get cues() {
        return this.mode === "disabled" ? null : [
          { startTime: 1, endTime: 2, text: "near" }, { startTime: 500, endTime: 501, text: "far" },
        ];
      },
    };
    const lines = await trackLines({ textTracks: [track] } as any, 3);
    expect(lines.map((l) => l.text)).toEqual(["near"]);
    expect(track.mode).toBe("disabled");
  });
  it("never pictures protected playback", () => {
    expect(grabFrame({ mediaKeys: {}, videoWidth: 640 } as any)).toEqual({ frameState: "protected" });
  });
});
