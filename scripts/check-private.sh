#!/usr/bin/env bash
# Fail if tracked files contain a deny-listed private term.
# The denylist is stored as SHA-256 hashes so the names themselves are not in the repo.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HASHES="$ROOT/scripts/check-private.hashes"
cd "$ROOT"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "check-private: not a git repository" >&2
  exit 2
fi

python3 - "$HASHES" << 'PY'
import hashlib, re, sys
from pathlib import Path

hash_file = Path(sys.argv[1])
deny = set()
for line in hash_file.read_text().splitlines():
    line = line.split("#", 1)[0].strip().lower()
    if re.fullmatch(r"[0-9a-f]{64}", line):
        deny.add(line)
if not deny:
    print("check-private: no hashes loaded", file=sys.stderr)
    sys.exit(2)

token_re = re.compile(r"[a-z0-9][a-z0-9._-]{1,}")
ipv4_re = re.compile(r"\b(\d{1,3}\.\d{1,3}\.\d{1,3})\.")
word_re = re.compile(r"[a-z0-9]+")
# Skip lockfiles and the official GPL text (they are large and not lodge data).
SKIP_SUFFIX = (
    "package-lock.json",
    "/LICENSE",
    "LICENSE",
)
SKIP_PARTS = ("/node_modules/", "/.next/")

import subprocess
files = subprocess.check_output(["git", "ls-files", "-z"]).split(b"\0")
hits = []

def digest(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()

def candidates(text: str):
    low = text.lower()
    found = set()
    for tok in token_re.findall(low):
        found.add(tok)
    for m in ipv4_re.finditer(low):
        found.add(m.group(1) + ".")
    for line in low.splitlines():
        words = word_re.findall(line)
        for n in (1, 2, 3):
            for i in range(len(words) - n + 1):
                found.add(" ".join(words[i : i + n]))
    return found

for raw in files:
    if not raw:
        continue
    rel = raw.decode("utf-8", "surrogateescape")
    if rel.endswith(SKIP_SUFFIX) or rel == "LICENSE":
        continue
    path = Path(rel)
    srel = "/" + rel.replace("\\", "/")
    if any(p in srel for p in SKIP_PARTS):
        continue
    try:
        data = path.read_bytes()
    except OSError:
        continue
    if b"\0" in data[:4096]:
        # Still scan binary as latin-1 in case a denied term is embedded.
        text = data.decode("latin-1", "ignore")
    else:
        text = data.decode("utf-8", "ignore")
    for cand in candidates(text):
        if digest(cand) in deny:
            hits.append(rel)
            break

if hits:
    print("check-private: denied term hash matched in:", file=sys.stderr)
    for h in hits:
        print(f"  {h}", file=sys.stderr)
    print("Refusing to pass. Remove lodge-specific or internal names from those files.", file=sys.stderr)
    sys.exit(1)

print("check-private: ok (%d hashes, no matches)" % len(deny))
PY
