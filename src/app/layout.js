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
  if (!viewer) {
    return (
      <html lang="en">
        <body>
          <main className="staff">
            <h1>{STRINGS.staffTitle}</h1>
            <p>{STRINGS.staffBody}</p>
          </main>
        </body>
      </html>
    );
  }
  return (
    <html lang="en">
      <body>
        <header>
          <h1><a href="/">{APP_NAME}</a></h1>
          <p>{STRINGS.subtitle}</p>
          <nav>
            <a href="/">{STRINGS.find}</a>
            <a href="/ask">{STRINGS.ask}</a>
            <a href="/carriers">{STRINGS.carriers}</a>
            <a href="/grid">{STRINGS.grid}</a>
            {viewer.role === "admin" ? <a href="/admin">{STRINGS.admin}</a> : null}
          </nav>
        </header>
        {viewer.simulated ? <p className="banner">{STRINGS.testBanner}</p> : null}
        <main>{children}</main>
        <footer>{STRINGS.footer}</footer>
      </body>
    </html>
  );
}
