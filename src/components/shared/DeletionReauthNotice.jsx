import { useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { errorText } from "../../services/profileIdentity.api";

export default function DeletionReauthNotice() {
  const { user, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const google = String(user?.auth_provider || "").toLowerCase() === "google";
  const reauthenticate = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await signOut();
      window.location.assign("/signin");
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <div
      role="status"
      style={{
        display: "grid",
        gap: 10,
        padding: 12,
        borderRadius: 12,
        background: "#f3ede1",
        color: "#10372a",
      }}
    >
      <strong>Sign in again to continue</strong>
      <p style={{ margin: 0 }}>
        For your security, use{" "}
        {google
          ? "the same Google account"
          : "your registered email and password"}{" "}
        to sign in again. Then return here and confirm the deletion action. No
        deletion has been submitted by this failed attempt.
      </p>
      {error && <p role="alert">{error}</p>}
      <button
        type="button"
        className="dp-secondary-button bb-admin-btn bb-admin-btn-light"
        disabled={busy}
        onClick={reauthenticate}
      >
        {busy ? "Signing out…" : "Sign in again"}
      </button>
    </div>
  );
}
