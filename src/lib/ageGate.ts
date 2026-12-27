"use client";

import { useEffect, useState } from "react";

// Adult self-attestation is held in a short-lived HTTP-only cookie.
// Creator identity and age require separate owner review of ID.
export function useAgeVerified() {
  const [verified, setVerified] = useState(true);

  useEffect(() => {
    fetch("/api/age").then((r) => r.json()).then((data) => setVerified(data.verified === true))
      .catch(() => setVerified(false));
  }, []);

  const confirm = async () => {
    const response = await fetch("/api/age", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ adult: true }) });
    if (response.ok) { setVerified(true); window.location.reload(); }
  };

  return { verified, confirm };
}
