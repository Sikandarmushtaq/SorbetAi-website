import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { authApi, authErrorMessage } from "../../services/auth.api";
import {
  setTeamChallenge,
  getTeamChallenge,
  clearTeamChallenge,
  completeTeamActivation,
} from "../../services/teamActivation";
import {
  Field,
  Header,
  Panel,
  ErrorText,
  useMutation,
} from "../../components/dashboard/campaigns/ReleaseUI";
export default function TeamActivationPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [verification, setVerification] = useState(params.get("token") || ""),
    [email, setEmail] = useState(""),
    [temporary, setTemporary] = useState(""),
    [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState(""),
    [token, setToken] = useState(getTeamChallenge);
  const mut = useMutation();
  async function submit(e) {
    e.preventDefault();
    if (!verification.trim() || password !== confirm) {
      mut.setError(
        "Provide the email verification token and matching new passwords.",
      );
      return;
    }
    mut.run(
      async () => {
        let active = getTeamChallenge();
        if (!active) {
          try {
            await authApi.signIn(email.trim(), temporary);
            throw new Error(
              "This account does not require activation. Sign in normally.",
            );
          } catch (err) {
            if (
              err.code !== "AUTH_403_TEAM_ACTIVATION_REQUIRED" ||
              !err.data?.activation_token
            )
              throw err;
            setTeamChallenge(err.data);
            active = getTeamChallenge();
            setToken(active);
            setTemporary("");
          }
        }
        try {
          await completeTeamActivation(active, {
            new_password: password,
            verification_token: verification.trim(),
          });
        } catch (e) {
          if (e.status === 410 || e.code === "ACTIVATION_EXPIRED") {
            clearTeamChallenge();
            setToken(null);
          }
          if (e.code === "ORGANIZATION_MEMBER_ELSEWHERE") {
            throw new Error(authErrorMessage(e));
          }
          throw e;
        }
      },
      () => {
        clearTeamChallenge();
        setPassword("");
        setConfirm("");
        navigate("/signin", { replace: true });
      },
      { success: "Team account activated" },
    );
  }
  return (
    <main className="cr-shell">
      <div className="cr-page" style={{ maxWidth: 600 }}>
        <Header
          title="Activate your team account"
          description="Verify your email and replace your temporary password."
        />
        <Panel>
          <ErrorText value={mut.error} />
          <form className="cr-page" onSubmit={submit}>
            {!token && (
              <>
                <Field label="Email">
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </Field>
                <Field label="Temporary password">
                  <input
                    required
                    type="password"
                    autoComplete="current-password"
                    value={temporary}
                    onChange={(e) => setTemporary(e.target.value)}
                  />
                </Field>
              </>
            )}
            <Field label="Verification token from your activation email">
              <input
                required
                maxLength={200}
                value={verification}
                onChange={(e) => setVerification(e.target.value)}
              />
            </Field>
            <Field label="New password">
              <input
                required
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <Field label="Confirm password">
              <input
                required
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </Field>
            <button
              className="cr-button cr-primary"
              type="submit"
              disabled={mut.busy}
            >
              Activate account
            </button>
            <Link to="/signin" onClick={clearTeamChallenge}>
              Back to sign in
            </Link>
          </form>
        </Panel>
      </div>
    </main>
  );
}
