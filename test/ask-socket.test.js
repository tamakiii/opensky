"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const {
  socketPath,
  readRequest,
  listenForAsks,
  createAskers,
  endText,
} = require("../app/ask-socket");

function tempFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-ask-"));
  return { dir, file: path.join(dir, "opensky", "ask.sock") };
}

function exchange(file, line) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(file);
    let data = "";
    socket.setEncoding("utf8");
    socket.on("connect", () => socket.write(line));
    socket.on("data", (chunk) => (data += chunk));
    socket.on("end", () =>
      resolve(
        data
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l)),
      ),
    );
    socket.on("error", reject);
  });
}

test("the socket lives in the runtime directory", () => {
  assert.equal(
    socketPath({ XDG_RUNTIME_DIR: "/run/user/1000" }),
    "/run/user/1000/opensky/ask.sock",
  );
  assert.equal(socketPath({}), null);
  assert.equal(socketPath({ XDG_RUNTIME_DIR: "relative" }), null);
});

test("a request is a trimmed, bounded string", () => {
  assert.deepEqual(readRequest('{"request":" open files "}'), {
    request: "open files",
  });
  assert.ok(readRequest("nope").error);
  assert.ok(readRequest('{"request":""}').error);
  assert.ok(readRequest('{"request":3}').error);
  assert.ok(readRequest(JSON.stringify({ request: "a".repeat(501) })).error);
});

test("an ending says its title and text", () => {
  assert.equal(endText("Done"), "Done");
  assert.equal(
    endText({ title: "Paused", text: "You took over." }),
    "Paused. You took over.",
  );
  assert.equal(endText(null), "");
});

test("a program hears what became of its request", async () => {
  const { dir, file } = tempFile();
  const askers = createAskers();
  const asks = listenForAsks({
    file,
    onAsk(request, asker) {
      askers.hold(asker);
      askers.started();
      askers.send("status", "Opening " + request);
      askers.send("review", "Click Send?");
      askers.end("done", "Done");
    },
  });
  try {
    assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
    const events = await exchange(file, '{"request":"files"}\n');
    assert.deepEqual(events, [
      { type: "status", text: "Opening files" },
      { type: "review", text: "Click Send?" },
      { type: "end", kind: "done", text: "Done" },
    ]);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  } finally {
    asks.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an unreadable request is refused without running", async () => {
  const { dir, file } = tempFile();
  let ran = false;
  const asks = listenForAsks({ file, onAsk: () => (ran = true) });
  try {
    const events = await exchange(file, "not json\n");
    assert.equal(events.length, 1);
    assert.equal(events[0].type, "end");
    assert.equal(events[0].kind, "refused");
    assert.equal(ran, false);
  } finally {
    asks.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("another request replaces the one a program waits on", () => {
  const sent = [];
  const fake = (name) => {
    let open = true;
    return {
      get open() {
        return open;
      },
      send: (type, text) => sent.push([name, type, text]),
      end: (kind, text) => {
        sent.push([name, "end", kind, text]);
        open = false;
      },
    };
  };
  const askers = createAskers();
  askers.hold(fake("first"));
  askers.started();
  askers.send("status", "Looking");
  askers.started();
  askers.send("status", "Typing");
  askers.end("done", "Done");
  assert.deepEqual(sent, [
    ["first", "status", "Looking"],
    ["first", "end", "replaced", "Another request started."],
  ]);
});

test("a stop ends the request a program waits on", () => {
  const sent = [];
  const askers = createAskers();
  askers.hold({
    open: true,
    send() {},
    end: (kind, text) => sent.push([kind, text]),
  });
  askers.started();
  askers.end("stopped", "");
  askers.end("done", "Done");
  assert.deepEqual(sent, [["stopped", ""]]);
});
