import { Folio } from "../components/folio";

// Resolve the private draft only in the authenticated browser tab.
export default function WorkspacePage() {
  return <Folio workspace />;
}
