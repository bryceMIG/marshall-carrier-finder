import "./globals.css";
import { APP_NAME, STRINGS } from "../lib/copy.mjs";
import { currentViewer } from "../lib/auth.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata = {
  title: APP_NAME,
  description: STRINGS.subtitle,
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }) {
  const viewer = await currentViewer();
  const admin = viewer.role === "admin";
  return (
    <html lang="en">
      <body>
        <header>
          <h1><a href="/">{APP_NAME}</a></h1>
          <p>{STRINGS.subtitle}</p>
          <nav>
            <a href="/">{STRINGS.find}</a>
            <a href="/ask">{STRINGS.ask}</a>
            {admin ? <a href="/carriers">{STRINGS.carriers}</a> : null}
            {admin ? <a href="/grid">{STRINGS.grid}</a> : null}
            <a href="/admin">{STRINGS.admin}</a>
            {admin ? (
              <form action="/api/auth/sign-out" method="post">
                <button className="nav-out" type="submit">{STRINGS.signOut}</button>
              </form>
            ) : null}
          </nav>
        </header>
        {admin ? <p className="banner">{STRINGS.signedIn} {viewer.name}.</p> : null}
        <main>{children}</main>
        <footer>{STRINGS.footer}</footer>
      </body>
    </html>
  );
}
