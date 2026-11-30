import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canAccessOfficerChat,
  canEditPublicSite,
  canManageCalendar,
  canManageDocuments,
  canManageDues,
  canManageOfficers,
  canManagePipeline,
  canManageRoster,
  canManageSiteSettings,
  canManageTasks,
  canModerateAsWmOrAdmin,
  canPostAnnouncements,
  canWriteMinutes,
  formatPortalIdentity,
  hasAdminPowers,
  identityChangeAllowed,
  identityToStore,
  isOfficer,
  nextRosterRole,
  normalizeRole,
  resolveRoleFromGroups,
  roleForOfficeCode,
  roleLabel,
  roleOptionsForEditor,
  roleSelectOptions,
  roleSelectValue,
  suggestedLodgeNames,
} from "../src/lib/roles.ts";

const permissionFns = [
  isOfficer,
  hasAdminPowers,
  canModerateAsWmOrAdmin,
  canEditPublicSite,
  canManageDues,
  canManageOfficers,
  canManageRoster,
  canManageSiteSettings,
  canManagePipeline,
  canManageTasks,
  canPostAnnouncements,
  canManageCalendar,
  canAccessOfficerChat,
  canWriteMinutes,
  canManageDocuments,
];

test("isOfficer allows officers and line chairs, not members", () => {
  assert.equal(isOfficer("member"), false);
  assert.equal(isOfficer(null), false);
  assert.equal(isOfficer("admin"), true);
  assert.equal(isOfficer("officer"), true);
  assert.equal(isOfficer("secretary"), true);
  assert.equal(isOfficer("wm"), true);
});

test("canEditPublicSite follows isOfficer", () => {
  assert.equal(canEditPublicSite("member"), false);
  assert.equal(canEditPublicSite("officer"), true);
});

test("canManageDues is treasurer/secretary/wm/admin only", () => {
  assert.equal(canManageDues("member"), false);
  assert.equal(canManageDues("officer"), false);
  assert.equal(canManageDues("treasurer"), true);
  assert.equal(canManageDues("secretary"), true);
  assert.equal(canManageDues("admin"), true);
});

test("legacy chair aliases keep the same permissions as the new codes", () => {
  const pairs = [
    ["wm", "WM"],
    ["sw", "SW"],
    ["jw", "JW"],
    ["sd", "SD"],
    ["jd", "JD"],
    ["secretary", "SEC"],
    ["treasurer", "TREAS"],
  ] as const;
  for (const [legacy, code] of pairs) {
    assert.equal(normalizeRole(legacy), code);
    for (const check of permissionFns) {
      assert.equal(check(legacy), check(code), `${check.name} ${legacy}`);
    }
  }
  assert.equal(normalizeRole("member"), "member");
  assert.notEqual(normalizeRole("member"), "MM");
  assert.equal(normalizeRole("officer"), "officer");
  assert.notEqual(normalizeRole("officer"), "PM");
  assert.equal(normalizeRole("admin"), "admin");
  assert.notEqual(normalizeRole("admin"), "WEBM");
});

test("degree logins match member, and PM SS JS CHAP match officer", () => {
  for (const role of ["MM", "EA", "FC"]) {
    for (const check of permissionFns) {
      assert.equal(check("member"), check(role), `${check.name} ${role}`);
    }
    assert.equal(isOfficer(role), false);
  }
  for (const role of ["PM", "pm", "SS", "JS", "CHAP", "officer"]) {
    assert.equal(isOfficer(role), true, role);
    assert.equal(canManageSiteSettings(role), false, role);
    assert.equal(canWriteMinutes(role), false, role);
    assert.equal(canManageDocuments(role), false, role);
    assert.equal(canManageRoster(role), false, role);
    assert.equal(canManageDues(role), false, role);
    assert.equal(canManageOfficers(role), false, role);
    assert.equal(canManagePipeline(role), true, role);
    assert.equal(canManageTasks(role), true, role);
    assert.equal(canEditPublicSite(role), true, role);
  }
  assert.equal(canManagePipeline("JD"), false);
  assert.equal(canManagePipeline("jd"), false);
  assert.equal(canManagePipeline("JW"), false);
  assert.equal(canManagePipeline("SW"), true);
  assert.equal(canManageOfficers("SW"), true);
  assert.equal(canManageOfficers("sw"), true);
});

test("WEBM has the same permissions as admin", () => {
  for (const check of permissionFns) {
    assert.equal(check("admin"), check("WEBM"), check.name);
    assert.equal(check("admin"), check("webmaster"), check.name);
  }
  assert.equal(hasAdminPowers("WEBM"), true);
  assert.equal(hasAdminPowers("webm"), true);
  assert.equal(hasAdminPowers("PM"), false);
  assert.equal(hasAdminPowers("officer"), false);
  assert.equal(canModerateAsWmOrAdmin("WM"), true);
  assert.equal(canModerateAsWmOrAdmin("wm"), true);
  assert.equal(canModerateAsWmOrAdmin("SEC"), false);
  assert.equal(canModerateAsWmOrAdmin("secretary"), false);
});

