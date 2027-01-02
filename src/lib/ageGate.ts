"use client";

import { useEffect, useState } from "react";

const STORAGE_KEY = "nomohoes-age-verified";

// One 18+ answer for the whole site, whichever door the visitor came in by.
export function useAgeVerified() {
  const [verified, setVerified] = useState(true);

  useEffect(() => {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    // Syncing one-time from sessionStorage, which isn't readable during SSR.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVerified(stored === "true");
  }, []);

  const confirm = () => {
    sessionStorage.setItem(STORAGE_KEY, "true");
    setVerified(true);
  };

  return { verified, confirm };
}
