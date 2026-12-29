"use client";
import { useState, useEffect, type FormEvent } from "react";
import { roles, agents } from "../../lib/roster";
type Row = {dueAt:string;publicationId?:string;
  id: string;
  kind: string;
  name: string;
  status: string;
  text: string;
  sku?: string;
  price?: string;
  stock?: string;
  createdAt: string;
  detail?: {
    sources: { title: string; quote: string }[];
    route: { agent: keyof typeof roles; tool: string }[];
  };
};
const fields = [
  "Company name",
  "Industry",
  "Business description",
  "Target customers",
  "Website type",
  "Brand colors",
  "Logo URL",
  "Required pages",
  "Products and services",
  "Required features",
  "Visual style",
  "Language",
  "Contact information",
  "SEO requirements",
];
const builders = {
  "lovable.dev": "interactive MVP",
  "bolt.new": "full-stack prototype",
  "v0.dev": "React interfaces",
  "replit.com": "custom backend",
  "www.framer.com": "landing page",
  "webflow.com": "CMS site",
  "www.wix.com": "small business store",
};
const views: Record<string, string[]> = {
  "Products & Inventory": ["catalog", "batch", "supplier"],
  Employees: ["employee", "department"],
  Orders: ["order", "quote", "invoice"],
  "Website Studio": ["website"],
  "Social Media Studio": ["post", "campaign", "report"],
  "Research & Growth": ["report"],
  "Command Center": ["report"],
  Approvals: ["batch", "employee", "invoice", "post"],
};
function download(text: string, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export function Business({ view }: { view: string }) {
  const [rows, set] = useState<Row[]>([]),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [text, edit] = useState(""),
    [audio, play] = useState(""),
    [voice, enable] = useState(false),
    [notice, say] = useState("");
  useEffect(
    () => () => {
      if (audio) URL.revokeObjectURL(audio);
    },
    [audio],
  );
  async function request(body?: object) {
    wait(true);
    fail("");
    say("");
    try {
      const res = await fetch("/api/business", {
        method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.headers.get("content-type")?.startsWith("audio")) {
        play(URL.createObjectURL(await res.blob()));
        return;
      }
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      if (body) {
        await request();
        say("Saved to workspace.");
      } else {
        set(data.rows);
        enable(data.voice);
      }
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void request();
  }, []);
  const form =
    (fn: (f: Record<string, string>) => object | void) =>
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const body = fn(
        Object.fromEntries(new FormData(e.currentTarget)) as Record<
          string,
          string
        >,
      );
      if (body) void request({ ...body, key: crypto.randomUUID() });
    };
  const list = rows.filter(
    (r) =>
      views[view].includes(r.kind) &&
      (view !== "Approvals" || r.status === "pending"),
  );
  const website = view === "Website Studio",
    social = view === "Social Media Studio";
  return (
    <section
      className="panel beta-workspace rm-studio"
      style={{ overflowWrap: "anywhere" }}
    >
      <h2>
        {view === "Command Center"
          ? "Ask the Manager for a report"
          : view === "Approvals"
            ? "Business review queue"
            : view}
      </h2>
      <small>Owner and admin workspace · Latest 500 records · USD</small>
      {view === "Products & Inventory" && (
        <form onSubmit={form((f) => ({ action: "import", data: f.data }))}>
          <label>
            Product CSV or JSON · up to 100 rows
            <input
              type="file"
              accept=".csv,.json"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f && f.size <= 100000) edit(await f.text());
                else fail("Choose a file under 100 KB.");
              }}
            />
          </label>
          <textarea
            name="data"
            value={text}
            required
            placeholder="sku,name,price,stock"
            onChange={(e) => edit(e.target.value)}
          />
          <button className="primary" disabled={busy}>
            Preview import
          </button>
        </form>
      )}
      {view === "Orders" && (
        <form
          className="rm-builder"
          onSubmit={form((f) => ({
            action: "sale",
            id: f.id,
            email: f.email,
            quantity: +f.quantity,
            quote: f.mode === "Quote",
          }))}
        >
          <label>
            Product
            <select name="id" required>
              {rows
                .filter((r) => r.sku && r.kind === "catalog")
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} · ${r.price} · {r.stock} left
                  </option>
                ))}
            </select>
          </label>
          <label>
            Customer
            <input type="email" required name="email" />
          </label>
          <label>
            Quantity
            <input name="quantity" type="number" required min="1" />
          </label>
          <label>
            Document
            <select name="mode">
              <option>Quote</option>
              <option>Order</option>
            </select>
          </label>
          <button className="primary" disabled={busy}>
            Create sales record
          </button>
        </form>
      )}
      {views[view].includes("report") && (
        <form
          onSubmit={form((f) => ({
            action: "report",
            question: f.question,
            agent: social
              ? "marketing"
              : view === "Research & Growth"
                ? "receptionist"
                : "manager",
          }))}
        >
          <label>
            Objective · Uses workspace data and indexed documents. Research requires Tavily. Public posts need separate approval and scheduling.
            <textarea
              name="question"
              required
              maxLength={1500}
              placeholder={
                social
                  ? "Draft an Instagram caption with hashtags"
                  : "Review open tasks and recommend priorities"
              }
            />
          </label>
          <button className="primary" disabled={busy}>
            Generate written report
          </button>
        </form>
      )}
      {website && (
        <>
          <form
            className="rm-builder"
            onSubmit={form((f) => {
              edit(
                "Build a " +
                  f["Website type"] +
                  " to reach " +
                  f["Target customers"] +
                  ".\n" +
                  Object.entries(f)
                    .map(([k, v]) => k + " — " + (v || "Confirm with owner"))
                    .join("\n") +
                  "\nPlan page hierarchy, navigation and conversion goals. Write page-specific copy using supplied facts. Use responsive layouts, keyboard access, accessible contrast and descriptive alt text. Include form validation, secure server secrets, least privilege and a database schema if persistence is needed. Add metadata, sitemap and structured data. Test mobile and desktop. Document environment configuration, HTTPS deployment and rollback.",
              );
              say(
                /shop|store/i.test(f["Website type"])
                  ? "Consider Wix for a small store."
                  : /app/i.test(f["Website type"])
                    ? "Consider Bolt for a full-stack app."
                    : "Consider Framer for a marketing site.",
              );
            })}
          >
            {fields.map((s, i) => (
              <label key={s}>
                {s}
                <input name={s} required={i < 5} />
              </label>
            ))}
            <button className="secondary">
              {text ? "Regenerate Prompt" : "Generate Prompt"}
            </button>
          </form>
          {Object.entries(builders).map(([url, desc]) => (
            <p key={url}>
              <a
                className="rm-link"
                href={"https://" + url}
                target="_blank"
                rel="noreferrer"
              >
                {url}
              </a>{" "}
              · {desc}
            </p>
          ))}
        </>
      )}
      {view !== "Approvals" &&
        views[view].some((k) =>
          ["supplier", "employee", "invoice", "website", "post"].includes(k),
        ) && (
          <form onSubmit={form((f) => ({ action: "save", ...f }))}>
            <label>
              Record
              <select name="kind">
                {views[view]
                  .filter(
                    (k) =>
                      ![
                        "catalog",
                        "batch",
                        "report",
                        "order",
                        "quote",
                      ].includes(k),
                  )
                  .map((k) => (
                    <option key={k}>{k}</option>
                  ))}
              </select>
            </label>
            <label>
              Name or reference
              <input required name="name" />
            </label>
            <label>
              {website ? "Edit Prompt" : "Details"}
              <textarea
                value={view === "Products & Inventory" ? undefined : text}
                onChange={(e) => {
                  if (view !== "Products & Inventory") edit(e.target.value);
                }}
                required
                name="text"
              />
            </label>
            <button className="primary" disabled={busy}>
              {website ? "Save Project" : "Save record"}
            </button>{" "}
            {website && (
              <>
                <button
                  type="button"
                  className="secondary"
                  onClick={() =>
                    navigator.clipboard
                      .writeText(text)
                      .then(() => say("Copied"))
                      .catch(() => fail("Copy unavailable"))
                  }
                >
                  Copy Prompt
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => download(text, "prompt.txt")}
                >
                  Download Prompt
                </button>
              </>
            )}
          </form>
        )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <p role="status">{busy ? "Processing…" : notice}</p>
      {audio && (
        <div>
          <audio controls autoPlay src={audio} style={{ maxWidth: "100%" }} />
          <a download="report.mp3" href={audio}>
            Download Audio
          </a>
        </div>
      )}
      <button
        className="secondary"
        onClick={() => download(JSON.stringify(list, null, 2), "records.json")}
      >
        Export JSON
      </button>
      {!list.length && <p>No saved records in this view.</p>}
      {list.map((r) => (
        <article
          key={r.id}
          style={{ borderTop: "1px solid var(--border)", padding: "16px 0" }}
        >
          <small>
            {r.kind} · {r.status} · {new Date(r.createdAt).toLocaleString()}
          </small>
          <h3>{r.name}</h3>
          <p style={{ whiteSpace: "pre-wrap" }}>
            {r.kind === "catalog"
              ? r.sku + " · $" + r.price + " · " + r.stock + " units"
              : r.text}
          </p>
          {r.status === "pending" &&
            [false, true].map((reject) => (
              <button
                key={String(reject)}
                className="secondary"
                disabled={busy}
                onClick={() => request({ action: "approve", id: r.id, reject })}
              >
                {reject
                  ? "Reject"
                  : r.kind === "batch"
                    ? "Approve import"
                    : "Approve internally"}
              </button>
            ))}
          {social&&r.kind==='post'&&r.status==='approved'&&<form className="rm-builder" onSubmit={form(f=>confirm('Authorize public publication to '+f.platform+' account '+f.account+'?')?{action:'schedule',id:r.id,account:f.account,platform:f.platform,image:f.image,date:new Date(f.date).toISOString()}:undefined)}><label>Platform<select name="platform"><option>facebook</option><option>x</option><option>linkedin</option><option value="igpost">Instagram</option></select></label><label>Instagram JPEG URL<input type="url" name="image"/></label><label>Connected account ID<input required name="account"/></label><label>Publish time (local)<input required type="datetime-local" name="date"/></label><button disabled={busy} className="primary">Schedule public post</button></form>}
 {r.status==='scheduled'&&<p>Scheduled {new Date(r.dueAt).toLocaleString()} · requires cron</p>}
 {r.publicationId&&<p>Publication ID {r.publicationId}</p>}
 {(website || social) && (
            <button className="secondary" onClick={() => edit(r.text)}>
              Use in editor
            </button>
          )}
          {r.detail && (
            <>
              <small>
                {r.detail.route
                  .map((t) => roles[t.agent].name + " / " + t.tool)
                  .join(" → ")}
              </small>
              {r.detail.sources.map((s, i) => (
                <details key={i}>
                  <summary>{s.title}</summary>
                  {s.quote}
                </details>
              ))}
              {voice ? (
                <form
                  className="beta-actions"
                  onSubmit={form((f) => ({ action: "audio", id: r.id, ...f }))}
                >
                  <select aria-label="Narrator" name="voice">
                    {agents.map((a) => (
                      <option value={a} key={a}>
                        {roles[a].name}
                      </option>
                    ))}
                  </select>
                  <select aria-label="Speech language" name="language">
                    {["en", "fa", "es", "fr", "ar"].map((l) => (
                      <option key={l}>{l}</option>
                    ))}
                  </select>
                  <button className="secondary" disabled={busy}>
                    Listen to Report
                  </button>
                </form>
              ) : (
                <small> Narration needs live mode and ElevenLabs.</small>
              )}
            </>
          )}
        </article>
      ))}
    </section>
  );
}
