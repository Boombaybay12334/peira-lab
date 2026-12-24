import { SearchBox } from "../components/Search";
import { useTitle } from "../lib/hooks";

export function SearchPage() {
  useTitle("Search");
  return (
    <div className="page">
      <h1>Search</h1>
      <SearchBox page />
    </div>
  );
}