test("role and lodge save as separate fields", () => {
  const visitor = identityToStore({ role: "MM", lodgeName: "Visitor" });
  assert.deepEqual(visitor, { role: "MM", lodgeName: "Visitor" });
  assert.equal(JSON.stringify(visitor).includes("VisitorMM"), false);

  const northstar = identityToStore({ role: "MM", lodgeName: "Northstar" });
  const warden = identityToStore({ role: "SW", lodgeName: "Northstar" });
  const away = identityToStore({ role: "SW", lodgeName: "Visitor" });
  assert.equal(northstar.role, "MM");
  assert.equal(warden.role, "SW");
  assert.equal(northstar.lodgeName, warden.lodgeName);
  assert.notEqual(northstar.role, warden.role);
  assert.equal(warden.role, away.role);
  assert.notEqual(warden.lodgeName, away.lodgeName);
  assert.equal(identityToStore({ role: "EA", lodgeName: "  " }).lodgeName, null);
  assert.equal(identityToStore({ role: "member", lodgeName: "" }).role, "member");
  assert.equal(identityToStore({ role: "officer", lodgeName: null }).role, "officer");
  assert.equal(identityToStore({ role: "wm", lodgeName: "Northstar" }).role, "WM");
  assert.equal(identityToStore({ role: "secretary", lodgeName: null }).role, "SEC");
  assert.equal(identityToStore({ role: "treasurer", lodgeName: null }).role, "TREAS");

  assert.equal(normalizeRole("NorthstarMM"), null);
  assert.equal(normalizeRole("VisitorMM"), null);
  assert.throws(() => identityToStore({ role: "NorthstarMM", lodgeName: "Northstar" }));
  assert.equal(formatPortalIdentity("MM", "Visitor"), "Master Mason · Visitor");
  assert.equal(formatPortalIdentity("MM", "Visitor").includes("VisitorMM"), false);
  assert.equal(formatPortalIdentity("WM", "Northstar"), "Worshipful Master · Northstar");
});

test("labels and the role dropdown prefer the new codes", () => {
  assert.equal(roleLabel("PM"), "Past Master");
  assert.equal(roleLabel("pm"), "Past Master");
  assert.equal(roleLabel("WEBM"), "Webmaster");
  assert.equal(roleLabel("member"), "Member");
  assert.equal(roleLabel("wm"), "Worshipful Master");
  assert.equal(roleLabel("SEC"), "Secretary");
  assert.equal(roleSelectValue("wm"), "WM");
  assert.equal(roleSelectValue("member"), "member");
  const values = roleSelectOptions("wm").map((option) => option.value);
  assert.equal(values[0], "PM");
  assert.ok(values.includes("WM"));
  assert.ok(values.includes("WEBM"));
  assert.ok(values.includes("admin"));
  assert.equal(values.includes("wm"), false);
  assert.equal(values.includes("member"), false);
  assert.ok(roleSelectOptions("member").some((option) => option.value === "member"));
  assert.deepEqual(suggestedLodgeNames("Northstar"), ["Northstar", "Visitor"]);
  assert.deepEqual(suggestedLodgeNames("Visitor"), ["Visitor"]);
  assert.deepEqual(suggestedLodgeNames(null), ["Visitor"]);
});

test("only an admin can grant admin or webmaster", () => {
  assert.equal(
    identityChangeAllowed({ editorRole: "SEC", existingRole: "member", nextRole: "PM" }),
    true,
  );
  assert.equal(
    identityChangeAllowed({ editorRole: "secretary", existingRole: "member", nextRole: "WEBM" }),
    false,
  );
  assert.equal(
    identityChangeAllowed({ editorRole: "WM", existingRole: "admin", nextRole: "admin" }),
    true,
  );
  assert.equal(
    identityChangeAllowed({ editorRole: "WM", existingRole: "admin", nextRole: "PM" }),
    false,
  );
  assert.equal(
    identityChangeAllowed({ editorRole: "WEBM", existingRole: "MM", nextRole: "admin" }),
    true,
  );
  const secretaryOptions = roleOptionsForEditor("SEC", "member").map((option) => option.value);
  assert.equal(secretaryOptions.includes("WEBM"), false);
  assert.equal(secretaryOptions.includes("admin"), false);
  assert.ok(secretaryOptions.includes("PM"));
  assert.ok(roleOptionsForEditor("WM", "admin").some((option) => option.value === "admin"));
  assert.equal(
    roleOptionsForEditor("WM", "admin").some((option) => option.value === "WEBM"),
    false,
  );
});

