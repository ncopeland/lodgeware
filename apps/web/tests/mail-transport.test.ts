import assert from "node:assert/strict";
import { createServer, type AddressInfo } from "node:net";
import { afterEach, describe, it } from "node:test";
import { mailConfigured, mailTransport, mailUnconfiguredMessage } from "../src/lib/mail";
import { bareAddress, sendSmtp } from "../src/lib/smtp";

const KEYS = [
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_SECURE",
  "SMTP_USER",
  "SMTP_PASS",
  "SMTP_PASSWORD",
  "MAIL_TRANSPORT",
  "SENDMAIL_PATH",
] as const;

const saved: Record<string, string | undefined> = {};
for (const k of KEYS) saved[k] = process.env[k];

function clear() {
  for (const k of KEYS) delete process.env[k];
}

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("mail transport", () => {
  it("reports none when SMTP is unset and sendmail is forced off", () => {
    clear();
    process.env.MAIL_TRANSPORT = "none";
    assert.equal(mailTransport(), "none");
    assert.equal(mailConfigured(), false);
    assert.match(mailUnconfiguredMessage(), /SMTP_HOST/);
    assert.match(mailUnconfiguredMessage(), /does not provide a shared mail hub/);
  });

  it("selects SMTP when SMTP_HOST is set", () => {
    clear();
    process.env.SMTP_HOST = "smtp.example.com";
    assert.equal(mailTransport(), "smtp");
    assert.equal(mailConfigured(), true);
  });

  it("does not select SMTP when MAIL_TRANSPORT=smtp but the host is missing", () => {
    clear();
    process.env.MAIL_TRANSPORT = "smtp";
    assert.equal(mailTransport(), "none");
  });
});

describe("smtp client", () => {
  it("strips a display name from an envelope address", () => {
    assert.equal(bareAddress('Website <secretary@example.com>'), "secretary@example.com");
    assert.equal(bareAddress("secretary@example.com"), "secretary@example.com");
  });

  it("sends a message through AUTH PLAIN on a local SMTP server", async () => {
    const received: string[] = [];
    const server = createServer((sock) => {
      let buf = "";
      const send = (line: string) => sock.write(line + "\r\n");
      send("220 example.test ESMTP");
      sock.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        while (buf.includes("\r\n")) {
          const idx = buf.indexOf("\r\n");
          const line = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          received.push(line);
          const verb = line.split(" ")[0].toUpperCase();
          if (verb === "EHLO") {
            send("250-example.test");
            send("250 AUTH PLAIN LOGIN");
          } else if (line.toUpperCase().startsWith("AUTH PLAIN")) {
            send("235 2.7.0 OK");
          } else if (verb === "MAIL") {
            send("250 2.1.0 OK");
          } else if (verb === "RCPT") {
            send("250 2.1.5 OK");
          } else if (verb === "DATA") {
            send("354 go");
          } else if (line === ".") {
            send("250 2.0.0 accepted");
          } else if (verb === "QUIT") {
            send("221 bye");
            sock.end();
          }
        }
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    try {
      await sendSmtp({
        envelopeFrom: "noreply@example.com",
        envelopeTo: ["secretary@example.com"],
        payload: Buffer.from(
          "From: Lodge <noreply@example.com>\r\nTo: <secretary@example.com>\r\nSubject: Test\r\n\r\nHello.\r\n",
          "utf8",
        ),
        settings: {
          host: "127.0.0.1",
          port,
          secure: false,
          user: "user",
          pass: "pass",
        },
        timeoutMs: 5000,
      });
    } finally {
      server.close();
    }
    assert.ok(received.some((l) => l.startsWith("EHLO")));
    assert.ok(received.some((l) => l.toUpperCase().startsWith("AUTH PLAIN")));
    assert.ok(received.some((l) => l.startsWith("MAIL FROM:<noreply@example.com>")));
    assert.ok(received.some((l) => l.startsWith("RCPT TO:<secretary@example.com>")));
    assert.ok(received.some((l) => l === "Hello."));
  });
});
