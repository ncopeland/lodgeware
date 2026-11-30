import { PrismaClient } from "@prisma/client";
import { existsSync, readFileSync } from "fs";
import path from "path";
import { hashPassword } from "../src/lib/passwords";

const prisma = new PrismaClient();

const HISTORY = `This is sample history text for a LodgeWare demonstration tenant. It is not the history of a real lodge.

Replace this page from the Website editor with your lodge's own history.`;

const WHAT_IS = `Freemasonry is a fraternal organization that brings together men of good character who seek personal growth, fellowship, and service to their communities. Lodges meet regularly for business, ritual degree work, dinners, and charitable projects.

This paragraph is sample content. Replace it from the Website editor with the wording your lodge prefers, and link to your Grand Lodge if you wish.`;

type Tenant = {
  slug: string;
  name: string;
  number: string;
  jurisdiction: string;
  city: string;
  state: string;
  timezone: string;
  branding: { primary: string; accent: string; bg: string; ink: string };
  modules: Record<string, boolean>;
  meeting: { stated: string; time: string; notes?: string };
  address: { street: string; city: string; state: string; zip: string; venueNote?: string };
  mailing: { street: string; city: string; state: string; zip: string };
  contact: { phone: string; email: string };
};

function tenantPath(slug: string): string {
  const explicit = process.env.TENANT_FILE?.trim();
  if (explicit && existsSync(explicit)) return explicit;
  const data = process.env.LODGEWARE_DATA?.trim();
  if (data) {
    const live = path.join(data, "tenant.json");
    if (existsSync(live)) return live;
  }
  const root =
    process.env.LODGEWARE_ROOT ||
    path.resolve(process.cwd(), "..", "..");
  return path.join(root, "tenants", `${slug}.json`);
}

