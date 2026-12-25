const FEED_URL = "https://paratara.com/device/api/captures/";
const ALLOWED_ORIGIN = "https://internetworkinformationtechnologyconsultancy.online";
const MAX_BODY_BYTES = 24 * 1024;

class PayloadTooLargeError extends Error {}

async function readJsonBody(request) {
  const reader = request.body?.getReader();
  if (!reader) {
    throw new SyntaxError("A JSON request body is required.");
  }

  const decoder = new TextDecoder();
  let body = "";
  let byteCount = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      byteCount += value.byteLength;
      if (byteCount > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new PayloadTooLargeError();
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } finally {
    reader.releaseLock();
  }

  return JSON.parse(body);
}

function jsonResponse(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders
    }
  });
}

function cleanText(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== "/api/contact") {
      return jsonResponse({ ok: false, error: "Endpoint not found." }, 404);
    }

    if (request.method !== "POST") {
      return jsonResponse({ ok: false, error: "Use POST for this endpoint." }, 405);
    }

    if (request.headers.get("Origin") !== ALLOWED_ORIGIN) {
      return jsonResponse({ ok: false, error: "Request origin is not allowed." }, 403);
    }

    const contentType = request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
    if (contentType !== "application/json") {
      return jsonResponse({ ok: false, error: "Send the form as JSON." }, 415);
    }

    let form;
    try {
      form = await readJsonBody(request);
    } catch (error) {
      if (error instanceof PayloadTooLargeError) {
        return jsonResponse({ ok: false, error: "The form exceeds the 24 KB limit." }, 413);
      }
      if (error instanceof SyntaxError) {
        return jsonResponse({ ok: false, error: "The form contains invalid JSON." }, 400);
      }
      throw error;
    }

    if (!form || typeof form !== "object" || Array.isArray(form)) {
      return jsonResponse({ ok: false, error: "The form data is invalid." }, 400);
    }

    if (cleanText(form.website, 200)) {
      return jsonResponse({ ok: false, error: "The form submission was rejected." }, 400);
    }

    const name = cleanText(form.name, 120);
    const email = cleanText(form.email, 254);
    const organization = cleanText(form.organization, 160);
    const subject = cleanText(form.research_area, 120);
    const message = cleanText(form.message, 5000);

    if (!name || !email || !subject || !message) {
      return jsonResponse({ ok: false, error: "Complete all required fields." }, 400);
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse({ ok: false, error: "Enter a valid email address." }, 400);
    }

    if (!env.DEVICE_NOTIFICATION_DEVICE_ID || !env.DEVICE_NOTIFICATION_DEVICE_SECRET) {
      return jsonResponse({ ok: false, error: "The activity feed is not configured." }, 503);
    }

    if (env.DEVICE_NOTIFICATION_DEVICE_SECRET.length < 32) {
      return jsonResponse(
        { ok: false, error: "The activity feed device secret must be at least 32 characters." },
        503
      );
    }

    try {
      const response = await fetch(FEED_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Device-ID": env.DEVICE_NOTIFICATION_DEVICE_ID,
          "X-Device-Secret": env.DEVICE_NOTIFICATION_DEVICE_SECRET,
          "X-Device-Name": "Website contact form"
        },
        body: JSON.stringify({
          source: "contact_form",
          name,
          email,
          organization,
          subject,
          message
        }),
        signal: AbortSignal.timeout(15000)
      });

      if (response.status !== 201) {
        const retryAfter = response.headers.get("Retry-After");
        const upstreamError = await response.json().catch(() => null);
        const errorDetail = cleanText(upstreamError?.error, 240);
        return jsonResponse(
          {
            ok: false,
            error: `Activity feed rejected the submission (HTTP ${response.status}).${errorDetail ? ` ${errorDetail}` : ""}`,
            ...(response.status === 429 && retryAfter ? { retry_after: retryAfter } : {})
          },
          response.status === 429 ? 429 : 502,
          response.status === 429 && retryAfter ? { "Retry-After": retryAfter } : {}
        );
      }

      return jsonResponse({ ok: true }, 201);
    } catch {
      return jsonResponse({ ok: false, error: "Could not reach the activity feed." }, 502);
    }
  }
};
