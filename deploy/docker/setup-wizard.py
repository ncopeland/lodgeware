#!/usr/bin/env python3
"""First-run setup wizard for the LodgeWare container. Does not log secrets."""
from __future__ import annotations

import argparse
import html
import json
import os
import re
import secrets
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs

SLUG_RE = re.compile(r"^[a-z][a-z0-9-]{0,31}$")

FORM = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>LodgeWare setup</title>
<style>
  body { font-family: Georgia, "Times New Roman", serif; background:#f4f1e8; color:#1c1917; margin:0; }
  main { max-width: 32rem; margin: 3rem auto; background:#fff; padding: 2rem; border: 1px solid #d6cfc0; }
  h1 { font-size: 1.5rem; color:#1a2744; margin-top:0; }
  label { display:block; margin: 0.85rem 0 0.25rem; font-size: 0.95rem; }
  input { width:100%; box-sizing:border-box; padding:0.5rem; font-size:1rem; }
  button { margin-top:1.25rem; background:#1a2744; color:#f4f1e8; border:0; padding:0.6rem 1.1rem; font-size:1rem; cursor:pointer; }
  .err { background:#fde8e8; color:#7f1d1d; padding:0.6rem 0.8rem; margin-bottom:1rem; }
  p.lead { color:#444; }
</style>
</head>
<body>
<main>
  <h1>Set up this LodgeWare site</h1>
  <p class="lead">This is the first run. Enter the lodge name and an admin password. You can change wording later.</p>
  {error}
  <form method="post" action="/">
    <label for="name">Lodge name</label>
    <input id="name" name="name" required value="{name}" placeholder="Example Lodge"/>
    <label for="number">Lodge number</label>
    <input id="number" name="number" required value="{number}" placeholder="111"/>
    <label for="slug">Slug (lowercase, used in the data directory)</label>
    <input id="slug" name="slug" required pattern="[a-z][a-z0-9-]{{0,31}}" value="{slug}" placeholder="mylodge"/>
    <label for="email">Admin email</label>
    <input id="email" name="email" type="email" required value="{email}" placeholder="secretary@example.com"/>
    <label for="password">Admin password</label>
    <input id="password" name="password" type="password" required minlength="10" autocomplete="new-password"/>
    <label for="site">Public site URL</label>
    <input id="site" name="site" value="{site}" placeholder="http://localhost:3000"/>
    <button type="submit">Create lodge</button>
  </form>
</main>
</body>
</html>
"""

DONE = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"/><title>LodgeWare</title>
<meta http-equiv="refresh" content="3;url=/"></head>
<body style="font-family:Georgia,serif;background:#f4f1e8;padding:3rem;">
<p>Lodge created. Starting the site&hellip;</p>
</body></html>
"""


def write_env(data: Path, values: dict) -> None:
    env = data / ".env"
    lines = [
        f"TENANT_SLUG={values['slug']}",
        f"LODGEWARE_ROOT=/opt/lodgeware",
        f"LODGEWARE_DATA={data}",
        f"TENANT_FILE={data / 'tenant.json'}",
        f"DATABASE_URL=file:{data / 'dev.db'}",
        f"UPLOAD_DIR={data / 'uploads'}",
        f"NEXTAUTH_URL={values['site']}",
        f"SITE_URL={values['site']}",
        f"NEXTAUTH_SECRET={values['secret']}",
        f"PORT={values['port']}",
        f"ADMIN_EMAILS={values['email']}",
        f"ADMIN_PASSWORD={values['password']}",
    ]
    os.umask(0o077)
    env.write_text("\n".join(lines) + "\n")
    os.chmod(env, 0o600)


def write_tenant(data: Path, values: dict) -> None:
    name, number, slug = values["name"], values["number"], values["slug"]
    short = f"{name} No. {number}"
    tenant = {
        "slug": slug,
        "name": name,
        "number": str(number),
        "jurisdiction": "Grand Lodge of Iowa",
        "city": "",
        "state": "IA",
        "timezone": "America/Chicago",
        "branding": {"primary": "#1a2744", "accent": "#b8973a", "bg": "#f4f1e8", "ink": "#1c1917"},
        "modules": {
            "trestleboard": True, "calendar": True, "minutes": True, "officers": True,
            "roster": True, "dues": True, "pipeline": True, "tasks": True, "chat": True,
            "stripe": False, "ai_assistant": False, "push": False,
        },
        "integrations": {"grandview": {"enabled": False, "host": "", "ouId": "", "scopes": [],
            "allowLocalHandoffNotes": True, "allowLocalOnlyEvents": True, "notes": ""}},
        "petition": {"enabled": True, "pdfEnabled": False, "onlineEnabled": True,
            "grandviewSync": False, "feeCheckout": False, "defaultFeeCents": 0},
        "payments": {"enabled": False},
        "meeting": {"stated": "To be filled in by the secretary", "time": "", "notes": ""},
        "address": {"street": "", "city": "", "state": "IA", "zip": "", "venueNote": ""},
        "mailing": {"street": "", "city": "", "state": "IA", "zip": ""},
        "contact": {"phone": "", "email": "", "public": False, "source": ""},
        "authentikGroups": {},
        "publicCopy": {
            "shortName": short, "applicationName": short,
            "titleDefault": short, "titleTemplate": f"%s | {short}",
            "metaDescription": f"{short} is a Masonic lodge.",
            "manifestDescription": short, "headerLine": "A.F. & A.M.",
            "footerLine": f"{short} A.F. & A.M.", "heroBadge": short,
            "heroLead": f"Welcome to {short}.", "heroDefaultAlt": short,
            "heroDefaultCaption": "", "sinceTitle": "About the lodge",
            "sinceBody": "Officers can update this wording in the lodge tenant configuration.",
            "galleryTitle": "Gallery", "galleryIntro": "Photographs from the lodge.",
            "contactFromName": f"{short} Website",
            "contactSubjectPrefix": f"{short} contact",
        },
    }
    (data / "tenant.json").write_text(json.dumps(tenant, indent=2) + "\n")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", default="/data")
    parser.add_argument("--port", type=int, default=3000)
    args = parser.parse_args()
    data = Path(args.data)
    data.mkdir(parents=True, exist_ok=True)
    (data / "uploads").mkdir(exist_ok=True)
    done = {"ok": False}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *a) -> None:
            # Do not log query strings or bodies (passwords).
            print("setup-wizard: %s %s" % (self.command, self.path.split("?", 1)[0]))

        def defaults(self, error: str = "", form: dict | None = None) -> str:
            form = form or {}
            err = f'<p class="err">{html.escape(error)}</p>' if error else ""
            return FORM.format(
                error=err,
                name=html.escape(form.get("name", os.environ.get("LODGE_NAME", ""))),
                number=html.escape(form.get("number", os.environ.get("LODGE_NUMBER", ""))),
                slug=html.escape(form.get("slug", os.environ.get("TENANT_SLUG", "mylodge"))),
                email=html.escape(form.get("email", os.environ.get("ADMIN_EMAIL", os.environ.get("ADMIN_EMAILS", "")))),
                site=html.escape(form.get("site", os.environ.get("NEXTAUTH_URL", os.environ.get("SITE_URL", "http://localhost:3000")))),
            )

        def do_GET(self) -> None:
            body = self.defaults().encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(length).decode("utf-8", "replace")
            fields = {k: (v[-1] if v else "") for k, v in parse_qs(raw, keep_blank_values=True).items()}
            name = fields.get("name", "").strip()
            number = fields.get("number", "").strip()
            slug = fields.get("slug", "").strip().lower()
            email = fields.get("email", "").strip().lower()
            password = fields.get("password", "")
            site = fields.get("site", "").strip() or "http://localhost:3000"
            err = ""
            if not name or not number:
                err = "Name and number are required."
            elif not SLUG_RE.match(slug):
                err = "Slug must be lowercase letters, digits, or hyphen, and start with a letter."
            elif not email or "@" not in email:
                err = "A valid admin email is required."
            elif len(password) < 10:
                err = "Admin password must be at least 10 characters."
            if err:
                body = self.defaults(err, {**fields, "password": ""}).encode()
                self.send_response(400)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            values = {
                "name": name,
                "number": number,
                "slug": slug,
                "email": email,
                "password": password,
                "site": site,
                "secret": os.environ.get("NEXTAUTH_SECRET") or secrets.token_hex(32),
                "port": str(args.port),
            }
            write_tenant(data, values)
            write_env(data, values)
            (data / ".setup-complete").write_text("ok\n")
            body = DONE.encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            done["ok"] = True

    server = ThreadingHTTPServer(("0.0.0.0", args.port), Handler)
    print(f"setup-wizard: listening on :{args.port}")
    while not done["ok"]:
        server.handle_request()
    server.server_close()
    print("setup-wizard: finished (secrets not printed)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
