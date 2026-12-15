import { STRINGS } from "../lib/copy.mjs";
import { loginError, safeReturn, signInHref } from "../lib/gate.mjs";

export default function StaffNotice({ returnTo, ready }) {
  const back = safeReturn(returnTo);
  const error = loginError(back);
  const setup = !ready || error === "setup";
  const note = setup
    ? STRINGS.staffSetup
    : error === "domain"
      ? STRINGS.staffDenied
      : error === "unverified"
        ? STRINGS.staffUnverified
        : error === "retry"
          ? STRINGS.staffRetry
          : "";
  return (
    <main className="staff">
      <h1>{STRINGS.staffTitle}</h1>
      <p>{STRINGS.staffBody}</p>
      {note ? <p>{note}</p> : null}
      {setup ? null : (
        <p><a className="big" href={signInHref(back)}>{STRINGS.staffSignIn}</a></p>
      )}
    </main>
  );
}
