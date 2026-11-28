import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: DefaultSession["user"] & {
      id?: string;
      role?: string;
      lodgeId?: string;
    };
  }

  interface User {
    role?: string;
    lodgeId?: string;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    role?: string;
    lodgeId?: string;
  }
}
