import { describe, expect, it } from "vitest";
import { CaptionBuffer, stampSeconds, windowLines } from "../src/captions";
import { chooseVideo } from "../src/choose";
import { originPattern, siteIsOn, toggled } from "../src/sites";
import type { Probe } from "../src/types";
import { clock, urlAtTime, youtubeId } from "../src/url";

describe("caption windowing", () => {
  const lines = [0, 30, 60, 100, 144, 146].map((s) => ({ start: s, end: s + 2, text: `at ${s}` }));
  it("keeps 45 seconds either side", () => {
    expect(windowLines(lines, 100)).toEqual(["at 60", "at 100", "at 144"]);
  });
  it("strips tags and merges rolling captions", () => {
    expect(windowLines([
      { start: 1, end: 2, text: "<c>the</c>" }, { start: 2, end: 3, text: "the gradient" },
      { start: 3, end: 4, text: "the gradient" }, { start: 5, end: 6, text: "gradient" },
    ], 3)).toEqual(["the gradient"]);
  });
  it("buffers each line once and lets it grow", () => {
    const b = new CaptionBuffer();
    b.add(1, "we take"); b.add(1.5, "we take the"); b.add(2, "we take the"); b.add(5, "next");
    expect(b.all()).toEqual([{ start: 1, end: 2, text: "we take the" }, { start: 5, end: 5, text: "next" }]);
  });
  it("reads transcript stamps", () => {
    expect(stampSeconds("1:02:03")).toBe(3723);
    expect(stampSeconds(" 4:05 ")).toBe(245);
    expect(stampSeconds("intro")).toBeNull();
  });
});

describe("choosing the main video", () => {
  const p = (o: Partial<Probe>): Probe => ({
    url: "", hasVideo: true, playing: false, muted: false, decorative: false,
    visibleArea: 640 * 360, viewportArea: 1280 * 720, time: 0, ...o,
  });
  it("prefers the playing one over a slightly larger still one", () => {
    const a = p({ visibleArea: 800 * 450, time: 3 }), b = p({ playing: true, time: 3 });
    expect(chooseVideo([a, b])).toBe(b);
  });
  it("does not prefer a looping background clip", () => {
    const bg = p({ visibleArea: 1280 * 720, playing: true, muted: true, decorative: true });
    const lecture = p({ time: 60 });
    expect(chooseVideo([bg, lecture])).toBe(lecture);
  });
  it("ignores a small video nobody started, and tiny ones", () => {
    expect(chooseVideo([p({ visibleArea: 300 * 170 })])).toBeNull();
    expect(chooseVideo([p({ visibleArea: 100 * 50, playing: true, muted: true })])).toBeNull();
  });
  it("still finds a lecture heard while scrolled away", () => {
    const v = p({ visibleArea: 0, playing: true, time: 10 });
    expect(chooseVideo([v])).toBe(v);
  });
});

describe("a link to the moment", () => {
  it("writes canonical YouTube links", () => {
    for (const u of [
      "https://www.youtube.com/watch?v=abcDEF12345&t=3s&list=x", "https://youtu.be/abcDEF12345?si=zz",
      "https://www.youtube-nocookie.com/embed/abcDEF12345?rel=0",
    ]) expect(urlAtTime(u, 872.6)).toBe("https://www.youtube.com/watch?v=abcDEF12345&t=872s");
    expect(youtubeId("https://www.youtube.com/embed/videoseries?list=1")).toBeNull();
  });
  it("uses each site's own form, and leaves others alone", () => {
    expect(urlAtTime("https://vimeo.com/123456789", 5)).toBe("https://vimeo.com/123456789#t=5s");
    expect(urlAtTime("https://www.udemy.com/course/x/learn/lecture/9?utm_source=a", 61))
      .toBe("https://www.udemy.com/course/x/learn/lecture/9?start=61");
    expect(urlAtTime("https://example.org/l?id=2&utm_medium=x", 9)).toBe("https://example.org/l?id=2");
  });
  it("shows time as a clock", () => {
    expect(clock(872)).toBe("14:32");
    expect(clock(3723)).toBe("1:02:03");
  });
});

describe("site gating", () => {
  it("is off everywhere until switched on, and exact about the host", () => {
    expect(siteIsOn("https://docs.pytorch.org/a", [])).toBe(false);
    const on = toggled([], "docs.pytorch.org", true);
    expect(siteIsOn("https://docs.pytorch.org/a?b", on)).toBe(true);
    expect(siteIsOn("https://pytorch.org/", on)).toBe(false);
    expect(siteIsOn("https://docs.pytorch.org.evil.test/", on)).toBe(false);
    expect(siteIsOn("chrome://extensions", on)).toBe(false);
    expect(toggled(on, "docs.pytorch.org", false)).toEqual([]);
    expect(originPattern("a.b")).toBe("*://a.b/*");
  });
});
