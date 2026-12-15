"use client";
import { canonicalAppOrigin } from "@/lib/app-origin";

import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabaseClient";
import styles from "./Settings.module.css";

export function PasswordResetButton({ email }: { email: string | null }) {
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const handlePasswordReset = async () => {
    if (!email) return;

    setLoading(true);
    await supabaseBrowser.auth.resetPasswordForEmail(email, {
      redirectTo: `${canonicalAppOrigin(window.location.origin)}/auth/callback?next=%2Fauth%2Fupdate-password`,
    });
    setLoading(false);
    setSent(true);
  };

  return (
    <button
      type="button"
      aria-busy={loading}
      onClick={handlePasswordReset}
      disabled={loading || sent || !email}
      className={styles.primaryButton}
    >
      {sent ? "E-Mail gesendet" : loading ? "Wird gesendet …" : "Passwortlink senden"}
    </button>
  );
}
