import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLodge, getIntegrations } from "@/lib/tenant";
import { canManageTasks } from "@/lib/roles";
import { canLocallyEdit, scopeIsGvSot } from "@/lib/source-of-truth";
import { createLodgeTask, updateLodgeTaskStatus } from "@/lib/actions";
import { requireModule } from "@/lib/modules";

const ROLES = ["wm", "sw", "jw", "treasurer", "secretary", "sd", "jd", "officer"];

export default async function TasksPage() {
  await requireModule('tasks');
  const session = await getSession();
  const lodge = await getLodge();
  const integrations = getIntegrations();
  const canEdit = canManageTasks(session?.user?.role);
  const localCreate = canLocallyEdit(integrations, "tasks");
  const gvSot = scopeIsGvSot(integrations, "tasks");

  const [tasks, members] = await Promise.all([
    prisma.lodgeTask.findMany({
      where: { lodgeId: lodge.id },
      include: { assignee: true },
      orderBy: [{ status: "asc" }, { dueAt: "asc" }, { createdAt: "desc" }],
    }),
    prisma.rosterMember.findMany({
      where: { lodgeId: lodge.id, active: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const open = tasks.filter((t) => t.status === "open" || t.status === "in_progress");

  return (
    <>
      <h1>Tasks</h1>
      <p className="muted">
        Lodge-created tasks (Grand View: <em>Tasks Created by Lodge</em>).
        {gvSot
          ? " Grand View is SoT — local list is a sync cache; create/edit in GV."
          : " LodgeWare is SoT here; optional push/pull when GV API is live."}
      </p>
      <div className="grid-2" style={{ marginTop: "1rem" }}>
        <article className="card">
          <h3>Open</h3>
          <p style={{ fontSize: "1.6rem", margin: 0 }}>{open.length}</p>
        </article>
        <article className="card">
          <h3>Source</h3>
          <p className="tiny muted" style={{ margin: 0 }}>
            {gvSot ? "grandview (SoT)" : "local"} · sync scope{" "}
            {integrations.grandview.scopes.includes("tasks") ? "on" : "off"}
          </p>
        </article>
      </div>

      {canEdit && localCreate && (
        <form className="stack card" action={createLodgeTask} style={{ marginTop: "1rem" }}>
          <h3 style={{ margin: 0 }}>New lodge task</h3>
          <label>
            Title
            <input name="title" required placeholder="Send dues notices" />
          </label>
          <label>
            Category
            <select name="category" defaultValue="custom">
              <option value="dues_notice">Dues notice</option>
              <option value="audit">Audit</option>
              <option value="meeting">Meeting</option>
              <option value="custom">Custom</option>
            </select>
          </label>
          <label>
            Assign to office
            <select name="assigneeRole" defaultValue="">
              <option value="">—</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label>
            Or brother
            <select name="assigneeId" defaultValue="">
              <option value="">—</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Due
            <input name="dueAt" type="date" />
          </label>
          <label>
            Notes
            <textarea name="body" rows={2} />
          </label>
          <button type="submit">Create task</button>
        </form>
      )}

      {!localCreate && canEdit && (
        <p className="card muted" style={{ marginTop: "1rem" }}>
          Create tasks in Grand View; they will appear here after sync.
        </p>
      )}

      <div className="list" style={{ marginTop: "1.25rem" }}>
        {tasks.map((t) => (
          <article className="card" key={t.id}>
            <h3 style={{ marginTop: 0 }}>
              {t.title}{" "}
              <span className="badge">{t.status}</span>{" "}
              {t.source === "grandview" && (
                <span className="badge">GV</span>
              )}
            </h3>
            <p className="tiny muted">
              {t.category ?? "task"}
              {t.assigneeRole && ` · ${t.assigneeRole}`}
              {t.assignee && ` · ${t.assignee.name}`}
              {t.dueAt && ` · due ${t.dueAt.toLocaleDateString()}`}
              {t.externalId && ` · gv:${t.externalId}`}
            </p>
            {t.body && <p>{t.body}</p>}
            {canEdit && t.status !== "done" && t.status !== "cancelled" && (
              <form
                action={updateLodgeTaskStatus}
                style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}
              >
                <input type="hidden" name="id" value={t.id} />
                <select name="status" defaultValue="in_progress">
                  <option value="in_progress">In progress</option>
                  <option value="done">Done</option>
                  <option value="cancelled">Cancel</option>
                  <option value="open">Reopen</option>
                </select>
                <button type="submit">Update</button>
              </form>
            )}
          </article>
        ))}
        {!tasks.length && (
          <p className="muted">No lodge tasks yet.</p>
        )}
      </div>
    </>
  );
}
