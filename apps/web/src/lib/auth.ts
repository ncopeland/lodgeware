import type { NextAuthOptions } from "next-auth";
import { getServerSession } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import AuthentikProvider from "next-auth/providers/authentik";
import type { AuthentikProfile } from "next-auth/providers/authentik";
import { prisma } from "@/lib/db";
import { getLodge, loadTenantFile } from "@/lib/tenant";
import { resolveRoleFromGroups, type LodgeRole } from "@/lib/roles";
import { verifyPassword } from "@/lib/passwords";
import { roleForLodgeEmail } from "@/lib/roster-users";
import { demoAccountPasswordLoginAllowed } from "@/lib/demo-mode";

function buildProviders(): NextAuthOptions["providers"] {
  const providers: NextAuthOptions["providers"] = [];
  const clientId = process.env.OIDC_CLIENT_ID;
  const clientSecret = process.env.OIDC_CLIENT_SECRET;
  const issuer = process.env.OIDC_ISSUER;

  if (clientId && clientSecret && issuer) {
    providers.push(
      AuthentikProvider({
        id: "authentik",
        name: "Ilion SSO",
        clientId,
        clientSecret,
        issuer: issuer.replace(/\/$/, ""),
        authorization: { params: { scope: "openid email profile groups" } },
        profile(profile: AuthentikProfile) {
          const tenant = loadTenantFile();
          const groups = profile.groups ?? [];
          const role = resolveRoleFromGroups(groups, tenant.authentikGroups);
          return {
            id: profile.sub,
            email: profile.email ?? profile.preferred_username,
            name: profile.name ?? profile.preferred_username,
            role,
          };
        },
      }),
    );
  }

  providers.push(
    CredentialsProvider({
      id: "credentials",
      name: "Email",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const email = credentials?.email?.toLowerCase().trim();
        const password = credentials?.password;
        if (!email || !password) return null;
        if (!demoAccountPasswordLoginAllowed(email)) return null;

        const lodge = await getLodge();

        // Personal password (set via officer-sent reset link)
        const existing = await prisma.user.findUnique({
          where: { lodgeId_email: { lodgeId: lodge.id, email } },
        });
        if (
          existing?.active &&
          existing.passwordHash &&
          verifyPassword(password, existing.passwordHash)
        ) {
          return {
            id: existing.id,
            email: existing.email,
            name: existing.name ?? undefined,
            role: existing.role as LodgeRole,
          };
        }

        // Bootstrap / break-glass with ADMIN_PASSWORD
        if (
          !process.env.ADMIN_PASSWORD ||
          password !== process.env.ADMIN_PASSWORD
        ) {
          return null;
        }

        const adminEmails = (process.env.ADMIN_EMAILS || "")
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        const onRoster = await prisma.rosterMember.findFirst({
          where: { lodgeId: lodge.id, active: true, email },
        });

        let role: LodgeRole;
        if (adminEmails.length === 0) {
          // Legacy: any email + bootstrap password → admin
          role = "admin";
        } else if (adminEmails.includes(email)) {
          role = "admin";
        } else if (onRoster) {
          role = await roleForLodgeEmail(lodge.id, email);
        } else {
          return null;
        }

        const user = await prisma.user.upsert({
          where: { lodgeId_email: { lodgeId: lodge.id, email } },
          create: {
            lodgeId: lodge.id,
            email,
            name: onRoster?.name || email.split("@")[0],
            role,
          },
          update: { role, active: true },
        });
        return {
          id: user.id,
          email: user.email,
          name: user.name ?? undefined,
          role: user.role as LodgeRole,
        };
      },
    }),
  );

  return providers;
}

export const authOptions: NextAuthOptions = {
  providers: buildProviders(),
  callbacks: {
    async signIn({ user, account, profile }) {
      const email = (user.email || "").toLowerCase();
      const now = new Date();
      if (account?.provider === "authentik") {
        if (!email) return false;
        const tenant = loadTenantFile();
        const groups = (profile as AuthentikProfile | undefined)?.groups ?? [];
        const role = resolveRoleFromGroups(groups, tenant.authentikGroups);
        const lodge = await getLodge();
        await prisma.user.upsert({
          where: { lodgeId_email: { lodgeId: lodge.id, email } },
          create: {
            lodgeId: lodge.id,
            email,
            name: user.name ?? email,
            authentikSub: user.id,
            role,
            lastLoginAt: now,
          },
          update: {
            name: user.name ?? undefined,
            authentikSub: user.id,
            role,
            active: true,
            lastLoginAt: now,
          },
        });
        (user as { role?: string }).role = role;
      } else if (email) {
        const lodge = await getLodge();
        await prisma.user.updateMany({
          where: { lodgeId: lodge.id, email },
          data: { lastLoginAt: now },
        });
      }
      return true;
    },
    async jwt({ token, user }) {
      if (user) {
        token.role = (user as { role?: string }).role ?? "member";
        token.sub = user.id;
        token.email = user.email;
        try {
          const lodge = await getLodge();
          token.lodgeId = lodge.id;
        } catch {
          /* leave unset */
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as { id?: string; role?: string; lodgeId?: string }).id =
          token.sub as string;
        (session.user as { id?: string; role?: string; lodgeId?: string }).role =
          (token.role as string) ?? "member";
        if (token.lodgeId) {
          (session.user as { id?: string; role?: string; lodgeId?: string }).lodgeId =
            token.lodgeId as string;
        }
      }
      return session;
    },
  },
  pages: { signIn: "/login" },
  session: { strategy: "jwt" },
  secret: process.env.NEXTAUTH_SECRET,
};

export function getSession() {
  return getServerSession(authOptions);
}
