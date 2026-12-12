# MyFlights e-mail import: Cloudflare Email Worker

Mail sent to the import address (e.g. `flights@example.com`) reaches Cloudflare Email Routing, which hands it to
this Worker. The Worker POSTs the raw e-mail to MyFlights' `/api/inbound/email`, signed with HMAC-SHA256 and a
timestamp, and bounces it when MyFlights refuses it (unknown sender, too large, not reachable). It keeps nothing.
MyFlights then checks who sent it, finds the flights and adds them (see `server/src/flights/inbound.ts`).

## Set up

1. MyFlights needs a public https address through a Cloudflare tunnel (Settings → Connections → Public address).
2. Run, with a Cloudflare API token that has Workers Scripts: Edit, Access: Apps and Policies + Service Tokens:
   Edit, Email Routing Rules: Edit, Zone Settings: Edit and Zone: Read:

   ```sh
   SECRET_FILE=./inbound.secret node deploy.mjs flights@example.com https://myflights.example.com
   ```

   It makes a webhook secret in `SECRET_FILE` (if missing), uploads the Worker with it, lets only the Worker's
   service token through Access on the webhook path (when Access protects the host), turns on Email Routing and
   routes the address to the Worker. Running it again updates everything in place.
3. Give MyFlights the same secret and the address: on Umbrel as app environment variables
   `INBOUND_EMAIL_SECRET` and `INBOUND_EMAIL_ADDRESS`; with plain Docker Compose in `app/docker-compose.yml`.
4. Each person adds the addresses they forward from in Settings → General → Import from e-mail.
