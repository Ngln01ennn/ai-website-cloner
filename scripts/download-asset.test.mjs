import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import dns from "node:dns/promises";
import { link, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { downloadAssets } from "./download-asset.mjs";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6G0sAAAAASUVORK5CYII=", "base64");
const script = fileURLToPath(new URL("./download-asset.mjs", import.meta.url));
const originalHttpGet = http.get;
const manifest = (filename = "images/photo.png", url = "https://assets.example/photo.png") => ({
  site: "example-com", assets: [{ filename, url }],
});

async function fixture(t, handler = (_req, res) => {
  res.writeHead(200, { "Content-Type": "image/png" });
  res.end(PNG);
}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "asset-download-"));
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  const requests = [];
  const lookups = [];
  // Test-only wire redirection: the utility validates/pins a fake public DNS
  // answer, then this wrapper maps the socket to our loopback fixture.
  // Tests never contact public addresses, metadata or real private services.
  const get = (url, options, callback) => {
    let pinned;
    options.lookup(url.hostname, { all: true }, (error, answers) => {
      assert.ifError(error);
      pinned = answers;
    });
    let single;
    options.lookup(url.hostname, {}, (error, address, family) => {
      assert.ifError(error);
      single = { address, family };
    });
    assert.deepEqual(pinned, [single]);
    assert.ok(pinned[0].address === "93.184.216.34" || pinned[0].address === "2606:4700:4700::1111");
    assert.equal(options.agent, false);
    assert.equal(options.headers.Cookie, undefined);
    assert.equal(options.headers.Authorization, undefined);
    assert.deepEqual(Object.keys(options.headers).map((key) => key.toLowerCase()).sort(),
      ["accept", "accept-encoding"]);
    requests.push({ url: url.href, options, pinned });
    const local = new URL(url);
    local.protocol = "http:";
    local.hostname = "127.0.0.1";
    local.port = String(server.address().port);
    return originalHttpGet(local, { ...options, lookup: undefined }, callback);
  };
  t.mock.method(http, "get", get);
  t.mock.method(https, "get", get);
  return {
    root, requests, lookups,
    lookup: async (host, options) => {
      lookups.push({ host, options });
      return [{ address: "93.184.216.34", family: 4 }];
    },
    target: path.join(root, "public", "sites", "example-com", "images", "photo.png"),
  };
}

test("public API downloads a pinned public response under the explicit site path", async (t) => {
  const f = await fixture(t);
  const saved = await downloadAssets(manifest(), f);
  assert.deepEqual(saved, [path.join("public", "sites", "example-com", "images", "photo.png")]);
  assert.deepEqual(await readFile(f.target), PNG);
  assert.deepEqual(await readdir(path.dirname(f.target)), ["photo.png"]);
  assert.deepEqual(f.lookups, [{ host: "assets.example", options: { all: true, verbatim: true } }]);
  assert.equal(f.requests.length, 1);
});

test("rejects traversal, absolute, Windows drive/UNC/device/ADS and cmd filenames before network", async (t) => {
  const f = await fixture(t);
  for (const filename of [
    "../evil.png", "a/../../evil.png", "/tmp/evil.png", "a//b.png", "./b.png", "a/./b.png",
    "C:/evil.png", "C:evil.png", "\\\\host\\share\\evil.png", "//host/share/evil.png",
    "\\\\?\\C:\\evil.png", "..\\evil.png", "a\\b.png", "a.png:evil", "a.png::$DATA",
    "CON.png", "nul.png", "aux/test.png", "prn.png", "LPT1.png", "COM9.png", "conin$.png",
    "name./photo.png", "name /photo.png", "photo.png.", ".hidden.png", "a\u0000.png",
    "a&whoami.png", "a|whoami.png", "a%PATH%.png", "a^b.png", "a\"b.png", "a;b.png",
  ]) await assert.rejects(downloadAssets(manifest(filename), f), /safe relative|Unsupported/);
  for (const site of ["../x", "/x", "C:", "CON", "con", "aux", "lpt1", "has space", "has.dot", "-x", "x-"]) {
    await assert.rejects(downloadAssets({ ...manifest(), site }, f), /safe lowercase/);
  }
  assert.equal(f.requests.length, 0);
  assert.deepEqual(await readdir(f.root), []);
});

