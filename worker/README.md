# Contact form activity feed

The static page posts inquiries to `/api/contact`. The Cloudflare Worker validates the request and forwards it to the device activity API. It does not send email.

## Configure and deploy

The stable device ID is configured in `wrangler.jsonc`. Add the device secret as a Cloudflare Worker secret; do not put it in this repository or in browser code:

```sh
npx wrangler login
openssl rand -hex 32
npx wrangler secret put DEVICE_NOTIFICATION_DEVICE_SECRET
npx wrangler deploy
```

Paste the complete output of `openssl rand -hex 32` into Wrangler's secret prompt. It is a 64-character secret, exceeding the activity feed's 32-character minimum for first-time device secrets. Do not commit it or put it in `wrangler.jsonc`. Use this secret for the device ID `internetworkinformationtechnologyconsultancy.online`.

The Worker route is `internetworkinformationtechnologyconsultancy.online/api/contact*`. It forwards validated JSON to `https://paratara.com/device/api/captures/`. A successful form submission is stored in the `Website contact form` activity feed; it is not emailed. If the feed API returns `429`, the Worker passes that response and its `Retry-After` value back to the form.

Configure a Cloudflare rate-limiting rule for `/api/contact*` to reduce automated submissions. The upstream device API also enforces its documented 60-requests-per-minute per-source-IP limit.

Run the Worker tests with:

```sh
node --test worker/index.test.mjs
```
