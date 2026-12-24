import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import { LabProvider } from "./lib/store";
import { Shell } from "./components/Shell";
import { Empty, Quiet } from "./components/ui";
import { Home } from "./screens/Home";
import { TrailScreen } from "./screens/Trail";
import { Tray } from "./screens/Tray";
import { Library } from "./screens/Library";
import { Benches } from "./screens/Benches";
import { Settings } from "./screens/Settings";
import { SearchPage } from "./screens/SearchPage";

// The reader and the bench carry the heavy libraries, so they load when first opened.
const Reader = lazy(() => import("./screens/Reader").then((m) => ({ default: m.Reader })));
const Bench = lazy(() => import("./screens/Bench").then((m) => ({ default: m.BenchScreen })));

export function App() {
  return (
    <LabProvider>
      <Shell>
        <Suspense fallback={<Quiet />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/t/:slug" element={<TrailScreen />} />
            <Route path="/read/:doc" element={<Reader />} />
            <Route path="/tray" element={<Tray />} />
            <Route path="/library" element={<Library />} />
            <Route path="/benches" element={<Benches />} />
            <Route path="/b/:slug" element={<Bench />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="*" element={<Empty title="There is nothing here">The address does not match any part of the Lab.</Empty>} />
          </Routes>
        </Suspense>
      </Shell>
    </LabProvider>
  );
}