test("public IP literals are pinned without DNS; trusted limit overrides cannot raise caps", async (t) => {
  const f = await fixture(t);
  await downloadAssets(manifest("photo.png", "http://93.184.216.34/photo"), {
    ...f, lookup: async () => { throw new Error("IP literals must not resolve again"); },
  });
  assert.equal(f.requests.length, 1);
  for (const limits of [{ maxBytes: 10 * 1024 * 1024 + 1 }, { maxBytes: 0 },
    { timeoutMs: 30001 }, { timeoutMs: 0 }, { timeoutMs: 1.5 }]) {
    await assert.rejects(downloadAssets(manifest(), { ...f, ...limits }), /Limit overrides/);
  }
});

test("default resolver uses A/AAAA and cancels stalled DNS work at the shared deadline", async (t) => {
  const f = await fixture(t);
  const calls = [];
  t.mock.method(dns.Resolver.prototype, "resolve4", async (host) => {
    calls.push(["A", host]);
    return ["93.184.216.34"];
  });
  t.mock.method(dns.Resolver.prototype, "resolve6", async (host) => {
    calls.push(["AAAA", host]);
    throw Object.assign(new Error("No AAAA"), { code: "ENODATA" });
  });
  await downloadAssets(manifest(), { root: f.root });
  assert.deepEqual(calls, [["A", "assets.example"], ["AAAA", "assets.example"]]);
  const rejects = [];
  let cancellations = 0;
  t.mock.method(dns.Resolver.prototype, "resolve4", () => new Promise((_, reject) => rejects.push(reject)));
  t.mock.method(dns.Resolver.prototype, "resolve6", () => new Promise((_, reject) => rejects.push(reject)));
  t.mock.method(dns.Resolver.prototype, "cancel", () => {
    cancellations++;
    for (const reject of rejects) reject(Object.assign(new Error("Cancelled"), { code: "ECANCELLED" }));
  });
  await assert.rejects(downloadAssets(manifest("other.png"), {
    root: f.root, timeoutMs: 50,
  }), /deadline/);
  assert.ok(cancellations >= 1);
  assert.equal(f.requests.length, 1);
});

test("supported binary types require matching extensions, MIME and format headers", async (t) => {
  for (const [extension, mime, bytes] of [
    ["png", "image/png", PNG],
    ["jpg", "image/jpeg", Buffer.from("ffd8ff", "hex")],
    ["jpeg", "image/jpeg", Buffer.from("ffd8ff", "hex")],
    ["gif", "image/gif", Buffer.from("GIF89a")],
    ["webp", "image/webp", Buffer.from("RIFF0000WEBP")],
    ["avif", "image/avif", Buffer.from("0000ftypavif")],
    ["woff", "font/woff", Buffer.from("wOFF")],
    ["woff2", "font/woff2", Buffer.from("wOF2")],
    ["ttf", "font/ttf", Buffer.from("00010000", "hex")],
    ["otf", "font/otf", Buffer.from("OTTO")],
    ["mp3", "audio/mpeg", Buffer.from("ID3")],
    ["mp4", "video/mp4", Buffer.from("0000ftypisom")],
    ["webm", "video/webm", Buffer.from("1a45dfa3", "hex")],
    ["ogg", "audio/ogg", Buffer.from("OggS")],
    ["wav", "audio/wav", Buffer.from("RIFF0000WAVE")],
  ]) await t.test(extension, async (st) => {
    // Header samples test classification, not complete decoder-valid media.
    const f = await fixture(st, (_req, res) => {
      res.writeHead(200, { "Content-Type": mime });
      res.end(bytes);
    });
    const [saved] = await downloadAssets(manifest(`file.${extension}`), f);
    assert.deepEqual(await readFile(path.join(f.root, saved)), bytes);
  });
});

