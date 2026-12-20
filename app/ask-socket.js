"use strict";
// A program on the same desktop, such as a voice assistant, hands Opensky a
// request and hears back what became of it: each line it sends and receives
// is one JSON object. It sends {"request": "..."}; Opensky answers with
// {"type": "status"|"review"|"reviewed", "text": ...} while it works and ends
// with {"type": "end", "kind": ..., "text": ...}, then closes. Approval stays
// on the screen: nothing sent here can allow a click or typing.
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const MAX_LINE = 4096;
const MAX_REQUEST = 500;

function socketPath(env = process.env) {
  const dir = env.XDG_RUNTIME_DIR;
  if (!dir || !path.isAbsolute(dir)) return null;
  return path.join(dir, "opensky", "ask.sock");
}

function readRequest(line) {
  let value;
  try {
    value = JSON.parse(line);
  } catch {
    return { error: "The request is not JSON." };
  }
  const request =
    value && typeof value.request === "string" ? value.request.trim() : "";
  if (!request) return { error: "There is no request." };
  if (request.length > MAX_REQUEST)
    return { error: `The request is longer than ${MAX_REQUEST} characters.` };
  return { request };
}

function createAsker(socket) {
  let open = true;
  const send = (event) => {
    if (!open) return;
    socket.write(JSON.stringify(event) + "\n");
  };
  return {
    get open() {
      return open && !socket.destroyed;
    },
    send(type, text = "") {
      send({ type, text: String(text || "") });
    },
    end(kind, text = "") {
      send({ type: "end", kind, text: String(text || "") });
      open = false;
      socket.end();
    },
  };
}

function listenForAsks({ file, onAsk, fsys = fs }) {
  const dir = path.dirname(file);
  fsys.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fsys.chmodSync(dir, 0o700);
  try {
    fsys.unlinkSync(file);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const server = net.createServer((socket) => {
    socket.setEncoding("utf8");
    let buffered = "";
    let taken = false;
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      if (taken) return;
      buffered += chunk;
      const newline = buffered.indexOf("\n");
      if (newline < 0) {
        if (buffered.length > MAX_LINE) {
          taken = true;
          createAsker(socket).end("refused", "The request is too long.");
        }
        return;
      }
      taken = true;
      const asker = createAsker(socket);
      const { request, error } = readRequest(buffered.slice(0, newline));
      if (error) return asker.end("refused", error);
      onAsk(request, asker);
    });
  });
  const previous = process.umask(0o177);
  try {
    server.listen(file);
  } finally {
    process.umask(previous);
  }
  return {
    server,
    close() {
      server.close();
      try {
        fsys.unlinkSync(file);
      } catch {}
    },
  };
}

// What an ending says, in the words the bar shows.
function endText(data) {
  if (typeof data === "string") return data;
  if (!data || typeof data !== "object") return "";
  return [data.title, data.text]
    .filter((part) => typeof part === "string" && part)
    .join(". ");
}

// The one request that a program is waiting on. Another request, from the
// bar or from another program, ends it as replaced.
function createAskers() {
  let current = null;
  let pending = null;
  return {
    hold(asker) {
      pending = asker;
    },
    started() {
      const next = pending;
      pending = null;
      if (current && current !== next && current.open)
        current.end("replaced", "Another request started.");
      current = next;
    },
    send(type, text) {
      if (current?.open) current.send(type, text);
    },
    end(kind, text) {
      if (current?.open) current.end(kind, text);
      current = null;
    },
  };
}

module.exports = {
  socketPath,
  readRequest,
  listenForAsks,
  createAskers,
  endText,
  MAX_REQUEST,
};
