"use strict";

/**
 * GET /api/lookup?isbn=9788936434120
 * GET /api/lookup?q=소년이 온다
 *
 * Book metadata lookup for the 공개 PWA "우리집 책장".
 * No npm dependencies — uses the built-in fetch available on Vercel Node.js (>= 18 / 20).
 *
 * Data source order (2026-12 status):
 *   1. Kakao Book Search API  (GET https://dapi.kakao.com/v3/search/book, header Authorization: KakaoAK ${KAKAO_REST_API_KEY})
 *        - Main source. Free tier: 30,000 calls/day, 3,000,000/month.
 *   2. National Library of Korea ISBN API (optional, only when NL_CERT_KEY is set)
 *        - Fills in page count (docs[0].PAGE) that Kakao does not return.
 *   3. Open Library (https://openlibrary.org) — keyless fallback so the app still works before a Kakao key is configured.
 *
 * Old sources retired: Aladin OpenAPI (ended 2026-10-30), Naver old Developers book search (ended 2026-07-31).
 *
 * Unified book schema returned in `book` / `items[]`:
 *   { title, author, publisher, pub_date, isbn, description, total_pages, cover_url, source, info_url }
 */

const KAKAO_BOOK_URL = "https://dapi.kakao.com/v3/search/book";
const NL_ISBN_URL = "https://www.nl.go.kr/seoji/SearchApi.do";
const OPENLIBRARY_BOOKS_URL = "https://openlibrary.org/api/books";
const OPENLIBRARY_SEARCH_URL = "https://openlibrary.org/search.json";

const UPSTREAM_TIMEOUT_MS = 4000;
const SUCCESS_CACHE_CONTROL = "public, s-maxage=86400, stale-while-revalidate=604800";

// ---------- small helpers ----------

function cleanIsbn(raw) {
  let s = String(raw || "").toUpperCase().replace(/[^0-9X]/g, "");
  const embedded = s.match(/97[89]\d{10}/);
  if (embedded) return embedded[0];
  return s;
}

function isValidIsbn(isbn) {
  return /^(97[89]\d{10}|\d{9}[\dX])$/.test(isbn);
}