test("validates all entries and case-insensitive collisions before any writes", async (t) => {
  const f = await fixture(t);
  await assert.rejects(downloadAssets({ site: "example-com", assets: [
    ...manifest().assets, { filename: "IMAGES/PHOTO.PNG", url: "https://assets.example/other" },
  ] }, f), /Duplicate/);
  await assert.rejects(downloadAssets({ site: "example-com", assets: [
    ...manifest().assets, { filename: "../bad.png", url: "https://assets.example/other" },
  ] }, f), /safe relative/);
  for (const assets of [[], Array(51).fill(manifest().assets[0])]) {
    await assert.rejects(downloadAssets({ site: "example-com", assets }, f), /1 to 50/);
  }
  assert.deepEqual(await readdir(f.root), []);
  assert.equal(f.requests.length, 0);
});

test("rejects nonpublic IP literals, encodings, schemes and URL credentials without transport", async (t) => {
  const f = await fixture(t);
  for (const url of [
    "http://localhost/a", "http://x.localhost/a", "http://localhost./a",
    "http://127.0.0.1/a", "http://127.1/a", "http://2130706433/a", "http://0x7f000001/a",
    "http://0.0.0.0/a", "http://10.0.0.1/a", "http://172.16.0.1/a", "http://192.168.1.1/a",
    "http://169.254.169.254/latest/meta-data/", "http://100.100.100.200/a",
    "http://192.0.0.1/a", "http://192.0.2.1/a", "http://198.18.0.1/a", "http://198.51.100.1/a",
    "http://203.0.113.1/a", "http://224.0.0.1/a", "http://240.0.0.1/a",
    "http://[::1]/a", "http://[::]/a", "http://[::ffff:127.0.0.1]/a",
    "http://[fe80::1]/a", "http://[fc00::1]/a", "http://[ff02::1]/a", "http://[64:ff9b::7f00:1]/a",
    "http://[2001:db8::1]/a", "http://[2002:7f00:1::]/a", "http://[2001::1]/a", "http://[3fff::1]/a",
    "file:///etc/passwd", "ftp://assets.example/a", "data:image/png,hi", "javascript:alert(1)",
    "https://user:password@assets.example/a", "https://user@assets.example/a",
    "https://assets.example\\evil/a", "https://assets.example/\n",
  ]) await assert.rejects(downloadAssets(manifest("photo.png", url), f), /public|HTTP|Invalid URL/, url);
  assert.equal(f.requests.length, 0);
});

