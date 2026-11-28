# License notes

LodgeWare is released under the **GNU General Public License version 2, or (at your option) any later version** (`GPL-2.0-or-later`). The full license text is in [LICENSE](../LICENSE).

The copyright holder is Nicholas Copeland / Ilion IT. Earlier private copies of this codebase were marked MIT. This public release is licensed under GPL-2.0-or-later.

## Why “or later”, not GPL-2.0-only

Several runtime and build dependencies use the Apache License 2.0, including:

- `@prisma/client` and `prisma` (runtime / migrations)
- `typescript` (development)

The FSF treats Apache-2.0 as incompatible with **GPL-2.0-only**, because of Apache-2.0's patent termination terms. Apache-2.0 is compatible with GPL-3.0. Licensing LodgeWare as **GPL-2.0-or-later** lets a recipient apply GPL-3.0 terms if they need that compatibility, which is the usual way to ship GPL-2 software that links Apache-2.0 components.

Other major dependencies are permissive and compatible with both GPL-2.0 and GPL-3.0, including Next.js, React, next-auth, Stripe's Node library, pdf-lib, zod, date-fns, nanoid, Tailwind CSS, and ESLint (MIT or ISC).

If you redistribute LodgeWare, keep the LICENSE file, preserve copyright notices, and do not add a Masonic emblem to the default LodgeWare marks unless you are doing so for a specific lodge via that lodge's own config (not as the upstream default).

## Fonts

The default UI fonts, DM Sans and Source Serif 4, are bundled under the SIL Open Font License (see `apps/web/src/fonts/`). They are compatible with GPL-2.0-or-later.

