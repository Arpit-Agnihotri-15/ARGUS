import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/athena.js";
const origin = "https://argus-theta-three.vercel.app";
async function post(body, headers = { origin }) {
  const res = {
    setHeader() {},
    status(n) {
      this.code = n;
      return this;
    },
    json(data) {
      return { code: this.code, data };
    },
  };
  return handler({ method: "POST", headers, body }, res);
}
test("Athena input validation, provider boundary and quota", async (t) => {
  process.env.GEMINI_API_KEY = "mock";
  for (const k of [
    "ATHENA_CLIENT_TOKEN",
    "KV_REST_API_URL",
    "KV_REST_API_TOKEN",
  ])
    delete process.env[k];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const body = JSON.parse(options.body);
    assert.ok(!JSON.stringify(body).includes("private-subject"));
    assert.ok(!JSON.stringify(body.systemInstruction).includes("warning"));
    return Response.json({
      candidates: [{ content: { parts: [{ text: "Mock reply" }] } }],
    });
  });
  assert.equal((await post({}, {})).code, 403);
  assert.equal((await post("null")).code, 400);
  assert.equal((await post({ question: "a".repeat(13000) })).code, 413);
  const result = await post({
    question: "help",
    evidence: { subject: "private-subject", riskLabels: ["warning"] },
  });
  assert.equal(result.data.answer, "Mock reply");
  for (let i = 0; i < 17; i++) await post({});
  assert.equal((await post({})).code, 429);
});
test("optional server credentials and distributed quota fail closed", async (t) => {
  process.env.GEMINI_API_KEY = "mock";
  process.env.ATHENA_CLIENT_TOKEN = "test";
  process.env.KV_REST_API_URL = "https://example.invalid";
  process.env.KV_REST_API_TOKEN = "quota";
  const headers = { origin, authorization: "Bearer test" };
  assert.equal((await post({ question: "help" })).code, 401);
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json([{ result: 21 }, { result: 1 }]),
  );
  assert.equal((await post({ question: "help" }, headers)).code, 429);
  mock.mock.mockImplementation(async () =>
    Response.json({ error: "down" }, { status: 503 }),
  );
  assert.equal((await post({ question: "help" }, headers)).code, 503);
});
