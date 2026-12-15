import { STRINGS } from "../lib/copy.mjs";

const NOTES = {
  bad: STRINGS.adminBad,
  name: STRINGS.adminNameBad,
  lock: STRINGS.adminLock,
  setup: STRINGS.adminSetup,
};

export default function AdminLogin({ error }) {
  return (
    <form className="stack staff" action="/api/auth/admin" method="post">
      <h2>{STRINGS.adminTitle}</h2>
      {NOTES[error] ? <p>{NOTES[error]}</p> : null}
      <label>
        {STRINGS.adminName}
        <span className="help">{STRINGS.adminNameHelp}</span>
        <input name="name" autoComplete="name" />
      </label>
      <label>
        {STRINGS.adminPassword}
        <input name="password" type="password" autoComplete="current-password" />
      </label>
      <button type="submit">{STRINGS.adminEnter}</button>
    </form>
  );
}
