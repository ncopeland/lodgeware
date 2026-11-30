/**
 * Server-only Zammad client for one helpdesk ticket.
 *
 * Allowed calls, and only after ZAMMAD_URL and ZAMMAD_API_TOKEN (or an
 * accepted alias) are set:
 *   GET  /api/v1/users/search   exact email of the signed-in officer
 *   GET  /api/v1/users/me       the token's own user, when that email matches nobody
 *   POST /api/v1/tickets        one ticket
 *   GET  /api/v1/tickets/:id    the ticket just created
 *
 * This module does not create users, change settings or organizations,
 * list other people's tickets, send email, or call Zammad's AI.
 * The token stays in the Authorization header. It is never logged and
 * never copied into an error message.
 */
export const HELPDESK_NOT_CONNECTED =
  "The helpdesk is not connected. ZAMMAD_URL and ZAMMAD_API_TOKEN are not set on the server. No ticket was filed.";

const URL_KEYS = ["ZAMMAD_URL", "ZAMMAD_BASE_URL", "ZAMMAD_ENDPOINT"] as const;
const TOKEN_KEYS = ["ZAMMAD_API_TOKEN", "ZAMMAD_TOKEN", "ZAMMAD_HTTP_TOKEN"] as const;

export type HelpdeskConfig = {
  baseUrl: string;
  token: string;
  group: string;
  originUserId: number | null;
};

export type FiledTicket = {
  ticketId: number;
  ticketNumber: string;
  state: string;
  origin: "officer" | "lodgeware";
};

type ZammadUser = {
  id?: unknown;
  email?: unknown;
  login?: unknown;
  active?: unknown;
};

function envValue(env: NodeJS.ProcessEnv, name: string): string {
  const raw = env[name];
  return typeof raw === "string" ? raw.trim() : "";
}

function firstEnv(env: NodeJS.ProcessEnv, names: readonly string[]): string {
  for (const name of names) {
    const value = envValue(env, name);
    if (value) return value;
  }
  return "";
}

function fail(message: string): never {
  throw new Error(message);
}

export function normalizeHelpdeskBase(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    fail("The helpdesk address is not a usable http(s) URL. No ticket was filed.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    fail("The helpdesk address is not a usable http(s) URL. No ticket was filed.");
  }
  if (url.username || url.password || url.search || url.hash) {
    fail("The helpdesk address must be only the server URL. No ticket was filed.");
  }
  let path = url.pathname.replace(/\/+$/, "");
  if (path.endsWith("/api/v1")) path = path.slice(0, -"/api/v1".length);
  return `${url.origin}${path}`;
}

function readGroup(env: NodeJS.ProcessEnv): string {
  const raw = envValue(env, "ZAMMAD_GROUP") || "Users";
  if (!/^[\p{L}\p{N}][\p{L}\p{N} &'._-]{0,79}$/u.test(raw)) {
    fail("ZAMMAD_GROUP is not a usable group name. No ticket was filed.");
  }
  return raw;
}

function readOriginUserId(env: NodeJS.ProcessEnv): number | null {
  const raw = envValue(env, "ZAMMAD_ORIGIN_USER_ID");
  if (!raw) return null;
  if (!/^[1-9][0-9]{0,11}$/.test(raw)) {
    fail("ZAMMAD_ORIGIN_USER_ID must be the id of an existing helpdesk user. No ticket was filed.");
  }
  return Number(raw);
}

/** Null when the helpdesk is not configured. Throws if the values are present but unusable. */
export function readHelpdeskConfig(env: NodeJS.ProcessEnv = process.env): HelpdeskConfig | null {
  const url = firstEnv(env, URL_KEYS);
  const token = firstEnv(env, TOKEN_KEYS);
  if (!url || !token) return null;
  return {
    baseUrl: normalizeHelpdeskBase(url),
    token,
    group: readGroup(env),
    originUserId: readOriginUserId(env),
  };
}

export function helpdeskStatus(env: NodeJS.ProcessEnv = process.env): "ready" | "unset" | "invalid" {
  try {
    return readHelpdeskConfig(env) ? "ready" : "unset";
  } catch {
    return "invalid";
  }
}

function positiveId(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^[1-9][0-9]{0,11}$/.test(value)) return Number(value);
  return null;
}

function asUsers(data: unknown): ZammadUser[] {
  if (Array.isArray(data)) return data.filter((row) => row && typeof row === "object") as ZammadUser[];
  if (!data || typeof data !== "object") return [];
  const obj = data as Record<string, unknown>;
  if (Array.isArray(obj.users)) return obj.users.filter((row) => row && typeof row === "object") as ZammadUser[];
  const assets = obj.assets;
  if (assets && typeof assets === "object") {
    const userMap = (assets as Record<string, unknown>).User;
    if (userMap && typeof userMap === "object" && !Array.isArray(userMap)) {
      return Object.values(userMap as Record<string, unknown>).filter(
        (row) => row && typeof row === "object",
      ) as ZammadUser[];
    }
  }
  if ("id" in obj && ("email" in obj || "login" in obj)) return [obj as ZammadUser];
  return [];
}

function sameEmail(user: ZammadUser, email: string): boolean {
  const want = email.trim().toLowerCase();
  if (!want) return false;
  const values = [user.email, user.login].map((value) =>
    typeof value === "string" ? value.trim().toLowerCase() : "",
  );
  return values.includes(want);
}

function officerQueryEmail(email: string): string {
  const clean = email.trim().toLowerCase();
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(clean)) return "";
  return clean;
}

type FetchImpl = typeof fetch;

