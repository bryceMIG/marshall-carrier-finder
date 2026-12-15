import { guardRead } from "../../../../lib/http.mjs";
import { exportTable, toCsv } from "../../../../lib/mutations.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request) {
  const gate = await guardRead(request);
  if (gate.response) return gate.response;
  if (gate.viewer.role !== "admin") {
    return new Response("This page is for office admins.", { status: 403, headers: { "cache-control": "private, no-store" } });
  }
  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") === "carriers" ? "carriers" : "rules";
  const format = url.searchParams.get("format") === "json" ? "json" : "csv";
  const rows = await exportTable(kind);
  if (format === "json") {
    return new Response(JSON.stringify(rows, null, 2), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="${kind}.json"`,
        "cache-control": "private, no-store",
      },
    });
  }
  return new Response(toCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${kind}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
