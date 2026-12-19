const test = require("node:test");
const assert = require("node:assert/strict");
const { spokenText, synthesize } = require("../app/speak");

test("a reply, a stop and a question are spoken; a request that worked is not", () => {
  assert.equal(spokenText("done", "Done"), "");
  assert.equal(spokenText("reply", "The **Issues** tab\nis open."), "The Issues tab is open.");
  assert.equal(
    spokenText("notice", { title: "Paused", text: "The target changed. Ask again." }),
    "Paused. The target changed. Ask again.",
  );
  const long = "One sentence here. ".repeat(40);
  assert.ok(spokenText("reply", long).length <= 400);
  assert.ok(spokenText("reply", long).endsWith("."));
});

test("speech comes from Kokoro's route on the loopback, as WAV", async () => {
  let sent;
  const audio = await synthesize("Hello.", {
    request: async (url, options) => {
      sent = { url, ...options, body: JSON.parse(options.body) };
      return { ok: true, arrayBuffer: async () => new Uint8Array([1, 2]).buffer };
    },
  });
  assert.equal(sent.url, "http://127.0.0.1:8252/v1/audio/speech");
  assert.equal(sent.redirect, "error");
  assert.deepEqual(sent.body, { model: "kokoro", input: "Hello.", voice: "af_heart", response_format: "wav" });
  assert.deepEqual([...audio], [1, 2]);
});