async function callZammad(
  config: HelpdeskConfig,
  fetchImpl: FetchImpl,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<{ status: number; data: unknown }> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    Authorization: `Token token=${config.token}`,
    "User-Agent": "LodgeWare",
    "X-Zammad-Suppress-Notifications": "true",
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetchImpl(`${config.baseUrl}/api/v1${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    fail("The helpdesk could not be reached. No new ticket was filed.");
  }
  if (res.status >= 300 && res.status < 400) {
    fail(`The helpdesk redirected the request (HTTP ${res.status}). No ticket was filed.`);
  }
  const text = await res.text();
  if (text.length > 1_000_000) {
    fail("The helpdesk response was too large. No ticket was filed.");
  }
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      data = null;
    }
  }
  return { status: res.status, data };
}

function ticketNumberOf(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const number = (data as { number?: unknown }).number;
  if (typeof number === "string" || typeof number === "number") return String(number).slice(0, 40);
  return "";
}

function stateOf(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const row = data as { state?: unknown; state_id?: unknown };
  if (typeof row.state === "string") return row.state.slice(0, 40);
  if (typeof row.state_id === "number") return String(row.state_id);
  return "";
}

async function readTicket(
  config: HelpdeskConfig,
  fetchImpl: FetchImpl,
  ticketId: number,
): Promise<{ ticketNumber: string; state: string }> {
  const { status, data } = await callZammad(
    config,
    fetchImpl,
    "GET",
    `/tickets/${ticketId}?expand=true`,
  );
  if (status < 200 || status >= 300) return { ticketNumber: "", state: "" };
  return { ticketNumber: ticketNumberOf(data), state: stateOf(data) };
}

async function resolveCustomer(
  config: HelpdeskConfig,
  fetchImpl: FetchImpl,
  officerEmail: string,
): Promise<{ customerId: number; origin: "officer" | "lodgeware"; ambiguous: boolean }> {
  const email = officerQueryEmail(officerEmail);
  let ambiguous = false;
  if (email) {
    const { status, data } = await callZammad(
      config,
      fetchImpl,
      "GET",
      `/users/search?query=${encodeURIComponent(`email:${email}`)}&limit=10`,
    );
    if (status < 200 || status >= 300) {
      fail(`The helpdesk user search failed (HTTP ${status}). No ticket was filed.`);
    }
    const matches = asUsers(data).filter((user) => user.active !== false && sameEmail(user, email));
    const ids = [...new Set(matches.map((user) => positiveId(user.id)).filter((id): id is number => id !== null))];
    if (ids.length === 1) return { customerId: ids[0], origin: "officer", ambiguous: false };
    if (ids.length > 1) ambiguous = true;
  }
  if (config.originUserId) {
    return { customerId: config.originUserId, origin: "lodgeware", ambiguous };
  }
  const me = await callZammad(config, fetchImpl, "GET", "/users/me");
  if (me.status < 200 || me.status >= 300) {
    fail(`The helpdesk connection could not be read (HTTP ${me.status}). No ticket was filed.`);
  }
  const customerId = positiveId(me.data && typeof me.data === "object" ? (me.data as { id?: unknown }).id : null);
  if (!customerId) {
    fail("No helpdesk user matched this officer, and the connection has no user id. No ticket was filed.");
  }
  return { customerId, origin: "lodgeware", ambiguous };
}

export async function fileWebsiteTicket(
  input: {
    title: string;
    articleBody: string | ((choice: { origin: "officer" | "lodgeware"; ambiguous: boolean }) => string);
    officerEmail: string;
    existingTicketId?: number | null;
    existingOrigin?: "officer" | "lodgeware" | null;
  },
  deps?: { fetchImpl?: FetchImpl; env?: NodeJS.ProcessEnv },
): Promise<FiledTicket & { ambiguous: boolean }> {
  const config = readHelpdeskConfig(deps?.env ?? process.env);
  if (!config) fail(HELPDESK_NOT_CONNECTED);
  const fetchImpl = deps?.fetchImpl ?? fetch;
  if (input.existingTicketId) {
    const read = await readTicket(config, fetchImpl, input.existingTicketId);
    return {
      ticketId: input.existingTicketId,
      ticketNumber: read.ticketNumber,
      state: read.state,
      origin: input.existingOrigin === "officer" ? "officer" : "lodgeware",
      ambiguous: false,
    };
  }
  const customer = await resolveCustomer(config, fetchImpl, input.officerEmail);
  const articleBody =
    typeof input.articleBody === "function"
      ? input.articleBody({ origin: customer.origin, ambiguous: customer.ambiguous })
      : input.articleBody;
  const created = await callZammad(config, fetchImpl, "POST", "/tickets", {
    title: input.title,
    group: config.group,
    customer_id: customer.customerId,
    article: {
      subject: input.title,
      body: articleBody,
      type: "note",
      internal: true,
      content_type: "text/plain",
      sender: "Customer",
    },
  });
  if (created.status < 200 || created.status >= 300) {
    fail(`The helpdesk refused the ticket (HTTP ${created.status}). No ticket was filed.`);
  }
  const ticketId = positiveId(created.data && typeof created.data === "object" ? (created.data as { id?: unknown }).id : null);
  if (!ticketId) {
    fail("The helpdesk response did not include a ticket id. Check the helpdesk before trying again, so you do not file a second ticket.");
  }
  let ticketNumber = ticketNumberOf(created.data);
  let state = stateOf(created.data);
  try {
    const read = await readTicket(config, fetchImpl, ticketId);
    if (read.ticketNumber) ticketNumber = read.ticketNumber;
    if (read.state) state = read.state;
  } catch {
    // The ticket exists. A failed status read must not cause another create.
  }
  return {
    ticketId,
    ticketNumber,
    state,
    origin: customer.origin,
    ambiguous: customer.ambiguous,
  };
}
