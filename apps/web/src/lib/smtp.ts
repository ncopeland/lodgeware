/**
 * Minimal SMTP client for lodge-owned outbound mail. No shared relay.
 * Supports implicit TLS (port 465 or SMTP_SECURE=true) and STARTTLS.
 */
import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect, type TLSSocket } from "node:tls";

export type SmtpSettings = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
};

export function smtpSettingsFromEnv(): SmtpSettings | null {
  const host = process.env.SMTP_HOST?.trim();
  if (!host) return null;
  const port = Number(process.env.SMTP_PORT?.trim() || (isTruthy(process.env.SMTP_SECURE) ? 465 : 587));
  if (!Number.isFinite(port) || port < 1 || port > 65535) {
    throw new Error("SMTP_PORT must be a valid TCP port.");
  }
  return {
    host,
    port,
    secure: isTruthy(process.env.SMTP_SECURE) || port === 465,
    user: process.env.SMTP_USER?.trim() || "",
    pass: process.env.SMTP_PASS ?? process.env.SMTP_PASSWORD ?? "",
  };
}

function isTruthy(raw?: string): boolean {
  const v = (raw || "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

export async function sendSmtp(opts: {
  envelopeFrom: string;
  envelopeTo: string[];
  payload: Buffer;
  settings?: SmtpSettings;
  timeoutMs?: number;
}): Promise<void> {
  const settings = opts.settings ?? smtpSettingsFromEnv();
  if (!settings) throw new Error("SMTP_HOST is not set.");
  const to = opts.envelopeTo.map((a) => a.trim()).filter(Boolean);
  if (!to.length) throw new Error("SMTP message has no recipients.");
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const client = new SmtpClient(settings, timeoutMs);
  try {
    await client.connect();
    await client.ehlo();
    if (!settings.secure) await client.startTlsIfAvailable();
    if (settings.user) await client.auth(settings.user, settings.pass);
    await client.mailFrom(opts.envelopeFrom);
    for (const rcpt of to) await client.rcptTo(rcpt);
    await client.data(opts.payload);
    await client.quit();
  } finally {
    client.close();
  }
}

class SmtpClient {
  private socket: Socket | TLSSocket | null = null;
  private buf = "";
  private secure: boolean;
  constructor(
    private settings: SmtpSettings,
    private timeoutMs: number,
  ) {
    this.secure = settings.secure;
  }

  async connect(): Promise<void> {
    this.socket = await new Promise<Socket | TLSSocket>((resolve, reject) => {
      const onErr = (e: Error) => reject(e);
      const sock = this.secure
        ? tlsConnect({ host: this.settings.host, port: this.settings.port, servername: this.settings.host }, () =>
            resolve(sock),
          )
        : netConnect({ host: this.settings.host, port: this.settings.port }, () => resolve(sock));
      sock.setTimeout(this.timeoutMs);
      sock.once("error", onErr);
      sock.once("timeout", () => {
        sock.destroy();
        reject(new Error("SMTP connection timed out"));
      });
    });
    this.socket.setEncoding("utf8");
    this.socket.on("data", (chunk: string) => {
      this.buf += chunk;
    });
    await this.expect(220);
  }

  async ehlo(): Promise<string> {
    return this.command(`EHLO lodgeware`, 250);
  }

  async startTlsIfAvailable(): Promise<void> {
    if (this.secure || !this.socket) return;
    const last = this.lastReply;
    if (!/(^|\n)250[\s-]STARTTLS/i.test(last)) return;
    await this.command("STARTTLS", 220);
    const plain = this.socket;
    const tlsSock = await new Promise<TLSSocket>((resolve, reject) => {
      const sock = tlsConnect(
        { socket: plain, host: this.settings.host, servername: this.settings.host },
        () => resolve(sock),
      );
      sock.once("error", reject);
    });
    tlsSock.setEncoding("utf8");
    this.buf = "";
    tlsSock.on("data", (chunk: string) => {
      this.buf += chunk;
    });
    this.socket = tlsSock;
    this.secure = true;
    await this.ehlo();
  }

  async auth(user: string, pass: string): Promise<void> {
    const last = this.lastReply;
    const supportsPlain = /AUTH[^\n]*\bPLAIN\b/i.test(last);
    const supportsLogin = /AUTH[^\n]*\bLOGIN\b/i.test(last);
    if (supportsPlain || !supportsLogin) {
      const token = Buffer.from(`\0${user}\0${pass}`, "utf8").toString("base64");
      await this.command(`AUTH PLAIN ${token}`, 235);
      return;
    }
    await this.command("AUTH LOGIN", 334);
    await this.command(Buffer.from(user, "utf8").toString("base64"), 334);
    await this.command(Buffer.from(pass, "utf8").toString("base64"), 235);
  }

  async mailFrom(from: string): Promise<void> {
    await this.command(`MAIL FROM:<${bareAddress(from)}>`, 250);
  }

  async rcptTo(to: string): Promise<void> {
    await this.command(`RCPT TO:<${bareAddress(to)}>`, 250);
  }

  async data(payload: Buffer): Promise<void> {
    await this.command("DATA", 354);
    let body = payload.toString("utf8").replace(/\r?\n/g, "\r\n");
    if (!body.endsWith("\r\n")) body += "\r\n";
    body = body.replace(/^\./gm, "..");
    await this.command(`${body}.`, 250);
  }

  async quit(): Promise<void> {
    try {
      await this.command("QUIT", 221);
    } catch {
      /* ignore */
    }
  }

  close(): void {
    try {
      this.socket?.destroy();
    } catch {
      /* ignore */
    }
    this.socket = null;
  }

  private lastReply = "";

  private async command(line: string, expect: number): Promise<string> {
    if (!this.socket) throw new Error("SMTP socket is closed");
    this.socket.write(line + "\r\n");
    return this.expect(expect);
  }

  private async expect(code: number): Promise<string> {
    const deadline = Date.now() + this.timeoutMs;
    while (Date.now() < deadline) {
      const parsed = takeReply(this.buf);
      if (parsed) {
        this.buf = parsed.rest;
        this.lastReply = parsed.reply;
        const got = Number(parsed.reply.slice(0, 3));
        if (got !== code) {
          throw new Error(`SMTP unexpected reply (wanted ${code}): ${parsed.reply.split("\r\n")[0]}`);
        }
        return parsed.reply;
      }
      await sleep(25);
    }
    throw new Error(`SMTP timed out waiting for ${code}`);
  }
}

function takeReply(buf: string): { reply: string; rest: string } | null {
  const lines = buf.split(/\r?\n/);
  if (lines.length < 2) return null;
  let end = -1;
  for (let i = 0; i < lines.length - 1; i++) {
    if (/^\d{3} /.test(lines[i])) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const reply = lines.slice(0, end + 1).join("\r\n");
  const rest = lines.slice(end + 1).join("\n");
  return { reply, rest };
}

export function bareAddress(raw: string): string {
  const s = raw.replace(/[\r\n]/g, "").trim();
  const m = /<([^>]+)>/.exec(s);
  return (m ? m[1] : s).trim();
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