test("rejects private, mixed public/private, reserved or empty DNS results", async (t) => {
  const f = await fixture(t);
  for (const answers of [
    [], [{ address: "127.0.0.1", family: 4 }], [{ address: "169.254.169.254", family: 4 }],
    [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.1", family: 4 }],
    [{ address: "::ffff:169.254.169.254", family: 6 }], [{ address: "not-an-IP", family: 4 }],
  ]) await assert.rejects(downloadAssets(manifest(), { ...f, lookup: async () => answers }), /public unicast/);
  assert.equal(f.requests.length, 0);
});

test("pins public IPv6 and follows cross-origin redirects without propagating cookies", async (t) => {
  const f = await fixture(t, (req, res) => {
    if (req.url === "/photo.png") {
      res.writeHead(302, { Location: "https://other.example/final", "Set-Cookie": "session=secret" });
      res.end();
    } else {
      assert.equal(req.headers.cookie, undefined);
      assert.equal(req.headers.authorization, undefined);
      res.writeHead(200, { "Content-Type": "image/png; charset=binary" });
      res.end(PNG);
    }
  });
  await downloadAssets(manifest(), { ...f, lookup: async (host) => {
    f.lookups.push(host);
    return [{ address: "2606:4700:4700::1111", family: 6 }];
  } });
  assert.deepEqual(f.lookups, ["assets.example", "other.example"]);
  assert.equal(f.requests.length, 2);
  assert.deepEqual(await readFile(f.target), PNG);
});

test("each redirect revalidates DNS and blocks rebinding to metadata/private", async (t) => {
  const f = await fixture(t, (_req, res) => {
    res.writeHead(302, { Location: "/again" });
    res.end();
  });
  let calls = 0;
  await assert.rejects(downloadAssets(manifest(), { ...f, lookup: async () => {
    calls++;
    return [{ address: calls === 1 ? "93.184.216.34" : "169.254.169.254", family: 4 }];
  } }), /public unicast/);
  assert.equal(calls, 2);
  assert.equal(f.requests.length, 1);
});

test("rejects redirect schemes, private literals, credentials and excess redirects", async (t) => {
  for (const location of ["file:///etc/passwd", "data:text/html,hi", "ftp://assets.example/a",
    "http://169.254.169.254/latest/", "http://[::1]/", "https://u:p@other.example/a"]) {
    await t.test(location, async (st) => {
      const f = await fixture(st, (_req, res) => {
        res.writeHead(302, { Location: location });
        res.end();
      });
      await assert.rejects(downloadAssets(manifest(), f), /HTTP|public/);
      assert.equal(f.requests.length, 1);
    });
  }
  await t.test("redirect loop is bounded", async (st) => {
    const f = await fixture(st, (_req, res) => {
      res.writeHead(302, { Location: "/loop" });
      res.end();
    });
    await assert.rejects(downloadAssets(manifest(), f), /Redirect limit/);
    assert.equal(f.requests.length, 6);
  });
});

test("blocks active extensions, MIME mismatches and disguised HTML/SVG by file header", async (t) => {
  const f = await fixture(t);
  for (const extension of ["svg", "html", "js", "mjs", "css", "exe", "json"]) {
    await assert.rejects(downloadAssets(manifest(`file.${extension}`), f), /Unsupported/);
  }
  assert.equal(f.requests.length, 0);
  for (const [type, body] of [
    ["text/html", PNG], ["image/svg+xml", PNG], ["application/octet-stream", PNG],
    ["image/png", Buffer.from("<html><script>alert(1)</script></html>")],
    ["image/png", Buffer.from("<svg onload='alert(1)'/>")],
  ]) await t.test(type + body.length, async (st) => {
    const g = await fixture(st, (_req, res) => {
      res.writeHead(200, { "Content-Type": type });
      res.end(body);
    });
    await assert.rejects(downloadAssets(manifest(), g), /content type|File header/);
    assert.deepEqual(await readdir(path.dirname(g.target)), []);
  });
});

test("bounds advertised size, chunked bytes, compression and error bodies", async (t) => {
  for (const mode of ["length", "chunked", "encoding", "status"]) {
    await t.test(mode, async (st) => {
      const f = await fixture(st, (_req, res) => {
        const headers = { "Content-Type": "image/png" };
        if (mode === "length") headers["Content-Length"] = "999999999";
        if (mode === "encoding") headers["Content-Encoding"] = "gzip";
        res.writeHead(mode === "status" ? 404 : 200, headers);
        res.write(PNG);
        res.end(Buffer.alloc(100));
      });
      await assert.rejects(downloadAssets(manifest(), { ...f, maxBytes: 32 }), /byte limit|Compressed|HTTP 200/);
      assert.deepEqual(await readdir(path.dirname(f.target)), []);
    });
  }
});

test("total deadline covers stalled body, headers and DNS without external calls", async (t) => {
  for (const mode of ["body", "headers", "dns"]) await t.test(mode, async (st) => {
    const f = await fixture(st, (_req, res) => {
      if (mode === "body") {
        res.writeHead(200, { "Content-Type": "image/png" });
        res.write(PNG);
      }
    });
    await assert.rejects(downloadAssets(manifest(), {
      ...f, timeoutMs: 50, ...(mode === "dns" ? { lookup: () => new Promise(() => {}) } : {}),
    }), /deadline|aborted/i);
    assert.deepEqual(await readdir(path.dirname(f.target)), []);
  });
});

test("oversized response headers fail closed without a published or temporary file", async (t) => {
  const f = await fixture(t, (_req, res) => {
    res.writeHead(200, { "Content-Type": "image/png", "X-Oversized": "x".repeat(20 * 1024) });
    res.end(PNG);
  });
  await assert.rejects(downloadAssets(manifest(), f), /Header overflow/);
  assert.deepEqual(await readdir(path.dirname(f.target)), []);
});

test("refuses existing files and hardlinks without network or clobber", async (t) => {
  const f = await fixture(t);
  await mkdir(path.dirname(f.target), { recursive: true });
  const outside = path.join(f.root, "canary");
  await writeFile(outside, "keep me");
  await link(outside, f.target);
  await assert.rejects(downloadAssets(manifest(), f), /already exists/);
  assert.equal(await readFile(outside, "utf8"), "keep me");
  assert.equal(f.requests.length, 0);
});

test("rejects every symlink/junction ancestor without writing outside", async (t) => {
  for (const parts of [["public"], ["public", "sites"], ["public", "sites", "example-com"],
    ["public", "sites", "example-com", "images"]]) await t.test(parts.join("/"), async (st) => {
    const f = await fixture(st);
    const outside = path.join(f.root, "outside");
    await mkdir(outside);
    const destination = path.join(f.root, ...parts);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(outside, destination, process.platform === "win32" ? "junction" : "dir");
    await assert.rejects(downloadAssets(manifest(), f), /symlinks\/junctions/);
    assert.deepEqual(await readdir(outside), []);
    assert.equal(f.requests.length, 0);
  });
});

test("rejects dangling target symlink without following it", async (t) => {
  const f = await fixture(t);
  await mkdir(path.dirname(f.target), { recursive: true });
  try {
    await symlink(path.join(f.root, "outside.png"), f.target, "file");
  } catch (error) {
    if (process.platform === "win32" && error.code === "EPERM") {
      t.skip("Windows file symlinks need developer mode/elevation; junction ancestors tested separately");
      return;
    }
    throw error;
  }
  await assert.rejects(downloadAssets(manifest(), f), /already exists/);
  assert.equal(f.requests.length, 0);
});

test("publication is atomic no-clobber if a destination appears during the request", async (t) => {
  let target;
  const f = await fixture(t, async (_req, res) => {
    await writeFile(target, "concurrent file");
    res.writeHead(200, { "Content-Type": "image/png" });
    res.end(PNG);
  });
  target = f.target;
  await assert.rejects(downloadAssets(manifest(), f), { code: "EEXIST" });
  assert.equal(await readFile(target, "utf8"), "concurrent file");
  assert.deepEqual(await readdir(path.dirname(target)), ["photo.png"]);
});

test("CLI consumes bounded JSON data, not shell arguments; help is portable", async (t) => {
  const f = await fixture(t);
  const input = path.join(f.root, "manifest with spaces & chars.json");
  await writeFile(input, JSON.stringify(manifest("image.png", "file:///etc/passwd")));
  const run = (args) => spawnSync(process.execPath, [script, ...args], {
    cwd: f.root, encoding: "utf8", shell: false, timeout: 5000,
  });
  let result = run([input]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Only HTTP/);
  result = run(["--help"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Usage:.*assets.json/);
  result = run([]);
  assert.equal(result.status, 1);
  await writeFile(input, Buffer.alloc(65537, " "));
  result = run([input]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /64 KiB/);
  await writeFile(input, "{broken json");
  result = run([input]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Download failed/);
  assert.deepEqual((await readdir(f.root)).filter((name) => name !== path.basename(input)), []);
});
