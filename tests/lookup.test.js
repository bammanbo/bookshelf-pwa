"use strict";

/**
 * Local tests for api/lookup.js — no network and no npm dependencies.
 * Run: node --test tests/
 *
 * Starts the serverless handler on a local HTTP server with the built-in fetch mocked
 * (upstream Kakao / National Library / Open Library calls are intercepted).
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

const handler = require("../api/lookup.js");
const { lookupBook, parsePageCount, cleanIsbn } = handler;

const realFetch = globalThis.fetch;
const ENV_KEYS = ["KAKAO_REST_API_KEY", "NL_CERT_KEY"];

function saveEnv() {
  const saved = {};
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  return () => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  };
}

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function installMockFetch(routes) {
  globalThis.fetch = async (url, options = {}) => {
    const u = String(url);
    for (const [needle, responder] of routes) {
      if (u.includes(needle)) {
        const out = typeof responder === "function" ? responder(u, options) : responder;
        if (out instanceof Error) throw out;
        return out;
      }
    }
    throw new Error("unexpected fetch: " + u);
  };
}

async function withServer(fn) {
  const server = http.createServer((req, res) => handler(req, res));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    return await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    globalThis.fetch = realFetch;
  }
}

const KAKAO_DOC = {
  title: "소년이 <b>온다</b>",
  contents: "한 소년이 겪는 <b>폭력</b>의 기억…",
  url: "https://search.daum.net/search?w=book&q=1",
  isbn: "9788936434120 8936434120",
  datetime: "2014-05-01T00:00:00.000+09:00",
  authors: ["한강"],
  publisher: "창비",
  translators: [],
  thumbnail: "http://search1.kakaocdn.net/thumb/R120x174.q85/?fname=test.jpg",
};

const OL_ISBN_ENTRY = {
  title: "소년이 온다",
  authors: [{ name: "한강" }],
  publishers: [{ name: "창비" }],
  publish_date: "2014",
  number_of_pages: 264,
  description: "한 소년이 겪는 폭력의 기억",
  cover: { large: "https://covers.openlibrary.org/b/id/1-L.jpg" },
  url: "https://openlibrary.org/books/OL1M",
};

function olBooksResponse(url) {
  const key = new URL(url).searchParams.get("bibkeys");
  return jsonResponse(key ? { [key]: OL_ISBN_ENTRY } : {});
}

test("helpers: ISBN cleanup and page parsing", () => {
  assert.equal(cleanIsbn("978-89-364-3412-0"), "9788936434120");
  assert.equal(cleanIsbn("ISBN 9788936434120 (창비)"), "9788936434120");
  assert.equal(cleanIsbn("8936434128"), "8936434128");
  assert.equal(parsePageCount("320 p."), 320);
  assert.equal(parsePageCount("1책(280 p.)"), 280);
  assert.equal(parsePageCount("xii, 311 p."), 311);
  assert.equal(parsePageCount("1,234 p"), 1234);
  assert.equal(parsePageCount(""), 0);
  assert.equal(parsePageCount(null), 0);
});

test("ISBN lookup: Kakao main + National Library page enrichment", async () => {
  const restore = saveEnv();
  process.env.KAKAO_REST_API_KEY = "test-kakao-key";
  process.env.NL_CERT_KEY = "test-nl-key";
  let kakaoAuth = "";
  let nlUrl = "";
  installMockFetch([
    ["dapi.kakao.com/v3/search/book", (u, opts) => {
      kakaoAuth = opts.headers.Authorization;
      return jsonResponse({ documents: [KAKAO_DOC] });
    }],
    ["nl.go.kr/seoji/SearchApi.do", (u) => {
      nlUrl = u;
      return jsonResponse({ docs: [{ PAGE: "320 p." }] });
    }],
  ]);

  try {
    await withServer(async (base) => {
      const res = await realFetch(`${base}/api/lookup?isbn=978-89-364-3412-0`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("access-control-allow-origin"), "*");
      assert.match(res.headers.get("cache-control"), /s-maxage=86400/);
      assert.match(res.headers.get("cache-control"), /stale-while-revalidate=604800/);
      const data = await res.json();
      assert.equal(data.ok, true);
      // Unified schema: exactly these 10 keys
      assert.deepEqual(Object.keys(data.book).sort(), [
        "author", "cover_url", "description", "info_url", "isbn",
        "pub_date", "publisher", "source", "title", "total_pages",
      ].sort());
      assert.equal(data.book.title, "소년이 온다");
      assert.equal(data.book.author, "한강");
      assert.equal(data.book.publisher, "창비");
      assert.equal(data.book.pub_date, "2014-05-01");
      assert.equal(data.book.isbn, "9788936434120");
      assert.equal(data.book.description, "한 소년이 겪는 폭력의 기억…");
      assert.equal(data.book.total_pages, 320);
      assert.equal(data.book.cover_url, "https://search1.kakaocdn.net/thumb/R120x174.q85/?fname=test.jpg");
      assert.equal(data.book.source, "kakao");
      assert.equal(kakaoAuth, "KakaoAK test-kakao-key");
      assert.match(nlUrl, /cert_key=test-nl-key/);
      assert.match(nlUrl, /isbn=9788936434120/);
    });
  } finally {
    restore();
  }
});

test("ISBN lookup: no Kakao key → Open Library fallback (keyless)", async () => {
  const restore = saveEnv();
  delete process.env.KAKAO_REST_API_KEY;
  delete process.env.NL_CERT_KEY;
  let calledKakao = false;
  installMockFetch([
    ["dapi.kakao.com", () => { calledKakao = true; return jsonResponse({ documents: [] }); }],
    ["openlibrary.org/api/books", (u) => olBooksResponse(u)],
  ]);
  try {
    await withServer(async (base) => {
      const res = await realFetch(`${base}/api/lookup?isbn=9788936434120`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.ok, true);
      assert.equal(calledKakao, false);
      assert.equal(data.book.source, "openlibrary");
      assert.equal(data.book.title, "소년이 온다");
      assert.equal(data.book.total_pages, 264);
      assert.equal(data.book.cover_url, "https://covers.openlibrary.org/b/id/1-L.jpg");
      assert.equal(data.book.info_url, "https://openlibrary.org/books/OL1M");
    });
  } finally {
    restore();
  }
});

test("ISBN lookup: Kakao error falls back to Open Library", async () => {
  const restore = saveEnv();
  process.env.KAKAO_REST_API_KEY = "bad-key";
  delete process.env.NL_CERT_KEY;
  installMockFetch([
    ["dapi.kakao.com", () => jsonResponse({ msg: "invalid key" }, 401)],
    ["openlibrary.org/api/books", (u) => olBooksResponse(u)],
  ]);
  try {
    const result = await lookupBook({ isbn: "9788936434120", env: process.env });
    assert.equal(result.status, 200);
    assert.equal(result.body.book.source, "openlibrary");
  } finally {
    restore();
  }
});

test("ISBN lookup: not found in any source → 404", async () => {
  const restore = saveEnv();
  process.env.KAKAO_REST_API_KEY = "test-key";
  delete process.env.NL_CERT_KEY;
  installMockFetch([
    ["dapi.kakao.com", () => jsonResponse({ documents: [] })],
    ["openlibrary.org/api/books", () => jsonResponse({})],
  ]);
  try {
    await withServer(async (base) => {
      const res = await realFetch(`${base}/api/lookup?isbn=9780000000000`);
      assert.equal(res.status, 404);
      const data = await res.json();
      assert.equal(data.ok, false);
      assert.match(data.error, /찾지 못했어요/);
    });
  } finally {
    restore();
  }
});

test("Title search: Kakao returns multiple candidates with unified schema", async () => {
  const restore = saveEnv();
  process.env.KAKAO_REST_API_KEY = "test-key";
  installMockFetch([
    ["dapi.kakao.com/v3/search/book", (u) => {
      assert.match(u, /query=/);
      assert.doesNotMatch(u, /target=isbn/);
      return jsonResponse({
        documents: [
          KAKAO_DOC,
          { ...KAKAO_DOC, title: "소년이 온다 2", isbn: "9788936434137 8936434137" },
        ],
      });
    }],
  ]);
  try {
    await withServer(async (base) => {
      const res = await realFetch(`${base}/api/lookup?q=${encodeURIComponent("소년이 온다")}`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.ok, true);
      assert.equal(data.items.length, 2);
      assert.equal(data.items[1].title, "소년이 온다 2");
      assert.equal(data.items[1].isbn, "9788936434137");
      assert.equal(data.items[0].source, "kakao");
    });
  } finally {
    restore();
  }
});

test("Title search: no Kakao key → Open Library search fallback", async () => {
  const restore = saveEnv();
  delete process.env.KAKAO_REST_API_KEY;
  installMockFetch([
    ["openlibrary.org/search.json", () => jsonResponse({
      docs: [{
        key: "/works/OL1W",
        title: "The Vegetarian",
        author_name: ["Han Kang"],
        publisher: ["Portobello Books"],
        first_publish_year: 2015,
        isbn: ["9781846275989", "1846275989"],
        cover_i: 12345,
        number_of_pages_median: 188,
      }],
    })],
  ]);
  try {
    await withServer(async (base) => {
      const res = await realFetch(`${base}/api/lookup?q=vegetarian`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.ok, true);
      assert.equal(data.items.length, 1);
      const item = data.items[0];
      assert.equal(item.source, "openlibrary");
      assert.equal(item.title, "The Vegetarian");
      assert.equal(item.author, "Han Kang");
      assert.equal(item.isbn, "9781846275989");
      assert.equal(item.total_pages, 188);
      assert.equal(item.cover_url, "https://covers.openlibrary.org/b/id/12345-L.jpg");
      assert.equal(item.info_url, "https://openlibrary.org/works/OL1W");
    });
  } finally {
    restore();
  }
});

test("Validation & HTTP methods", async () => {
  await withServer(async (base) => {
    const bad = await realFetch(`${base}/api/lookup?isbn=12345`);
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).ok, false);

    const empty = await realFetch(`${base}/api/lookup`);
    assert.equal(empty.status, 400);

    const opt = await realFetch(`${base}/api/lookup`, { method: "OPTIONS" });
    assert.equal(opt.status, 204);
    assert.equal(opt.headers.get("access-control-allow-origin"), "*");

    const post = await realFetch(`${base}/api/lookup`, { method: "POST" });
    assert.equal(post.status, 405);
    assert.equal((await post.json()).ok, false);
  });
});
