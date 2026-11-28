# DNS and reverse proxy

LodgeWare listens on a local HTTP port (3000 in the Docker image, 3047 in the default systemd unit). Put a TLS reverse proxy in front of it.

## DNS

Create an A (or AAAA) record for your lodge hostname pointing at the machine that will terminate TLS. There is no wildcard requirement.

## Reverse proxy

Any HTTP reverse proxy that can terminate TLS is fine. Caddy is included in `docker-compose.yml` under the `caddy` profile (see `docs/docker.md`). Apache and nginx work too.

Point the proxy at the LodgeWare listen address, for example `http://127.0.0.1:3000/` (Docker) or `http://127.0.0.1:3047/` (systemd). Forward `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`, and WebSocket upgrade headers if you enable them.

Example Apache vhosts (with placeholders) are under `deploy/examples/`.

Set `NEXTAUTH_URL` and `SITE_URL` to the public `https://` origin, not the internal listen address.

## Certificates

Let's Encrypt (via Caddy, certbot, or your proxy) is the usual choice. Keep the certificate files outside the application tree and out of git.
