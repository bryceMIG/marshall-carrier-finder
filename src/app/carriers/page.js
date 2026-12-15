import { notFound } from "next/navigation";
import { STRINGS } from "../../lib/copy.mjs";
import { currentViewer } from "../../lib/auth.mjs";
import { listCarriers } from "../../lib/engine.mjs";

export const dynamic = "force-dynamic";

export default async function CarriersPage({ searchParams }) {
  const viewer = await currentViewer();
  if (viewer.role !== "admin") notFound();
  const sp = await searchParams;
  const q = String(Array.isArray(sp.q) ? sp.q[0] : sp.q || "").trim().toLowerCase();
  const all = await listCarriers({ includeInactive: true });
  const shown = all.filter((c) => !q || c.name.toLowerCase().includes(q) || (c.type || "").toLowerCase().includes(q));
  return (
    <>
      <h2>{STRINGS.carriers}</h2>
      <form className="stack" method="get">
        <label>
          Find a company
          <input name="q" defaultValue={q} />
        </label>
        <button type="submit">Look</button>
      </form>
      {!shown.length ? <p className="note">No company matches that name.</p> : null}
      <div className="admin-list">
        {shown.map((carrier) => (
          <article className="card" key={carrier.id}>
            <h3><a href={`/carriers/${carrier.id}`}>{carrier.name}</a></h3>
            <p>{typeWords(carrier.type)}</p>
            <p>{carrier.active === false ? STRINGS.hiddenCarrier : `${carrier.guides.length} guides. ${carrier.rules.filter((r) => r.status === "live").length} checked rules.`}</p>
          </article>
        ))}
      </div>
    </>
  );
}

function typeWords(type) {
  if (type === "NFIP") return "Government flood plan";
  if (type === "flood") return "Flood company";
  if (type === "E&S") return "Extra market company";
  if (type === "MGA-wholesaler") return "A middle company. We send the file to them.";
  return "A regular insurance company";
}
