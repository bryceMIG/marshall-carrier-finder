import { STRINGS } from "../lib/copy.mjs";
import { safeReturn, signInHref, switchAccountHref } from "../lib/gate.mjs";

export default function StaffNotice({ gate, returnTo }) {
  const back = safeReturn(returnTo);
  const wrong = gate?.reason === "allow";
  return (
    <main className="staff">
      <h1>{STRINGS.staffTitle}</h1>
      <p>{STRINGS.staffBody}</p>
      {wrong && gate.email ? (
        <>
          <p>{STRINGS.staffAs} <strong>{gate.email}</strong>.</p>
          <p>{STRINGS.staffDenied}</p>
        </>
      ) : null}
      {wrong && !gate.email ? <p>{STRINGS.staffNoEmail}</p> : null}
      {wrong ? (
        <form method="post" action={switchAccountHref(back)}>
          <button type="submit">{STRINGS.staffSwitch}</button>
        </form>
      ) : (
        <p><a className="big" href={signInHref(back)}>{STRINGS.staffSignIn}</a></p>
      )}
    </main>
  );
}
