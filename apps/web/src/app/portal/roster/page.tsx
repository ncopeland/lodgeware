import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getIntegrations, getLodge, loadTenantFile } from "@/lib/tenant";
import {
  canManageRoster,
  formatPortalIdentity,
  isOfficer,
  roleOptionsForEditor,
  roleSelectValue,
  suggestedLodgeNames,
} from "@/lib/roles";
import { requireModule } from "@/lib/modules";
import { canLocallyEdit } from "@/lib/source-of-truth";
import { savePortalIdentity, upsertRosterMember, sendRosterPasswordReset } from "@/lib/actions";
import { deleteRosterMember, saveRosterMember, setRosterActive } from "@/lib/records-actions";
import { ROSTER_STATUSES, flashFrom } from "@/lib/record-rules";
import { ConfirmButton } from "@/components/ConfirmButton";
import { PortalFlash } from "@/components/PortalFlash";

export default async function RosterPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModule("roster");
  const session = await getSession();
  const lodge = await getLodge();
  const sp = (await searchParams) || {};
  const flash = flashFrom(sp);
  const showInactive = String(sp.inactive ?? "") === "1";
  const editId = String(sp.edit ?? "");
  const members = await prisma.rosterMember.findMany({
    where: { lodgeId: lodge.id, ...(showInactive ? {} : { active: true }) },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    include: { _count: { select: { charges: true } } },
  });
  const inactiveCount = showInactive
    ? members.filter((m) => !m.active).length
    : await prisma.rosterMember.count({ where: { lodgeId: lodge.id, active: false } });
  const canEdit = canManageRoster(session?.user?.role);
  const canInvite = canEdit || isOfficer(session?.user?.role);
  const rosterLocal = canLocallyEdit(getIntegrations(), "roster");

  const emails = members
    .map((m) => m.email?.toLowerCase())
    .filter(Boolean) as string[];
  const users = emails.length
    ? await prisma.user.findMany({
        where: { lodgeId: lodge.id, email: { in: emails } },
        select: {
          email: true,
          passwordHash: true,
          role: true,
          lodgeName: true,
          lastLoginAt: true,
        },
      })
    : [];
  const byEmail = new Map(users.map((u) => [u.email, u]));

  const sent = String(sp.sent ?? "");
  const err = String(sp.err ?? "");
  const q = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ ...(showInactive ? { inactive: "1" } : {}), ...extra });
    const s = p.toString();
    return `/portal/roster${s ? `?${s}` : ""}`;
  };
  const cols = 5 + (canInvite ? 1 : 0) + (canEdit ? 1 : 0);

  function formatLogin(d: Date | null | undefined) {
    if (!d) return "Never";
    return d.toLocaleString("en-US", {
      timeZone: "America/Chicago",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  const flashRowId = flash.at.startsWith("m-") ? flash.at.slice(2) : "";
  const flashInRow = flashRowId && members.some((m) => m.id === flashRowId);
  const lodgeSuggestions = suggestedLodgeNames(
    loadTenantFile().publicCopy?.shortName || lodge.name,
  );
  const editorRole = session?.user?.role;

  return (
    <>
      <datalist id="lodge-name-suggestions">
        {lodgeSuggestions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <h1>Roster</h1>
      <p className="muted">
        Brothers with an email can sign in at <a href="/login">/login</a> after
        they set a password via a reset link. Official membership of record
        remains Grand View. Last login updates when they sign in.
      </p>

      {sent && (
        <p className="flash" role="status">
          Password reset email{sent === "1" ? "" : "s"} sent ({sent}).
        </p>
      )}
      {err && !flash.at && (
        <p className="flash flash-error" role="alert">
          {err}
        </p>
      )}
      {(flash.ok || (flash.err && flash.at)) && !flashInRow ? (
        <PortalFlash kind={flash.err ? "err" : "ok"}>{flash.err || flash.ok}</PortalFlash>
      ) : null}

      {canEdit && (
        <details className="card edit-details" style={{ margin: "1rem 0" }}>
          <summary>Add brother</summary>
          <form className="stack" action={upsertRosterMember}>
            <label>
              Name
              <input name="name" required />
            </label>
            <label>
              Email
              <input name="email" type="email" />
            </label>
            <label>
              Phone
              <input name="phone" />
            </label>
            <label>
              Notes
              <textarea name="notes" rows={2} />
            </label>
            <label>
              Login role
              <select name="role" defaultValue="">
                <option value="">Chair if he holds one, otherwise member</option>
                {roleOptionsForEditor(editorRole, "member")
                  .filter((option) => option.value !== "member")
                  .map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Lodge
              <input
                name="lodgeName"
                list="lodge-name-suggestions"
                maxLength={40}
                placeholder="Short lodge name"
              />
            </label>
            <p className="tiny muted" style={{ margin: 0 }}>
              Role and Lodge are stored separately. Visitor is a lodge name, not part of the role.
            </p>
            <button type="submit">Add</button>
          </form>
        </details>
      )}

      <p className="tiny" style={{ margin: "0.5rem 0" }}>
        {showInactive ? (
          <a href="/portal/roster">Hide inactive brothers</a>
        ) : inactiveCount > 0 ? (
          <a href="/portal/roster?inactive=1">Show inactive brothers ({inactiveCount})</a>
        ) : null}
      </p>

      <table className="table table-stack">
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Phone</th>
            <th>Account</th>
            <th>Last login</th>
            {canInvite && <th>Invite</th>}
            {canEdit && <th>Edit</th>}
          </tr>
        </thead>
        <tbody>
          {members.map((m) => {
            const u = m.email ? byEmail.get(m.email.toLowerCase()) : undefined;
            const editing = canEdit && editId === m.id;
            const gvLocked = m.source === "grandview" && !rosterLocal;
            return [
              <tr key={m.id} id={`m-${m.id}`} className={m.active ? undefined : "row-inactive"}>
                <td data-label="Name">
                  {m.name}
                  {m.status ? <span className="tiny muted"> · {m.status}</span> : null}
                  {!m.active ? <span className="badge">Inactive</span> : null}
                </td>
                <td data-label="Email" className="wrap-anywhere">{m.email}</td>
                <td data-label="Phone">{m.phone}</td>
                <td data-label="Account" className="tiny muted wrap-anywhere">
                  {!m.email
                    ? "No email"
                    : u
                      ? `${u.passwordHash ? "Ready" : "Needs password"} · ${formatPortalIdentity(u.role, u.lodgeName)}`
                      : "Needs password"}
                </td>
                <td data-label="Last login" className="tiny muted">{formatLogin(u?.lastLoginAt)}</td>
                {canInvite && (
                  <td data-label="Invite">
                    {m.email && m.active ? (
                      <form action={sendRosterPasswordReset}>
                        <input type="hidden" name="memberId" value={m.id} />
                        <button type="submit" className="btn btn-secondary">
                          Send reset
                        </button>
                      </form>
                    ) : (
                      "—"
                    )}
                  </td>
                )}
                {canEdit && (
                  <td data-label="Edit">
                    {editing ? (
                      <a href={q({})}>Close</a>
                    ) : (
                      <a href={`${q({ edit: m.id })}#m-${m.id}`}>Edit</a>
                    )}
                  </td>
                )}
              </tr>,
              flashRowId === m.id || editing ? (
                <tr key={`${m.id}-edit`} className="row-detail">
                  <td colSpan={cols}>
                    {flashRowId === m.id && (flash.ok || flash.err) ? (
                      <PortalFlash kind={flash.err ? "err" : "ok"}>{flash.err || flash.ok}</PortalFlash>
                    ) : null}
                    {editing ? (
                      <div className="row-editor">
                        <form className="stack" action={saveRosterMember}>
                          <input type="hidden" name="id" value={m.id} />
                          {showInactive ? <input type="hidden" name="inactive" value="1" /> : null}
                          {gvLocked ? (
                            <p className="tiny muted" style={{ margin: 0 }}>
                              Name, email, phone, and status come from Grand View. Notes stay local.
                            </p>
                          ) : (
                            <>
                              <label>
                                Name
                                <input name="name" required maxLength={120} defaultValue={m.name} />
                              </label>
                              <div className="field-pair">
                                <label>
                                  Email
                                  <input name="email" type="email" defaultValue={m.email ?? ""} />
                                </label>
                                <label>
                                  Phone
                                  <input name="phone" defaultValue={m.phone ?? ""} />
                                </label>
                              </div>
                              <label>
                                Status
                                <select name="status" defaultValue={m.status ?? ""}>
                                  {ROSTER_STATUSES.map((s) => (
                                    <option key={s} value={s}>
                                      {s || "Not set"}
                                    </option>
                                  ))}
                                  {m.status && !(ROSTER_STATUSES as readonly string[]).includes(m.status) ? (
                                    <option value={m.status}>{m.status}</option>
                                  ) : null}
                                </select>
                              </label>
                            </>
                          )}
                          <label>
                            Notes
                            <textarea name="notes" rows={2} defaultValue={m.notes ?? ""} />
                          </label>
                          <button type="submit">Save</button>
                        </form>
                        {m.email ? (
                          <form className="stack" action={savePortalIdentity}>
                            <input type="hidden" name="email" value={m.email.toLowerCase()} />
                            <input type="hidden" name="name" value={m.name} />
                            <h4 style={{ margin: 0 }}>Portal login</h4>
                            <p className="tiny muted" style={{ margin: 0 }}>
                              Role and Lodge are two fields. A Master Mason from another lodge is role MM and that lodge&apos;s short name. Visitor is the lodge name, not a third field.
                            </p>
                            <label>
                              Role
                              <select
                                key={roleSelectValue(u?.role)}
                                name="role"
                                defaultValue={roleSelectValue(u?.role)}
                              >
                                {roleOptionsForEditor(editorRole, u?.role ?? "member").map((option) => (
                                  <option key={option.value} value={option.value}>
                                    {option.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              Lodge
                              <input
                                key={u?.lodgeName ?? ""}
                                name="lodgeName"
                                defaultValue={u?.lodgeName ?? ""}
                                list="lodge-name-suggestions"
                                maxLength={40}
                                placeholder="Short lodge name"
                              />
                            </label>
                            <button type="submit">Save login</button>
                          </form>
                        ) : null}
                        <div className="danger-row row-actions">
                          <form action={setRosterActive}>
                            <input type="hidden" name="id" value={m.id} />
                            <input type="hidden" name="active" value={m.active ? "0" : "1"} />
                            {m.active ? (
                              <ConfirmButton
                                className="btn btn-secondary"
                                message={`Deactivate ${m.name}? He is hidden from the roster and left out of new dues charges. Nothing is deleted and his sign-in is not changed.`}
                              >
                                Deactivate
                              </ConfirmButton>
                            ) : (
                              <button type="submit" className="btn btn-secondary">Reactivate</button>
                            )}
                          </form>
                          {m._count.charges === 0 ? (
                            <form action={deleteRosterMember}>
                              <input type="hidden" name="id" value={m.id} />
                              <ConfirmButton message={`Delete ${m.name} from the roster permanently? Use Deactivate if he may come back.`}>
                                Delete
                              </ConfirmButton>
                            </form>
                          ) : (
                            <span className="tiny muted">Has dues records, so he can be deactivated but not deleted.</span>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ) : null,
            ];
          })}
          {!members.length && (
            <tr>
              <td colSpan={cols} className="muted">
                Roster empty.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}
