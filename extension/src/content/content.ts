/** Injected on demand, and registered on switched-on sites. Never talks to the network. */
import { api } from "../api";
import { collectWeb, pageInfo, playerFrames } from "./page";
import { startReading, stopReading } from "./reading";
import { hideToast, toast } from "./toast";
import { collectVideo, probe, unwatch, watch } from "./video";

const g = globalThis as any;
if (!g.__peira) {
  g.__peira = { probe, collectVideo, pageInfo, collectWeb, playerFrames, toast, hideToast };

  const sync = async () => {
    const site = await api.runtime.sendMessage({ type: "site" }).catch(() => null);
    if (site?.on) {
      watch();
      if (window === window.top) startReading();
    }
  };
  api.runtime.onMessage.addListener((msg: any) => {
    if (msg?.type === "site-changed") {
      if (msg.on) void sync();
      else { stopReading(); unwatch(); }
    }
  });
  void sync();
}
