import Link from "next/link";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { canPostAnnouncements } from "@/lib/roles";
import { createAnnouncement, updateAnnouncement, deleteAnnouncement } from "@/lib/actions";
import { requireModule } from "@/lib/modules";

export default async function TrestleboardPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModule('trestleboard');
  const session = await getSession();
  const lodge = await getLodge();
  const sp = (await searchParams) || {};
  const editId = String(sp.edit ?? "");

  const posts = await prisma.announcement.findMany({
    where: { lodgeId: lodge.id },
    orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
  });
  const canPost = canPostAnnouncements(session?.user?.role);

  const me = session?.user?.email
    ? await prisma.user.findUnique({
        where: {
          lodgeId_email: {
            lodgeId: lodge.id,
            email: session.user.email.toLowerCase(),
          },
        },
        select: { id: true, role: true },
      })
    : null;

  const editing =
    editId && canPost
      ? posts.find((p) => {
          if (p.id !== editId) return false;
          if (!me) return false;
          return (
            p.authorId === me.id || me.role === "admin" || me.role === "wm"
          );
        })
      : undefined;

  return (
    <>
      <h1>Trestleboard</h1>
      <p className="muted">Lodge announcements for members.</p>
      {canPost && editing && (
        <form
          className="stack card"
          action={updateAnnouncement}
          style={{ margin: "1rem 0" }}
        >
          <h3 style={{ margin: 0 }}>Edit announcement</h3>
          <input type="hidden" name="id" value={editing.id} />
          <label>
            Title
            <input name="title" required defaultValue={editing.title} />
          </label>
          <label>
            Body
            <textarea name="body" rows={5} required defaultValue={editing.body} />
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              name="pinned"
              defaultChecked={editing.pinned}
            />
            <span className="check-copy">
              <strong>Keep at top</strong>
              <span>Stays above other announcements until you unpin it.</span>
            </span>
          </label>
          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
            <button type="submit">Save</button>
            <Link className="btn btn-secondary" href="/portal/trestleboard">
              Cancel
            </Link>
          </div>
        </form>
      )}
      {canPost && !editing && (
        <form
          className="stack card"
          action={createAnnouncement}
          style={{ margin: "1rem 0" }}
        >
          <h3 style={{ margin: 0 }}>New announcement</h3>
          <label>
            Title
            <input name="title" required />
          </label>
          <label>
            Body
            <textarea name="body" rows={5} required />
          </label>
          <label className="check-row">
            <input type="checkbox" name="pinned" />
            <span className="check-copy">
              <strong>Keep at top</strong>
              <span>Stays above other announcements until you unpin it.</span>
            </span>
          </label>
          <button type="submit">Publish</button>
        </form>
      )}
      <div className="list">
        {posts.map((p) => {
          const canEditThis =
            !!me &&
            canPost &&
            (p.authorId === me.id ||
              me.role === "admin" ||
              me.role === "wm");
          return (
            <article className="card" key={p.id}>
              {p.pinned && <span className="badge">Pinned</span>}
              <h3>{p.title}</h3>
              <p className="tiny muted">{p.createdAt.toLocaleString()}</p>
              <div className="prose">{p.body}</div>
              {canEditThis && (
                <div
                  style={{
                    marginTop: "0.75rem",
                    display: "flex",
                    gap: "0.5rem",
                    flexWrap: "wrap",
                  }}
                >
                  <Link
                    className="btn btn-secondary"
                    href={`/portal/trestleboard?edit=${p.id}`}
                  >
                    Edit
                  </Link>
                  <form action={deleteAnnouncement}>
                    <input type="hidden" name="id" value={p.id} />
                    <button type="submit" className="btn btn-secondary">
                      Delete
                    </button>
                  </form>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}
