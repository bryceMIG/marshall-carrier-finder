import "./globals.css";
import { headers } from "next/headers";
import { APP_NAME, STRINGS } from "../lib/copy.mjs";
import { currentGate } from "../lib/auth.mjs";
import { safeReturn } from "../lib/gate.mjs";
import StaffNotice from "../components/StaffNotice.js";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata = {
  title: APP_NAME,
  description: STRINGS.subtitle,
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }) {
  const gate = await currentGate();
  if (!gate.ok) {
    const headerBag = await headers();
    return (
      <html lang="en">
        <body>
          <StaffNotice gate={gate} returnTo={safeReturn(headerBag.get("x-return-path") || "/")} />
        </body>
      </html>
    );
  }
  const viewer = gate.viewer;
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