test("officer seats map to the new chair codes and do not invent extra seats", () => {
  assert.equal(roleForOfficeCode("WM"), "WM");
  assert.equal(roleForOfficeCode("SW"), "SW");
  assert.equal(roleForOfficeCode("JW"), "JW");
  assert.equal(roleForOfficeCode("T"), "TREAS");
  assert.equal(roleForOfficeCode("S"), "SEC");
  assert.equal(roleForOfficeCode("SD"), "SD");
  assert.equal(roleForOfficeCode("JD"), "JD");
  assert.equal(roleForOfficeCode("SS"), null);
  assert.equal(roleForOfficeCode("JS"), null);
  assert.equal(roleForOfficeCode("CHAP"), null);
  assert.equal(roleForOfficeCode("WEBM"), null);
});

test("a roster refresh does not demote PM or admin when there is no chair", () => {
  assert.equal(nextRosterRole("PM", "member"), "PM");
  assert.equal(nextRosterRole("pm", "member"), "pm");
  assert.equal(nextRosterRole("admin", "member"), "admin");
  assert.equal(nextRosterRole("wm", "member"), "wm");
  assert.equal(nextRosterRole("sw", "member"), "sw");
  assert.equal(nextRosterRole("member", "member"), "member");
  assert.equal(nextRosterRole("officer", "member"), "officer");
  assert.equal(nextRosterRole(null, "member"), "member");
  assert.notEqual(nextRosterRole(null, "member"), "MM");
  assert.equal(nextRosterRole("member", "WM"), "WM");
  assert.equal(nextRosterRole("wm", "WM"), "WM");
  assert.equal(nextRosterRole("secretary", "SEC"), "SEC");
  assert.equal(nextRosterRole("treasurer", "TREAS"), "TREAS");
  assert.equal(nextRosterRole("PM", "SW"), "SW");
});

test("SSO without the new keys still works, and optional keys are accepted", () => {
  const legacy = {
    member: "lodgeware-example-member",
    officer: "lodgeware-example-officer",
    admin: "lodgeware-example-admin",
    wm: "lodgeware-example-wm",
    sw: "lodgeware-example-sw",
    jw: "lodgeware-example-jw",
    treasurer: "lodgeware-example-treasurer",
    secretary: "lodgeware-example-secretary",
    sd: "lodgeware-example-sd",
    jd: "lodgeware-example-jd",
  };
  assert.equal(resolveRoleFromGroups(["lodgeware-example-wm"], legacy), "WM");
  assert.equal(isOfficer(resolveRoleFromGroups(["lodgeware-example-wm"], legacy)), true);
  assert.equal(canManageSiteSettings(resolveRoleFromGroups(["lodgeware-example-wm"], legacy)), true);
  assert.equal(resolveRoleFromGroups(["lodgeware-example-sw"], legacy), "SW");
  assert.equal(resolveRoleFromGroups(["lodgeware-example-secretary"], legacy), "SEC");
  assert.equal(resolveRoleFromGroups(["lodgeware-example-treasurer"], legacy), "TREAS");
  assert.equal(resolveRoleFromGroups(["lodgeware-example-member"], legacy), "member");
  assert.notEqual(resolveRoleFromGroups(["lodgeware-example-member"], legacy), "MM");
  assert.equal(resolveRoleFromGroups(["lodgeware-example-officer"], legacy), "officer");
  assert.notEqual(resolveRoleFromGroups(["lodgeware-example-officer"], legacy), "PM");
  assert.equal(resolveRoleFromGroups(["lodgeware-example-admin", "lodgeware-example-wm"], legacy), "admin");
  assert.equal(resolveRoleFromGroups(["authentik Admins"], {}), "admin");
  assert.equal(resolveRoleFromGroups([], legacy), "member");
  assert.equal(resolveRoleFromGroups(["lodgeware-example-northstar"], legacy), "member");
  assert.equal(
    resolveRoleFromGroups(["lodgeware-example-member"], { member: "lodgeware-example-member" }),
    "member",
  );

  const modern = {
    PM: "lodgeware-example-pm",
    WEBM: "lodgeware-example-webm",
    MM: "lodgeware-example-mm",
    WM: "lodgeware-example-wm",
    member: "lodgeware-example-member",
  };
  assert.equal(resolveRoleFromGroups(["lodgeware-example-pm"], modern), "PM");
  assert.equal(resolveRoleFromGroups(["lodgeware-example-webm"], modern), "WEBM");
  assert.equal(resolveRoleFromGroups(["lodgeware-example-mm"], modern), "MM");
  assert.equal(resolveRoleFromGroups(["lodgeware-example-member"], modern), "member");
  assert.equal(
    resolveRoleFromGroups(["lodgeware-example-wm", "lodgeware-example-pm"], modern),
    "WM",
  );
  assert.equal(
    resolveRoleFromGroups(["lodgeware-example-webm", "lodgeware-example-wm"], modern),
    "WEBM",
  );
  assert.equal(resolveRoleFromGroups(["no-such-group"], modern), "member");
});
