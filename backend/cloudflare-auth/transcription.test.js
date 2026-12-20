import test from "node:test";
import assert from "node:assert/strict";
import { transcribeApprovedAudio, transcribeYouTubeVideo } from "./transcription.js";
import worker from "./worker.js";
import { sendVerificationEmail } from "./email.js";

const videoId = "abcdefghijk";
const request = () => new Request("https://worker.example/v1/transcriptions/youtube", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ videoId })
});
const audio = () => new Response(new Uint8Array([1, 2, 3, 4]), {
  status: 200,
  headers: { "content-type": "audio/mpeg", "content-length": "4" }
});
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { "content-type": "application/json" }
});

test("falls back from Samplecut to Firecrawl and invokes Whisper once", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let whisperCalls = 0;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("samplecut.app")) return json({ error: { code: "temporary_failure", message: "temporary failure", retryable: false } }, 503);
    if (String(url).includes("firecrawl.dev")) return json({ success: true, data: { audio: "https://storage.googleapis.com/audio-bucket/fallback.mp3" } });
    if (String(url).startsWith("https://storage.googleapis.com/")) return audio();
    throw new Error("Unexpected network request: " + url);
  };
  try {
    const response = await transcribeYouTubeVideo(request(), {
      AI: { run: async (model, input) => {
        whisperCalls++;
        assert.equal(model, "@cf/openai/whisper-large-v3-turbo");
        assert.equal(input.task, "transcribe");
        assert.ok(input.audio);
        return { text: "hello world", segments: [{ start: 0, end: 1, text: "hello world" }] };
      } },
      SAMPLECUT_API_KEY: ""
    }, { id: 1 });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.audioSource, "Firecrawl");
    assert.equal(data.provider, "cloudflare-whisper");
    assert.equal(data.providersTried.length, 1);
    assert.match(data.providersTried[0], /^Samplecut:/);
    assert.equal(whisperCalls, 1);
    assert.equal(calls.length, 3);
    assert.match(calls[0].url, /samplecut\.app\/v1\/downloads$/);
    assert.match(calls[1].url, /api\.firecrawl\.dev\/v2\/scrape$/);
    assert.match(calls[2].url, /^https:\/\/storage\.googleapis\.com\//);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("uses Samplecut audio first without contacting Firecrawl", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async url => {
    calls.push(String(url));
    if (String(url).includes("samplecut.app")) return audio();
    throw new Error("Unexpected network request: " + url);
  };
  try {
    const response = await transcribeYouTubeVideo(request(), {
      AI: { run: async () => ({ text: "hello", segments: [] }) }
    }, { id: 1 });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.audioSource, "Samplecut");
    assert.equal(calls.length, 1);
    assert.match(calls[0], /samplecut\.app\/v1\/downloads$/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("returns a clear provider failure and never calls Whisper when both providers fail", async () => {
  const originalFetch = globalThis.fetch;
  let whisperCalls = 0;
  let samplecutCalls = 0;
  globalThis.fetch = async url => {
    if (String(url).includes("samplecut.app")) {
      samplecutCalls++;
      return json({ error: { code: "quota_exhausted", message: "Quota exhausted", retryable: false } }, 429);
    }
    if (String(url).includes("firecrawl.dev")) return json({ success: false, error: "unavailable" }, 503);
    throw new Error("Unexpected network request: " + url);
  };
  try {
    const response = await transcribeYouTubeVideo(request(), {
      AI: { run: async () => { whisperCalls++; return { text: "" }; } }
    }, { id: 1 });
    const data = await response.json();
    assert.equal(response.status, 422);
    assert.equal(data.code, "ALL_AUDIO_PROVIDERS_FAILED");
    assert.equal(data.providersTried.length, 2);
    assert.equal(samplecutCalls, 1);
    assert.equal(whisperCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects malformed YouTube IDs before contacting providers", async () => {
  const response = await transcribeYouTubeVideo(new Request("https://worker.example/v1/transcriptions/youtube", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ videoId: "not-a-video-id" })
  }), { AI: { run: async () => { throw new Error("must not run"); } } }, { id: 1 });
  assert.equal(response.status, 400);
});


test("rejects streamed audio larger than 10 MB before invoking Whisper", async () => {
  const originalFetch = globalThis.fetch;
  let whisperCalls = 0;
  globalThis.fetch = async url => {
    if (String(url).includes("samplecut.app")) {
      return new Response(new Uint8Array(10 * 1024 * 1024 + 1), {
        headers: { "content-type": "audio/mpeg" }
      });
    }
    throw new Error("Unexpected network request: " + url);
  };
  try {
    const response = await transcribeYouTubeVideo(request(), {
      AI: { run: async () => { whisperCalls++; return { text: "should not run" }; } }
    }, { id: 1 });
    const data = await response.json();
    assert.equal(response.status, 422);
    assert.equal(data.code, "ALL_AUDIO_PROVIDERS_FAILED");
    assert.equal(whisperCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("approved audio endpoint fails clearly when Workers AI is not configured", async () => {
  const response = await transcribeApprovedAudio(new Request("https://worker.example/v1/transcriptions/audio-url", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ audioUrl: "https://audio.example/file.mp3" })
  }), {}, { id: 1 });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /binding is not configured/);
});


