import { useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { OwnerShell } from "@/components/legz/OwnerShell";
import { ErrorState } from "@/components/legz/ErrorState";
import { useAuth } from "@/_core/hooks/useAuth";
import { can } from "@shared/roles";

const MODES = ["OFF", "DRAFT", "AUTO"] as const;
type Mode = (typeof MODES)[number];

/**
 * Admin Modules page: every extra (blog, customer service, outreach,
 * Twilio AI calls, design studio, suppliers) is a separate plug-in entity.
 * Toggle OFF/DRAFT/AUTO here; credentials are plugged in via hosting env
 * vars only — this page shows masked status (names + presence), never values.
 */
export default function Modules() {
  return <OwnerShell><ModulesBody /></OwnerShell>;
}

function ModulesBody() {
  const { user } = useAuth();
  const role = (user as any)?.role as string | undefined;
  // Role matrix (docs/ROLES.md): Owner toggles OFF/DRAFT + blog; AUTO and
  // credential details are Developer-only. Server enforces; UI must not
  // offer a button whose only outcome is an error toast.
  const canAuto = can(role, "modules.auto");
  const canCredentials = can(role, "modules.credentials");
  const utils = trpc.useUtils();
  const status = trpc.plugins.status.useQuery(undefined, { retry: false });
  const setMode = trpc.plugins.setMode.useMutation({
    onSuccess: () => { utils.plugins.status.invalidate(); utils.plugins.publicModules.invalidate(); toast.success("Module updated."); },
    onError: (e) => toast.error(e.message),
  });

  if (status.isLoading) return <div className="legz-page"><p className="legz-muted">Loading modules…</p></div>;
  if (status.error || !status.data) {
    return (
      <div className="legz-page">
        <h1 className="legz-display text-2xl">Modules &amp; plug-ins</h1>
        <div className="legz-card"><ErrorState title="Couldn't load modules" body={status.error?.data?.code === "FORBIDDEN" ? "Admin access required." : "The server didn't answer. Nothing was changed."} onRetry={() => status.refetch()} retrying={status.isFetching} /></div>
      </div>
    );
  }

  return (
    <div className="legz-page" style={{ maxWidth: 860 }}>
      <h1 className="legz-display text-2xl">Modules &amp; plug-ins</h1>
      <p className="legz-muted" style={{ margin: "8px 0 20px" }}>
        Each extra is its own plug-in, connected to the store and this admin — never required for checkout.
        OFF = invisible to customers. DRAFT = admin-only, human approves everything. AUTO = narrow pre-approved automation.
        Credentials plug in through hosting environment variables; secrets are never typed here or stored in the database.
      </p>
      <div style={{ display: "grid", gap: 14 }}>
        {status.data.plugins.map((p: any) => (
          <section key={p.id} className="legz-card" style={{ padding: 18 }} aria-label={p.label}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
              <h2 className="legz-display text-lg">{p.label}</h2>
              <span className={p.mode === "AUTO" && p.effective === "ready" ? "legz-badge--ok" : p.effective === "off" ? "" : "legz-badge--warn"}>
                {p.effective === "off" ? "Off" : p.effective === "not_configured" ? "Not plugged in" : p.mode === "AUTO" ? "Live for customers" : "Draft — admin only"}
              </span>
            </div>
            <p className="legz-muted" style={{ marginTop: 6 }}>{p.description}</p>
            <p className="legz-muted" style={{ marginTop: 6, fontSize: 14 }}>
              {p.customerSurface ? <>Customer surface: <code>{p.customerSurface}</code> (visible only in AUTO)</> : "Admin-only — customers never see this."}
              {" · "}Provider: {p.primaryProvider}
            </p>
            <p style={{ marginTop: 6, fontSize: 14 }}><strong>AUTO scope:</strong> {p.autoScope}</p>
            {canCredentials && p.requiredEnv.length > 0 && (
              <p className="legz-muted" style={{ marginTop: 6, fontSize: 14 }}>
                Plug in via env: {p.requiredEnv.map((name: string) => (
                  <span key={name}> <code>{name}</code> {p.missingEnv.includes(name) ? "✗ missing" : "✓ set"}</span>
                ))}
              </p>
            )}
            {(canCredentials || p.id === "blog" || p.id === "virtual_try_on") && (
              <p className="legz-muted" style={{ marginTop: 4, fontSize: 14 }}>{p.credentialGuidance}</p>
            )}
            {!canCredentials && !p.providerConfigured && (
              <p className="legz-muted" style={{ marginTop: 4, fontSize: 14 }}>Not plugged in yet — the Developer sets this up in hosting settings. Nothing for you to enter here.</p>
            )}
            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }} role="group" aria-label={`Mode for ${p.label}`}>
              {MODES.map((mode: Mode) => {
                const blockedReason =
                  mode === "AUTO" && !canAuto ? "Only the Developer login can set AUTO"
                  : mode !== "OFF" && !p.providerConfigured ? "Not plugged in yet — provider keys must be set in hosting settings first"
                  : null;
                return (
                <button key={mode} type="button" disabled={setMode.isPending || p.mode === mode || !!blockedReason}
                  title={blockedReason ?? undefined}
                  className={"legz-btn legz-btn--sm min-h-11 " + (p.mode === mode ? "" : "legz-btn--ghost")}
                  aria-pressed={p.mode === mode}
                  onClick={() => setMode.mutate({ id: p.id, mode })}>
                  {mode}
                </button>
                );
              })}
            </div>
            {!canAuto && p.mode !== "AUTO" && (
              <p className="legz-muted" style={{ marginTop: 8, fontSize: 14 }}>AUTO (live for customers) is Developer-only — you can use OFF or DRAFT.</p>
            )}
            {p.id === "blog" && p.mode === "OFF" && (
              <p className="legz-muted" style={{ marginTop: 12, fontSize: 14 }}>Switch Blog to DRAFT to write posts. Published posts reach customers only in AUTO.</p>
            )}
            {p.id === "blog" && p.mode !== "OFF" && <BlogManager />}
            {p.id === "virtual_try_on" && (
              <p className="legz-muted" style={{ marginTop: 12, fontSize: 14 }}>
                Plain-English: OFF hides try-on. DRAFT lets you preview it at <code>/try-on</code>. AUTO shows it to customers.
                It works right away as a demo preview on the customer's own device — no keys, no cost.
                AI renders are optional: once the Developer sets the NVIDIA key in hosting settings, previews render on NVIDIA free trial credits first (not unlimited — the balance lives at build.nvidia.com), with Gemini as a paid fallback at about 4 cents a preview on Randy's Google account and a daily store cap so it can't run away.
              </p>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

function BlogManager() {
  const utils = trpc.useUtils();
  const posts = trpc.plugins.blog.adminList.useQuery(undefined, { retry: false });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [body, setBody] = useState("");
  const [postStatus, setPostStatus] = useState<"draft" | "published">("draft");
  const done = () => { utils.plugins.blog.adminList.invalidate(); utils.plugins.blog.list.invalidate(); setEditingId(null); setTitle(""); setExcerpt(""); setBody(""); setPostStatus("draft"); };
  const create = trpc.plugins.blog.create.useMutation({ onSuccess: () => { toast.success("Post saved."); done(); }, onError: (e) => toast.error(e.message) });
  const update = trpc.plugins.blog.update.useMutation({ onSuccess: () => { toast.success("Post updated."); done(); }, onError: (e) => toast.error(e.message) });
  const del = trpc.plugins.blog.delete.useMutation({ onSuccess: () => { toast.success("Post deleted."); done(); }, onError: (e) => toast.error(e.message) });

  return (
    <div style={{ marginTop: 16, borderTop: "1px solid var(--line-700)", paddingTop: 14 }}>
      <h3 className="legz-display">Blog posts</h3>
      {posts.isLoading && <p className="legz-muted">Loading posts…</p>}
      {posts.error && <p className="legz-muted">{posts.error.message}</p>}
      <ul style={{ display: "grid", gap: 8, margin: "10px 0" }}>
        {(posts.data?.posts ?? []).map((post: any) => (
          <li key={post.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
            <span>{post.title} <span className="legz-muted">({post.status} · /blog/{post.slug})</span></span>
            <span style={{ display: "flex", gap: 6 }}>
              <button type="button" className="legz-btn legz-btn--ghost legz-btn--sm min-h-11" onClick={() => { setEditingId(post.id); setTitle(post.title); setExcerpt(post.excerpt ?? ""); setBody(post.body); setPostStatus(post.status); }}>Edit</button>
              <button type="button" className="legz-btn legz-btn--ghost legz-btn--sm min-h-11" disabled={del.isPending} onClick={() => { if (window.confirm(`Delete "${post.title}"? This can't be undone.`)) del.mutate({ id: post.id }); }}>Delete</button>
            </span>
          </li>
        ))}
        {posts.data && posts.data.posts.length === 0 && <li className="legz-muted">No posts yet — write the first one below.</li>}
      </ul>
      <form style={{ display: "grid", gap: 8 }} onSubmit={(e) => { e.preventDefault(); editingId ? update.mutate({ id: editingId, title, excerpt, body, status: postStatus }) : create.mutate({ title, excerpt, body, status: postStatus }); }}>
        <label>Title<input className="legz-input" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={255} style={{ width: "100%" }} /></label>
        <label>Excerpt (optional)<input className="legz-input" value={excerpt} onChange={(e) => setExcerpt(e.target.value)} maxLength={500} style={{ width: "100%" }} /></label>
        <label>Body<textarea className="legz-input" value={body} onChange={(e) => setBody(e.target.value)} required rows={6} style={{ width: "100%" }} /></label>
        <label>Status
          <select className="legz-input" value={postStatus} onChange={(e) => setPostStatus(e.target.value as "draft" | "published")}>
            <option value="draft">Draft (admin only)</option>
            <option value="published">Published (public when blog is AUTO)</option>
          </select>
        </label>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="submit" className="legz-btn legz-btn--sm min-h-11" disabled={create.isPending || update.isPending}>{editingId ? "Save changes" : "Save post"}</button>
          {editingId && <button type="button" className="legz-btn legz-btn--ghost legz-btn--sm min-h-11" onClick={done}>Cancel edit</button>}
        </div>
      </form>
    </div>
  );
}
