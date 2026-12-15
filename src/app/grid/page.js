import { notFound } from "next/navigation";
import { STRINGS } from "../../lib/copy.mjs";
import { currentViewer } from "../../lib/auth.mjs";
import { gridModel } from "../../lib/engine.mjs";

export const dynamic = "force-dynamic";

export default async function GridPage() {
  const viewer = await currentViewer();
  if (viewer.role !== "admin") notFound();
  const model = await gridModel();
  return (
    <>
      <h2>{STRINGS.grid}</h2>
      <p className="help">Yes means a checked rule says they take it. No means they do not. Check means there is a limit. A blank box means the guide does not say.</p>
      <div className="grid-wrap">
        <table>
          <thead>
            <tr>
              <th>Company</th>
              {model.lines.map((line) => <th key={line}>{line}</th>)}
            </tr>
          </thead>
          <tbody>
            {model.carriers.map((carrier) => (
              <tr key={carrier.id}>
                <td><a href={`/carriers/${carrier.id}`}>{carrier.name}</a></td>
                {model.lines.map((line) => {
                  const cell = model.cells[carrier.id]?.[line];
                  return <td key={line}>{cell ? cell.mark : ""}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