test("email authentication refuses to run without a strong AUTH_SECRET", async () => {
  const request = new Request("https://worker.example/v1/auth/request-code", {
    method: "POST", headers: { "content-type": "application/json", origin: "chrome-extension://test" },
    body: JSON.stringify({ email: "user@example.com" })
  });
  const response = await worker.fetch(request, { ALLOWED_ORIGINS: "chrome-extension://test" });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /AUTH_SECRET/);
});


test("rejects a malformed Content-Length header without crashing the Worker", async () => {
  const response = await worker.fetch(new Request("https://worker.example/v1/auth/request-code", {
    method: "POST",
    headers: { "content-type": "application/json", "content-length": "not-a-number" },
    body: JSON.stringify({ email: "user@example.com" })
  }), { AUTH_SECRET: "x".repeat(40), ALLOWED_ORIGINS: "*" });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /valid email/);
});

test("rejects JSON request bodies larger than 8 KB", async () => {
  const large = JSON.stringify({ email: "user@example.com", padding: "x".repeat(9000) });
  const response = await worker.fetch(new Request("https://worker.example/v1/auth/request-code", {
    method: "POST", headers: { "content-type": "application/json" }, body: large
  }), { AUTH_SECRET: "x".repeat(40), ALLOWED_ORIGINS: "*" });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /valid email/);
});


test("caps JSON bodies on the direct audio endpoint too", async () => {
  const response = await transcribeApprovedAudio(new Request("https://worker.example/v1/transcriptions/audio-url", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ audioUrl: "https://audio.example/file.mp3", padding: "x".repeat(9000) })
  }), { AI: { run: async () => ({ text: "" }) } }, { id: 1 });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /valid approved audioUrl/);
});


test("converts Whisper WebVTT cues into timed segments when segments are omitted", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => audio();
  try {
    const response = await transcribeApprovedAudio(new Request("https://worker.example/v1/transcriptions/audio-url", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ audioUrl: "https://audio.example/file.mp3" })
    }), {
      AUDIO_SOURCE_HOSTS: "audio.example",
      AI: { run: async () => ({
        text: "Hello world",
        vtt: `WEBVTT

00:00:01.000 --> 00:00:02.500
Hello world
`
      }) }
    }, { id: 1 });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(data.segments, [{ start: 1, end: 2.5, text: "Hello world" }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("APIMailer adapter sends verification email through the dormant provider path", async () => {
  let requestUrl = "";
  let requestInit;
  await sendVerificationEmail({
    EMAIL_PROVIDER: "apimailer",
    APIMAILER_API_TOKEN: "test-token"
  }, "person@example.com", "123456", async (url, init) => {
    requestUrl = String(url);
    requestInit = init;
    return json({ id: "test-message", status: "queued" });
  });
  assert.equal(requestUrl, "https://apimailer.cc/v1/send");
  assert.equal(requestInit.method, "POST");
  assert.equal(requestInit.headers.authorization, "Bearer test-token");
  assert.deepEqual(JSON.parse(requestInit.body), {
    to: "person@example.com",
    subject: "Your Novita Translate sign-in code",
    body: "Your verification code is 123456. It expires in 10 minutes. If you did not request it, ignore this email."
  });
});

test("APIMailer adapter fails closed when token is missing or provider rejects the send", async () => {
  await assert.rejects(
    sendVerificationEmail({ EMAIL_PROVIDER: "apimailer" }, "person@example.com", "123456", async () => json({})),
    /APIMAILER_API_TOKEN/
  );
  await assert.rejects(
    sendVerificationEmail({
      EMAIL_PROVIDER: "apimailer",
      APIMAILER_API_TOKEN: "test-token"
    }, "person@example.com", "123456", async () => json({ error: "unauthorized" }, 401)),
    /APIMailer returned HTTP 401/
  );
});

test("Resend remains the default email provider unless APIMailer is explicitly selected", async () => {
  let requestUrl = "";
  let payload;
  await sendVerificationEmail({
    RESEND_API_KEY: "resend-test-key",
    FROM_EMAIL: "Novita Translate <verify@example.com>"
  }, "person@example.com", "123456", async (url, init) => {
    requestUrl = String(url);
    payload = JSON.parse(init.body);
    return json({ id: "resend-test" });
  });
  assert.equal(requestUrl, "https://api.resend.com/emails");
  assert.equal(payload.from, "Novita Translate <verify@example.com>");
  assert.deepEqual(payload.to, ["person@example.com"]);
});


test("console email provider exposes verification code only in explicitly enabled development mode", async () => {
  const originalLog = console.log;
  const logs = [];
  console.log = (...args) => logs.push(args);
  try {
    await sendVerificationEmail({
      EMAIL_PROVIDER: "console",
      APP_ENV: "development",
      ENABLE_DEV_EMAIL_CODES: "true"
    }, "person@example.com", "123456");
    assert.equal(logs.length, 1);
    assert.equal(logs[0][1].to, "person@example.com");
    assert.equal(logs[0][1].code, "123456");
  } finally {
    console.log = originalLog;
  }
});

test("console email provider refuses to run unless development mode is explicitly enabled", async () => {
  await assert.rejects(
    sendVerificationEmail({
      EMAIL_PROVIDER: "console",
      APP_ENV: "production",
      ENABLE_DEV_EMAIL_CODES: "true"
    }, "person@example.com", "123456"),
    /only in explicitly enabled development mode/
  );
  await assert.rejects(
    sendVerificationEmail({
      EMAIL_PROVIDER: "console",
      APP_ENV: "development"
    }, "person@example.com", "123456"),
    /only in explicitly enabled development mode/
  );
});
