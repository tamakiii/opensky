const { endpoint } = require("./local-services");

// What a person who isn't looking at the screen needs to hear. A request that
// worked says so on the screen; a reply, a question or a stop is spoken.
const spoken = ["reply", "notice", "paused", "missed", "note"];
function spokenText(kind, data) {
  if (!spoken.includes(kind) || !data) return "";
  const text =
    typeof data === "string"
      ? data
      : [data.title, data.text].filter((part) => typeof part === "string").join(". ");
  return clip(text.replace(/[*_`#>]/g, "").replace(/\s+/g, " ").trim());
}
// A long answer stays on the screen; the first sentences are enough to hear.
function clip(text, limit = 400) {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "));
  return end > 0 ? cut.slice(0, end + 1) : cut;
}
// Kokoro-FastAPI's OpenAI route on this computer's loopback.
async function synthesize(text, { request = fetch, signal } = {}) {
  const response = await request(endpoint("speak") + "/v1/audio/speech", {
    method: "POST",
    redirect: "error",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "kokoro",
      input: text,
      voice: "af_heart",
      response_format: "wav",
    }),
  });
  if (!response.ok) throw Error("Speech synthesis returned " + response.status);
  return new Uint8Array(await response.arrayBuffer());
}
module.exports = { spokenText, synthesize };
