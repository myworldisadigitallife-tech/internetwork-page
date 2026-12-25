import assert from "node:assert/strict";
import test from "node:test";
import worker from "./index.mjs";

const credentials = {
  DEVICE_NOTIFICATION_DEVICE_ID: "internetworkinformationtechnologyconsultancy.online",
  DEVICE_NOTIFICATION_DEVICE_SECRET: "test-secret-test-secret-test-secret"
};
const validForm = {
  name: "Test User",
  email: "test@example.com",
  organization: "Test Org",
  research_area: "Technical research",
  message: "Assess this system."
};

function makeRequest(form, options = {}) {
  return new Request(`https://internetworkinformationtechnologyconsultancy.online${options.path || "/api/contact"}`, {
    method: options.method || "POST",
    headers: {
      Origin: options.origin || "https://internetworkinformationtechnologyconsultancy.online",
      "Content-Type": options.contentType || "application/json"
    },
    body: options.method === "GET" ? undefined : JSON.stringify(form)
  });
}

test("forwards a validated form to the authenticated activity feed without email delivery", async () => {
  const originalFetch = globalThis.fetch;
  let forwarded;
  globalThis.fetch = async (url, init) => {
    forwarded = { url, init };
    return new Response("{}", { status: 201 });
  };

  try {
    const response = await worker.fetch(makeRequest(validForm), credentials);
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(forwarded.url, "https://paratara.com/device/api/captures/");
    assert.equal(forwarded.init.headers["X-Device-ID"], credentials.DEVICE_NOTIFICATION_DEVICE_ID);
    assert.equal(forwarded.init.headers["X-Device-Secret"], credentials.DEVICE_NOTIFICATION_DEVICE_SECRET);
    assert.deepEqual(JSON.parse(forwarded.init.body), {
      source: "contact_form",
      name: "Test User",
      email: "test@example.com",
      organization: "Test Org",
      subject: "Technical research",
      message: "Assess this system."
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects foreign origins before forwarding form data", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("Unexpected feed request");
  };

  try {
    const response = await worker.fetch(
      makeRequest(validForm, { origin: "https://attacker.example" }),
      credentials
    );
    assert.equal(response.status, 403);
    assert.equal((await response.json()).ok, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects unknown paths and requests without the device secret", async () => {
  const unknownPath = await worker.fetch(makeRequest(validForm, { path: "/api/contact-extra" }), credentials);
  assert.equal(unknownPath.status, 404);

  const unconfigured = await worker.fetch(makeRequest(validForm), {
    DEVICE_NOTIFICATION_DEVICE_ID: credentials.DEVICE_NOTIFICATION_DEVICE_ID
  });
  assert.equal(unconfigured.status, 503);

  const shortSecret = await worker.fetch(makeRequest(validForm), {
    ...credentials,
    DEVICE_NOTIFICATION_DEVICE_SECRET: "short-secret"
  });
  assert.equal(shortSecret.status, 503);
  assert.deepEqual(await shortSecret.json(), {
    ok: false,
    error: "The activity feed device secret must be at least 32 characters."
  });
});

test("rejects invalid email and oversized payloads", async () => {
  const invalidEmail = await worker.fetch(
    makeRequest({ ...validForm, email: "not-an-email" }),
    credentials
  );
  assert.equal(invalidEmail.status, 400);

  const oversized = await worker.fetch(
    makeRequest({ ...validForm, message: "x".repeat(25 * 1024) }),
    credentials
  );
  assert.equal(oversized.status, 413);
});

test("reports an upstream feed rejection instead of claiming success", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("", { status: 429, headers: { "Retry-After": "30" } });

  try {
    const response = await worker.fetch(makeRequest(validForm), credentials);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("Retry-After"), "30");
    assert.deepEqual(await response.json(), {
      ok: false,
      error: "Activity feed rejected the submission (HTTP 429).",
      retry_after: "30"
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("includes a bounded upstream validation message in the rejection", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json(
    { error: "The capture payload is invalid." },
    { status: 400 }
  );

  try {
    const response = await worker.fetch(makeRequest(validForm), credentials);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), {
      ok: false,
      error: "Activity feed rejected the submission (HTTP 400). The capture payload is invalid."
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
