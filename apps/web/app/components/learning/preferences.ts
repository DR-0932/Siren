import { create } from "zustand";

type Preferences = {
  expanded: boolean;
  setExpanded: (expanded: boolean) => void;
};

// Read only the explicit opt-in value. Older browsers may block cookie access.
function initialPreference() {
  try {
    return (
      typeof document !== "undefined" &&
      document.cookie.split("; ").includes("siren_resources_open=1")
    );
  } catch {
    return false;
  }
}

// Share the display setting across reviews without persisting any skill names.
export const useResourcePreferences = create<Preferences>((set) => ({
  expanded: initialPreference(),
  setExpanded(expanded) {
    set({ expanded });
    try {
      const secure = location.protocol === "https:" ? "; Secure" : "";
      document.cookie = `siren_resources_open=${Number(expanded)}; Path=/workspace; Max-Age=2592000; SameSite=Lax${secure}`;
    } catch {
      // The in-memory preference remains usable when cookies are blocked.
    }
  },
}));