function toHttps(url) {
  const s = String(url || "").trim();
  if (!s) return "";
  if (s.startsWith("//")) return "https:" + s;
  if (/^http:\/\//i.test(s)) return s.replace(/^http:\/\//i, "https://");
  if (/^https:\/\//i.test(s)) return s;
  return "";
}

function stripHtml(value) {
  return String(value || "")
    // block boundaries become a space; inline highlight tags (<b>, <strong>…) are removed without splitting words
    .replace(/<\s*(br|\/p|\/div|\/li)\s*\/?\s*>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function splitIsbnField(field) {
  const parts = String(field || "")
    .toUpperCase()
    .split(/\s+/)
    .map((p) => p.replace(/[^0-9X]/g, ""))
    .filter(Boolean);
  const isbn13 = parts.find((p) => /^97[89]\d{10}$/.test(p)) || "";
  const isbn10 = parts.find((p) => /^[0-9]{9}[0-9X]$/.test(p)) || "";
  return { isbn13, isbn10 };
}

function parsePubDate(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  const m = s.match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  return s.slice(0, 40);
}

function parsePageCount(value) {
  if (value === null || value === undefined) return 0;
  const s = String(value).replace(/,/g, "");
  // "320 p." / "320p" / "1책(320 p.)" → prefer the "<number> p" pattern
  const m = s.match(/(\d+)\s*p/i) || s.match(/(\d+)/);
  if (!m) return 0;
  const n = parseInt(m[1], 10);
  if (!Number.isFinite(n) || n <= 0 || n > 50000) return 0;
  return n;
}

function makeBook(fields) {
  const pages = Number(fields.total_pages);
  return {
    title: stripHtml(fields.title),
    author: stripHtml(fields.author),
    publisher: stripHtml(fields.publisher),
    pub_date: parsePubDate(fields.pub_date),
    isbn: String(fields.isbn || ""),
    description: stripHtml(fields.description),
    total_pages: Number.isFinite(pages) && pages > 0 ? Math.round(pages) : 0,
    cover_url: toHttps(fields.cover_url),
    source: String(fields.source || ""),
    info_url: String(fields.info_url || ""),
  };
}

async function fetchJson(fetchImpl, url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, { ...options, signal: controller.signal });
    if (!response || !response.ok) {
      const error = new Error(`upstream responded ${response ? response.status : "no response"}`);
      error.status = response ? response.status : 0;
      throw error;
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

// ---------- 1) Kakao Book Search API ----------

function kakaoDocToBook(doc) {
  if (!doc || typeof doc !== "object") return null;
  const title = stripHtml(doc.title);
  if (!title) return null;
  const { isbn13, isbn10 } = splitIsbnField(doc.isbn);
  const authors = Array.isArray(doc.authors) ? doc.authors.map(stripHtml).filter(Boolean) : [];
  const translators = Array.isArray(doc.translators) ? doc.translators.map(stripHtml).filter(Boolean) : [];
  let author = authors.join(", ");
  if (translators.length) {
    author = author ? `${author} (역: ${translators.join(", ")})` : translators.join(", ");
  }
  return makeBook({
    title,
    author,
    publisher: doc.publisher,
    pub_date: doc.datetime,
    isbn: isbn13 || isbn10,
    description: doc.contents,
    total_pages: 0,
    cover_url: doc.thumbnail,
    source: "kakao",
    info_url: doc.url,
  });
}

async function kakaoSearch({ isbn, q }, env, fetchImpl) {
  const key = String(env.KAKAO_REST_API_KEY || "").trim();
  if (!key) return null;

  const params = new URLSearchParams();
  if (isbn) {
    params.set("target", "isbn");
    params.set("query", isbn);
    params.set("size", "10");
  } else {
    params.set("query", q);
    params.set("size", "10");
  }
  const data = await fetchJson(fetchImpl, `${KAKAO_BOOK_URL}?${params.toString()}`, {
    headers: {
      Authorization: `KakaoAK ${key}`,
      Accept: "application/json",
    },
  });
  const docs = Array.isArray(data && data.documents) ? data.documents : [];
  return docs.map(kakaoDocToBook).filter(Boolean);
}

// ---------- 2) National Library of Korea ISBN API (optional page count) ----------

async function nationalLibraryPages(isbn, env, fetchImpl) {
  const key = String(env.NL_CERT_KEY || "").trim();
  if (!key || !isbn) return 0;

  const params = new URLSearchParams({
    cert_key: key,
    result_style: "json",
    page_no: "1",
    page_size: "5",
    isbn,
  });
  const data = await fetchJson(fetchImpl, `${NL_ISBN_URL}?${params.toString()}`, {
    headers: { Accept: "application/json" },
  });
  const docs = Array.isArray(data && data.docs) ? data.docs : [];
  for (const doc of docs) {
    const pages = parsePageCount(doc && doc.PAGE);
    if (pages > 0) return pages;
  }
  return 0;
}

// ---------- 3) Open Library (keyless fallback) ----------

function openLibraryEntryToBook(entry, isbn) {
  if (!entry || typeof entry !== "object") return null;
  const title = stripHtml(entry.title);
  if (!title) return null;
  const authors = Array.isArray(entry.authors)
    ? entry.authors.map((a) => stripHtml(a && a.name)).filter(Boolean)
    : [];
  const publishers = Array.isArray(entry.publishers)
    ? entry.publishers.map((p) => stripHtml(p && p.name)).filter(Boolean)
    : [];
  const description =
    typeof entry.description === "string"
      ? entry.description
      : (entry.description && entry.description.value) || "";
  const cover =
    (entry.cover && (entry.cover.large || entry.cover.medium || entry.cover.small)) || "";
  return makeBook({
    title,
    author: authors.join(", "),
    publisher: publishers.join(", "),
    pub_date: entry.publish_date,
    isbn: isbn || "",
    description,
    total_pages: parseInt(entry.number_of_pages, 10) || 0,
    cover_url: cover,
    source: "openlibrary",
    info_url: toHttps(entry.url) || `https://openlibrary.org/isbn/${isbn}`,
  });
}

async function openLibraryByIsbn(isbn, fetchImpl) {
  const bibkey = `ISBN:${isbn}`;
  const params = new URLSearchParams({ bibkeys: bibkey, format: "json", jscmd: "data" });
  const data = await fetchJson(fetchImpl, `${OPENLIBRARY_BOOKS_URL}?${params.toString()}`, {
    headers: { Accept: "application/json" },
  });
  const entry = data && data[bibkey];
  if (!entry) return null;
  return openLibraryEntryToBook(entry, isbn);
}

function openLibrarySearchDocToBook(doc) {
  if (!doc || typeof doc !== "object") return null;
  const title = stripHtml(doc.title);
  if (!title) return null;
  const authors = Array.isArray(doc.author_name) ? doc.author_name.slice(0, 3).map(stripHtml).filter(Boolean) : [];
  const publishers = Array.isArray(doc.publisher) ? doc.publisher.filter(Boolean).slice(0, 2) : [];
  const isbns = Array.isArray(doc.isbn) ? doc.isbn.map(String) : [];
  const isbn13 = isbns.find((i) => /^97[89]\d{10}$/.test(i)) || "";
  const isbn10 = isbns.find((i) => /^[0-9]{9}[0-9X]$/i.test(i)) || "";
  const pages = parseInt(doc.number_of_pages_median, 10) || 0;
  return makeBook({
    title,
    author: authors.join(", "),
    publisher: publishers.join(", "),
    pub_date: doc.first_publish_year ? String(doc.first_publish_year) : "",
    isbn: isbn13 || isbn10.toUpperCase(),
    description: "",
    total_pages: pages,
    cover_url: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg` : "",
    source: "openlibrary",
    info_url: doc.key ? `https://openlibrary.org${doc.key}` : "",
  });
}

async function openLibrarySearch(q, fetchImpl) {
  const params = new URLSearchParams({ q, limit: "10" });
  const data = await fetchJson(fetchImpl, `${OPENLIBRARY_SEARCH_URL}?${params.toString()}`, {
    headers: { Accept: "application/json" },
  });
  const docs = Array.isArray(data && data.docs) ? data.docs : [];
  return docs.map(openLibrarySearchDocToBook).filter(Boolean);
}

// ---------- core lookup ----------

async function lookupBook(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const isbn = cleanIsbn(options.isbn || "");
  const q = String(options.q || "").trim().slice(0, 100);

  if (isbn) {
    if (!isValidIsbn(isbn)) {
      return {
        status: 400,
        body: { ok: false, error: "ISBN은 10자리 또는 13자리 숫자로 입력해 주세요." },
      };
    }

    const hasKakaoKey = !!String(env.KAKAO_REST_API_KEY || "").trim();
    const hasNlKey = !!String(env.NL_CERT_KEY || "").trim();

    const kakaoTask = hasKakaoKey
      ? kakaoSearch({ isbn }, env, fetchImpl)
          .then((docs) => {
            if (!docs || !docs.length) return null;
            const exact = docs.find((d) => d.isbn === isbn);
            return exact || docs[0];
          })
          .catch((err) => {
            console.warn("Kakao book lookup failed:", err && err.message);
            return null;
          })
      : Promise.resolve(null);

    const nlTask = hasNlKey
      ? nationalLibraryPages(isbn, env, fetchImpl).catch((err) => {
          console.warn("National Library page lookup failed:", err && err.message);
          return 0;
        })
      : Promise.resolve(0);

    const [kakaoBook, nlPages] = await Promise.all([kakaoTask, nlTask]);

    let book = kakaoBook;
    if (!book) {
      // No Kakao key, Kakao had no match, or Kakao failed → Open Library fallback
      try {
        book = await openLibraryByIsbn(isbn, fetchImpl);
      } catch (err) {
        console.warn("Open Library ISBN lookup failed:", err && err.message);
      }
    }

    if (!book) {
      return {
        status: 404,
        body: {
          ok: false,
          error: "해당 ISBN의 책 정보를 찾지 못했어요. 제목 검색이나 직접 등록을 이용해 보세요.",
        },
      };
    }

    if (nlPages > 0 && !(book.total_pages > 0)) book.total_pages = nlPages;
    return { status: 200, body: { ok: true, book } };
  }

  if (!q) {
    return { status: 400, body: { ok: false, error: "isbn 또는 q(검색어)를 입력해 주세요." } };
  }

  let items = [];
  let upstreamFailed = false;

  const hasKakaoKey = !!String(env.KAKAO_REST_API_KEY || "").trim();
  if (hasKakaoKey) {
    try {
      items = (await kakaoSearch({ q }, env, fetchImpl)) || [];
    } catch (err) {
      upstreamFailed = true;
      console.warn("Kakao search failed:", err && err.message);
    }
  }

  if (!items.length) {
    try {
      items = (await openLibrarySearch(q, fetchImpl)) || [];
    } catch (err) {
      upstreamFailed = true;
      console.warn("Open Library search failed:", err && err.message);
    }
  }

  if (!items.length) {
    if (upstreamFailed) {
      return {
        status: 502,
        body: { ok: false, error: "책 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요." },
      };
    }
    return { status: 200, body: { ok: true, items: [] } };
  }

  return { status: 200, body: { ok: true, items } };
}

// ---------- Vercel Serverless Function entry ----------

async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  const method = String(req.method || "GET").toUpperCase();
  if (method === "OPTIONS") {
    res.statusCode = 204;
    res.setHeader("Cache-Control", "no-store");
    res.end();
    return;
  }
  if (method !== "GET") {
    res.statusCode = 405;
    res.setHeader("Allow", "GET, OPTIONS");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify({ ok: false, error: "GET 요청만 지원해요." }));
    return;
  }

  let params;
  try {
    params = new URL(req.url || "/", "http://localhost").searchParams;
  } catch (err) {
    params = new URLSearchParams();
  }
  const isbn = params.get("isbn") || "";
  const q = params.get("q") || "";

  let result;
  try {
    result = await lookupBook({ isbn, q, env: process.env });
  } catch (err) {
    console.error("lookup handler error:", err);
    result = {
      status: 500,
      body: { ok: false, error: "책 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요." },
    };
  }

  const { status, body } = result;
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", status === 200 ? SUCCESS_CACHE_CONTROL : "no-store");
  res.end(JSON.stringify(body));
}

module.exports = handler;
// Exposed for local tests (`node --test tests/`); harmless on Vercel.
module.exports.lookupBook = lookupBook;
module.exports.parsePageCount = parsePageCount;
module.exports.cleanIsbn = cleanIsbn;
module.exports.SUCCESS_CACHE_CONTROL = SUCCESS_CACHE_CONTROL;