export async function seedSampleLodge(slug: string) {
  const t = JSON.parse(readFileSync(tenantPath(slug), "utf8")) as Tenant;
  if (t.slug !== slug) {
    throw new Error(`tenants/${slug}.json slug must be ${slug}`);
  }

  const lodge = await prisma.lodge.upsert({
    where: { slug: t.slug },
    create: {
      slug: t.slug,
      name: t.name,
      number: t.number,
      jurisdiction: t.jurisdiction,
      city: t.city,
      state: t.state,
      timezone: t.timezone,
      primaryColor: t.branding.primary,
      accentColor: t.branding.accent,
      bgColor: t.branding.bg,
      inkColor: t.branding.ink,
      statedMeeting: t.meeting.stated,
      meetingTime: t.meeting.time,
      meetingNotes: t.meeting.notes,
      street: t.address.street,
      venueNote: t.address.venueNote,
      zip: t.address.zip,
      mailingStreet: t.mailing.street,
      mailingCity: t.mailing.city,
      mailingState: t.mailing.state,
      mailingZip: t.mailing.zip,
      phone: t.contact.phone,
      email: t.contact.email,
      moduleTrestleboard: t.modules.trestleboard ?? true,
      moduleCalendar: t.modules.calendar ?? true,
      moduleMinutes: t.modules.minutes ?? true,
      moduleOfficers: t.modules.officers ?? true,
      moduleRoster: t.modules.roster ?? true,
      moduleDues: t.modules.dues ?? true,
      modulePipeline: t.modules.pipeline ?? true,
      moduleTasks: t.modules.tasks ?? true,
      moduleChat: t.modules.chat ?? true,
      moduleStripe: t.modules.stripe ?? false,
      moduleAiAssistant: t.modules.ai_assistant ?? false,
      moduleLedger: t.modules.ledger ?? false,
      annualDuesCents: 1000,
    },
    update: {
      name: t.name,
      number: t.number,
      jurisdiction: t.jurisdiction,
      city: t.city,
      state: t.state,
      statedMeeting: t.meeting.stated,
      meetingTime: t.meeting.time,
      meetingNotes: t.meeting.notes,
      street: t.address.street,
      venueNote: t.address.venueNote,
      zip: t.address.zip,
      mailingStreet: t.mailing.street,
      mailingCity: t.mailing.city,
      mailingState: t.mailing.state,
      mailingZip: t.mailing.zip,
      phone: t.contact.phone,
      email: t.contact.email,
      moduleStripe: t.modules.stripe ?? false,
      moduleAiAssistant: t.modules.ai_assistant ?? false,
      moduleLedger: t.modules.ledger ?? false,
    },
  });

  await prisma.contentPage.upsert({
    where: { lodgeId_slug: { lodgeId: lodge.id, slug: "history" } },
    create: { lodgeId: lodge.id, slug: "history", title: "Our History", body: HISTORY },
    update: { body: HISTORY, title: "Our History" },
  });
  await prisma.contentPage.upsert({
    where: { lodgeId_slug: { lodgeId: lodge.id, slug: "what-is-masonry" } },
    create: { lodgeId: lodge.id, slug: "what-is-masonry", title: "What is Masonry?", body: WHAT_IS },
    update: { body: WHAT_IS },
  });

  const offices = [
    { office: "WM", title: "Worshipful Master", sortOrder: 1, holderName: "Brother Sample Master", holderEmail: "wm@example.com" },
    { office: "SW", title: "Senior Warden", sortOrder: 2, holderName: "Brother Sample Warden", holderEmail: "sw@example.com" },
    { office: "S", title: "Secretary", sortOrder: 5, holderName: "Brother Sample Secretary", holderEmail: "secretary@example.com" },
  ];
  for (const o of offices) {
    await prisma.officerSeat.upsert({
      where: { lodgeId_office: { lodgeId: lodge.id, office: o.office } },
      create: { lodgeId: lodge.id, ...o, source: "import" },
      update: { title: o.title, holderName: o.holderName, holderEmail: o.holderEmail, sortOrder: o.sortOrder },
    });
    const existing = await prisma.rosterMember.findFirst({
      where: { lodgeId: lodge.id, email: o.holderEmail },
    });
    if (existing) {
      await prisma.rosterMember.update({
        where: { id: existing.id },
        data: { name: o.holderName, status: "MM", active: true },
      });
    } else {
      await prisma.rosterMember.create({
        data: {
          lodgeId: lodge.id,
          name: o.holderName,
          email: o.holderEmail,
          status: "MM",
          source: "import",
          notes: "Sample data — fictional member",
        },
      });
    }
  }

  const year = new Date().getFullYear();
  const duesYear = await prisma.duesYear.upsert({
    where: { lodgeId_year: { lodgeId: lodge.id, year } },
    create: {
      lodgeId: lodge.id,
      year,
      amountCents: 1000,
      glPerCapitaCents: 0,
      notes: "Sample $10 dues, not real",
    },
    update: {},
  });
  const members = await prisma.rosterMember.findMany({ where: { lodgeId: lodge.id, active: true } });
  for (const m of members) {
    const exists = await prisma.duesCharge.findFirst({
      where: { lodgeId: lodge.id, memberId: m.id, duesYearId: duesYear.id },
    });
    if (!exists) {
      await prisma.duesCharge.create({
        data: {
          lodgeId: lodge.id,
          memberId: m.id,
          duesYearId: duesYear.id,
          amountCents: 1000,
          status: "open",
          notes: "Sample data",
        },
      });
    }
  }

  const starts = new Date();
  starts.setDate(starts.getDate() + 14);
  starts.setHours(19, 0, 0, 0);
  const title = "Sample Stated Meeting";
  const ev = await prisma.event.findFirst({ where: { lodgeId: lodge.id, title } });
  if (!ev) {
    await prisma.event.create({
      data: {
        lodgeId: lodge.id,
        title,
        kind: "stated",
        description: "Fictional stated meeting for the sample tenant.",
        startsAt: starts,
        location: `${t.address.street}, ${t.address.city}, ${t.address.state}`,
        isPublic: true,
        source: "local",
      },
    });
  }

  const annTitle = `Welcome to ${t.name} No. ${t.number}`;
  const ann = await prisma.announcement.findFirst({ where: { lodgeId: lodge.id, title: annTitle } });
  if (!ann) {
    await prisma.announcement.create({
      data: {
        lodgeId: lodge.id,
        title: annTitle,
        body: "This portal is sample data only. It is not a real lodge.",
        pinned: true,
        published: true,
      },
    });
  }

  for (const ch of [
    { slug: "lodge", name: "Lodge", visibility: "all", description: "Sample lodge channel" },
    { slug: "officers", name: "Officers", visibility: "officers", description: "Sample officers channel" },
  ]) {
    const existing = await prisma.chatChannel.findFirst({
      where: { lodgeId: lodge.id, slug: ch.slug },
    });
    if (!existing) {
      await prisma.chatChannel.create({ data: { lodgeId: lodge.id, ...ch } });
    }
  }

  const adminEmail = (process.env.ADMIN_EMAILS || process.env.ADMIN_EMAIL || "admin@example.com")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || "";
  if (!adminPassword) {
    console.log("Seeded sample lodge", lodge.slug, lodge.id, "(no admin user: set ADMIN_PASSWORD to create one)");
    return;
  }
  await prisma.user.upsert({
    where: { lodgeId_email: { lodgeId: lodge.id, email: adminEmail } },
    create: {
      lodgeId: lodge.id,
      email: adminEmail,
      name: "Sample Admin",
      passwordHash: hashPassword(adminPassword),
      role: "admin",
      active: true,
    },
    update: {
      passwordHash: hashPassword(adminPassword),
      role: "admin",
      active: true,
    },
  });

  console.log("Seeded sample lodge", lodge.slug, lodge.id, "admin", adminEmail);
}
