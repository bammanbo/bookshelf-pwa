# 📚 우리집 책장 — 공개 배포용 PWA

내 책을 **iOS 6 커버플로우**와 **원목 북쉘프**로 꽂아 두는 개인 책장 웹앱(PWA)입니다.
기존 Pickle 미니앱 `우리집 책장`의 디자인·애니메이션을 그대로 옮기고, 누구나 무료로 자기 폰·PC에서 쓸 수 있도록 백엔드 저장소(SQLite)를 **브라우저 `localStorage`**로 바꾼 독립 프로젝트입니다.

- **회원가입·로그인 없음**, **서버에 독서 기록 저장 안 함** — 책장 데이터는 그 브라우저 안에만 저장됩니다.
- **바코드 스캔은 100% 브라우저 안에서** 처리합니다(카메라 영상·사진을 서버로 보내지 않음).
- **표지·책 정보 검색**만 가벼운 서버리스 함수(`/api/lookup`)를 통해 무료 도서 API를 조회합니다.
- PWA라서 아이폰/안드로이드 **홈 화면에 설치**하면 전체 화면 앱처럼 열리고, 한 번 열면 **오프라인에서도** 책장이 열립니다.

---

## 1. 폴더 구조

```
bookshelf-pwa/
├── api/
│   └── lookup.js              # Vercel 서버리스 함수: ISBN/제목 도서 조회 (Kakao → 국립중앙도서관 → Open Library)
├── public/                    # 정적 파일 (Vercel이 사이트 루트로 서빙)
│   ├── index.html             # 앱 화면 전체 (CSS·JS 인라인, 기존 미니앱 디자인 이식)
│   ├── manifest.json          # PWA 매니페스트 (이름·아이콘·테마색)
│   ├── sw.js                  # 서비스 워커 (앱 셸 캐시 + API 네트워크 우선)
│   ├── icons/                 # PWA 아이콘 PNG (192/512/maskable/애플터치/파비콘/1024 앱 아이콘)
│   └── vendor/
│       └── html5-qrcode.min.js # 브라우저 바코드 스캐너 라이브러리 (오프라인 캐시용 로컬 사본)
├── tests/
│   └── lookup.test.js         # api/lookup.js 로컬 테스트 (node --test, 의존성 없음)
├── scripts/
│   └── patch-ios.py           # Capacitor iOS 프로젝트에 권한·앱 이름·아이콘을 주입 (Actions가 실행)
├── .github/workflows/
│   └── build-ios-ipa.yml      # GitHub Actions(macOS): 서명 없는 Bookshelf-unsigned.ipa 자동 빌드
├── capacitor.config.json      # Capacitor(iOS 앱) 설정 — appId=com.bammanbo.bookshelf, webDir=public
├── SIDESTORE.md               # SideStore로 아이폰에 설치하는 왕초보 단계별 안내
├── vercel.json                # Vercel 설정 (outputDirectory=public, 함수/헤더)
├── package.json               # 스크립트 + Capacitor devDependencies (서버리스 함수는 의존성 0개)
├── .env.example               # 환경변수 예시
├── .gitignore
└── README.md
```

---

## 2. 준비물

- **GitHub 계정** (무료) — 코드 보관 및 Vercel 자동 배포용
- **Vercel 계정** (무료 Hobby) — GitHub 계정으로 3초 만에 가입
- **카카오 디벨로퍼스 REST API 키** (무료) — 한국 도서 검색의 메인 소스
- (선택) **국립중앙도서관 Open API 인증키** — 카카오가 주지 않는 전체 쪽수 보강용

> 카카오 키가 아직 없어도 배포 직후 바로 동작합니다. 이 경우 해외 도서 위주인 Open Library 폴백으로만 검색되므로, 한국 책을 제대로 찾으려면 2단계의 카카오 키를 꼭 넣어 주세요.

---

## 3. 왕초보용 배포 순서

### ① GitHub에 새 저장소 만들고 파일 올리기

**방법 A — 웹 브라우저에서 클릭으로 올리기 (가장 쉬움)**

1. <https://github.com> 에 로그인합니다.
2. 오른쪽 위 **`+`** → **New repository**를 누릅니다.
3. **Repository name**에 `bookshelf-pwa` 를 입력하고, **Public**을 고른 뒤 **Create repository**를 누릅니다.
4. 새 저장소 화면에 있는 **uploading an existing file** 파란 링크를 누릅니다.
5. 파일 탐색기에서 이 `bookshelf-pwa` 폴더 안의 `api` 폴더, `public` 폴더, `package.json`, `vercel.json`, `README.md` 를 한꺼번에 끌어다 놓습니다. (폴더를 끌어다 놓으면 `api/lookup.js`, `public/index.html` 처럼 폴더 구조가 그대로 유지됩니다.)
   - `.gitignore` 와 `.env.example` 은 숨김 파일이라 웹 업로드에서 빠질 수 있는데, **빠져도 배포에는 아무 문제 없습니다.** (설정값은 Vercel 화면에서 직접 넣습니다.)
6. 아래 초록색 **Commit changes** 버튼을 누릅니다.

**방법 B — 명령어로 올리기 (git 을 쓸 줄 아는 경우)**

```bash
cd bookshelf-pwa
git init
git add .
git commit -m "우리집 책장 공개 PWA 첫 배포"
git branch -M main
git remote add origin https://github.com/<내-깃허브-아이디>/bookshelf-pwa.git
git push -u origin main
```

### ② 카카오 REST API 키 발급받기

1. <https://developers.kakao.com> 에 접속해 **카카오 계정으로 로그인**합니다. (처음이면 개발자 계정 가입 절차가 나옵니다.)
2. 상단 메뉴 **내 애플리케이션** → **애플리케이션 추가하기**를 누릅니다.
3. 아래처럼 입력하고 **저장**을 누릅니다. (개인은 사업자번호 없이 가능)
   - **앱 이름**: `우리집 책장`
   - **사업자명(회사명)**: 본인 이름이나 아무 이름 (예: `홍길동`)
   - **카테고리**: 아무거나 (예: `도서/출판` 또는 `생활`)
   - **앱 대표 도메인**: 비워 두거나 나중에 만든 Vercel 주소
4. 방금 만든 앱을 목록에서 눌러 들어갑니다.
5. 왼쪽 메뉴 **앱** → **플랫폼 키** (또는 앱 관리 첫 화면의 앱 키 영역)에서 **REST API 키**를 찾습니다.
6. **REST API 키** 오른쪽의 **복사 버튼**을 눌러 값을 메모해 둡니다.
   - ⚠️ `JavaScript 키` 나 `네이티브 앱 키` 가 아니라 **`REST API 키`** 입니다.
   - 이 키는 Vercel 서버(환경변수)에만 넣습니다. `index.html` 이나 GitHub에 절대 적지 마세요.
7. 책 검색 API(`/v3/search/book`)는 별도 제품 신청 없이 바로 호출됩니다. 무료 한도는 **하루 30,000건 / 월 3,000,000건**이라 개인·공개용으로 충분합니다. (한도는 카카오디벨로퍼스의 해당 앱 대시보드에서 확인할 수 있습니다.)

### ③ Vercel에 연결하고 배포하기

1. <https://vercel.com> 에 접속해 **Continue with GitHub** 로 로그인합니다. (무료 **Hobby** 플랜)
2. 대시보드에서 **Add New…** → **Project** 를 누릅니다.
3. **Import Git Repository** 목록에서 ①에서 만든 `bookshelf-pwa` 오른쪽 **Import** 버튼을 누릅니다. (목록에 안 보이면 *Adjust GitHub App Permissions* 에서 저장소 접근을 허용합니다.)
4. 설정 화면에서는 아래처럼 두고 그대로 둡니다.
   - **Framework Preset**: `Other` (자동 선택됨)
   - **Root Directory**: `./`
   - **Build Command**: 비워 둠 (건드리지 않음)
   - **Output Directory**: 비워 둠 — `vercel.json` 에 `public` 으로 이미 지정되어 있어 자동 적용됩니다.
5. 맨 아래 **Environment Variables** 를 펼쳐 다음을 추가합니다.
   - **Key**: `KAKAO_REST_API_KEY`
   - **Value**: ②에서 복사한 **REST API 키** 붙여넣기
   - **Add** 를 한 번 더 눌러 등록된 것을 확인합니다.
6. **Deploy** 버튼을 누릅니다. 30초쯤 기다리면 축하 화면과 함께 주소가 나옵니다.
   - 주소 예: `https://bookshelf-pwa-xxxx.vercel.app`
   - 이 주소가 **누구나 접속할 수 있는 내 책장 앱**입니다.

> 나중에 환경변수를 추가·수정했다면 Vercel 프로젝트의 **Settings → Environment Variables** 에서 넣고, **Deployments** 탭에서 최신 배포 오른쪽 `⋯` → **Redeploy** 를 눌러야 반영됩니다.

### ④ (선택) 국립중앙도서관 인증키로 전체 쪽수 보강하기

카카오는 책 제목·저자·표지·소개는 잘 주지만 **전체 쪽수(`total_pages`)를 주지 않습니다.** 쪽수까지 자동으로 채우고 싶을 때만 넣으면 됩니다. 없어도 책 등록·기록은 모두 정상 동작하고, 쪽수는 상세 화면에서 직접 입력할 수 있습니다.

1. <https://www.nl.go.kr> 국립중앙도서관 홈페이지에 회원가입·로그인합니다.
2. **도서관 서비스 → 이용자 → Open API → 이용안내** (<https://www.nl.go.kr/NL/contents/N31101010000.do>) 에서 **신청하기**를 눌러 **ISBN 서지정보 API** 인증키를 신청합니다.
3. 담당자 승인(보통 하루 안) 뒤 발급된 **인증키**를 복사합니다.
4. Vercel 프로젝트 **Settings → Environment Variables** 에 다음을 추가합니다.
   - **Key**: `NL_CERT_KEY`
   - **Value**: 발급받은 인증키
5. **Redeploy** 합니다. 이제 ISBN으로 조회할 때 쪽수가 비어 있으면 국립중앙도서관 `docs[0].PAGE` 에서 쪽수를 채워 넣습니다. (키가 없으면 이 단계는 조용히 건너뜁니다.)

### ⑤ 아이폰·안드로이드 홈 화면에 설치하기

배포 주소를 브라우저로 한 번 열면 앱을 설치할 수 있습니다. **카메라 바코드 스캔은 HTTPS에서만 동작**하며 Vercel 주소는 자동으로 HTTPS입니다.

- **아이폰 (Safari)**: Safari로 주소를 열고 → 아래 **공유 버튼(↑ 상자)** → **홈 화면에 추가** → **추가**.
- **안드로이드 (Chrome)**: Chrome으로 주소를 열고 → 오른쪽 위 **⋮ 메뉴** → **앱 설치** (또는 **홈 화면에 추가**).
- **PC (Chrome/Edge)**: 주소창 오른쪽의 **설치 아이콘**을 누르면 데스크톱 앱처럼 설치됩니다.

### (선택) 아이폰 네이티브 앱(.ipa)으로 설치하기 — SideStore

TestFlight 없이 지인 몇 명과 써 보려면 GitHub Actions가 구워 주는 서명 없는 `.ipa`를 아이폰 **SideStore**로 설치할 수 있습니다. 단계별 안내는 **[SIDESTORE.md](SIDESTORE.md)** 를 보세요. (앱 안 **백업 · 복원** 모달의 `API 서버 주소` 칸에 Vercel 주소를 넣으면 카카오 책 검색이 연결되고, 비워 두면 Open Library로 직접 조회합니다.)

---

## 4. 사용법

| 기능 | 방법 |
| --- | --- |
| 책 등록 | 오른쪽 위 **`+ 등록`** → `바코드` / `ISBN` / `제목 검색` / `직접 입력` 탭 중 하나 |
| 바코드 스캔 | `바코드` 탭 → **카메라 스캔 시작** (폰은 후면 카메라, 태블릿·PC는 기본/전면 카메라). 카메라를 못 쓰면 **사진으로 바코드 읽기**로 바코드 사진을 찍거나 골라도 됩니다. |
| 표지·정보 조회 | 조회 결과 미리보기에서 독서 상태·읽은 쪽수를 정하고 **이 책 책장에 꽂기** |
| 커버플로우 ↔ 원목 책장 | 오른쪽 위 격자 아이콘 버튼으로 전환. 커버플로우는 좌우로 밀거나 스크러버·마우스 휠로 탐색 |
| 위시리스트 | 오른쪽 위 **선물 상자** 아이콘 → `+ 추가`로 담기(표지 모서리 `WISH` 띠지) → **책장으로 이동** |
| 독서 기록 | 책 표지를 눌러 펼쳐진 기록 카드에서 읽은 쪽수·별점·감상평 입력 → **기록 저장**. 쪽수를 다 채우면 상태가 자동으로 `완독`이 됩니다. |
| 독서 통계 | 오른쪽 위 **막대 그래프** 아이콘 → 연도별 총 독서량·평균 평점·추정 두께·최고 평점 책·월별 그래프 |
| 백업·복원 | 오른쪽 위 **보관함** 아이콘 → **내보내기 .json** / **가져오기 .json** |

### 데이터가 저장되는 곳

- 책 목록은 브라우저의 **`localStorage`** 키 `bookshelf_pwa_v1_books` 에 저장됩니다. 책을 등록·수정·삭제할 때마다 즉시 저장됩니다.
- **서버에는 아무것도 저장되지 않습니다.** 그래서 데이터는 사람마다·기기마다·브라우저마다 따로 있습니다. (같은 폰의 Safari와 크롬도 서로 다른 책장입니다.)
- **시크릿(비공개) 모드**에서는 창을 닫으면 기록이 사라질 수 있습니다.
- 브라우저의 **사이트 데이터 삭제 / 기록 삭제**를 하면 책장도 지워집니다. 기기를 바꾸기 전에는 꼭 **내보내기 .json** 으로 백업하세요.
- 백업 파일을 가져올 때:
  - **병합하기**: 지금 책장에 없는 책만 더합니다. (ISBN이 같거나, ISBN이 없으면 제목+저자가 같은 책은 건너뜁니다.)
  - **덮어쓰기**: 지금 책장을 백업 파일 내용으로 완전히 바꿉니다.

---

## 5. 서버리스 API (`api/lookup.js`)

Vercel Node.js 함수 하나뿐이며 **npm 의존성이 없습니다**(Node 20+ 내장 `fetch` 사용).

### 요청

| 요청 | 설명 |
| --- | --- |
| `GET /api/lookup?isbn=9788936434120` | ISBN(10자리 또는 13자리, 하이픈 허용)으로 책 한 권 조회 |
| `GET /api/lookup?q=소년이 온다` | 제목·저자·키워드로 검색 → 후보 여러 권 |

### 응답 (성공)

```json
{
  "ok": true,
  "book": {
    "title": "소년이 온다",
    "author": "한강",
    "publisher": "창비",
    "pub_date": "2014-05-01",
    "isbn": "9788936434120",
    "description": "한 소년이 겪는 폭력의 기억…",
    "total_pages": 320,
    "cover_url": "https://search1.kakaocdn.net/thumb/...",
    "source": "kakao",
    "info_url": "https://search.daum.net/search?..."
  }
}
```

- `q` 검색은 `book` 대신 `items: [ …같은 스키마의 책 배열… ]` 을 돌려줍니다.
- 실패 시 `{ "ok": false, "error": "…" }` 와 함께 `400`(입력 오류) / `404`(못 찾음) / `502`(외부 API 오류).
- 성공 응답에는 `Cache-Control: public, s-maxage=86400, stale-while-revalidate=604800` 헤더가 붙어 같은 책을 다시 조회할 때 Vercel CDN 캐시로 처리되고 서버리스 호출 횟수가 줄어듭니다. CORS(`Access-Control-Allow-Origin: *`)도 허용되어 있습니다.

### 조회 순서와 2026년 12월 기준 API 상황

1. **카카오 책 검색 API** — `GET https://dapi.kakao.com/v3/search/book`
   - 헤더 `Authorization: KakaoAK ${KAKAO_REST_API_KEY}`
   - 반환: `title`, `authors`, `publisher`, `datetime`, `isbn`, `contents`, `thumbnail`, `url`
   - 무료 한도: **일 30,000건 / 월 3,000,000건**
2. **국립중앙도서관 ISBN 서지정보 API (선택)** — `GET https://www.nl.go.kr/seoji/SearchApi.do?cert_key=${NL_CERT_KEY}&result_style=json&page_no=1&page_size=5&isbn=${isbn}`
   - `docs[0].PAGE` 에서 숫자만 뽑아 `total_pages` 보강. `NL_CERT_KEY` 가 없으면 조용히 건너뜁니다.
3. **Open Library (키 없는 폴백)**
   - ISBN: `GET https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`
   - 검색: `GET https://openlibrary.org/search.json?q=...&limit=10`
   - `KAKAO_REST_API_KEY` 가 아직 없거나 카카오 호출이 실패/무결과일 때 자동으로 사용됩니다.

> **사용하지 않는(종료된) API**
> - 알라딘 OpenAPI: 2026-09-04 신규 발급 종료, **2026-10-30 완전 종료**
> - 네이버 구 개발자센터 책 검색 API: **2026-07-31 종료**
>
> 기존 미니앱이 쓰던 위 API와 백엔드 경로(`/api/books`, `api/cover/`, `api/scan-barcode`, `api/search`, `api/item`)는 모두 제거했습니다.

### 환경변수

| 이름 | 필수 | 설명 |
| --- | --- | --- |
| `KAKAO_REST_API_KEY` | 권장 | 카카오디벨로퍼스 **REST API 키**. 없으면 Open Library 폴백만 동작. |
| `NL_CERT_KEY` | 선택 | 국립중앙도서관 ISBN 서지정보 Open API 인증키. 전체 쪽수 보강용. |

로컬에서 `vercel dev` 로 돌릴 때는 프로젝트 루트에 `.env.local` 파일을 만들어 넣으면 됩니다(`.env.example` 참고). `.env*` 파일은 `.gitignore` 로 제외되어 있습니다.

---

## 6. 로컬에서 검증하기

Node.js 20 이상이 있으면 별도 설치 없이 테스트할 수 있습니다.

```bash
cd bookshelf-pwa
node --check api/lookup.js          # 서버리스 함수 문법 검사
node --test tests/                  # 로컬 핸들러 테스트 (외부 네트워크 없이 fetch 모킹)
```

- `tests/lookup.test.js` 는 실제 HTTP 서버로 핸들러를 띄우고 카카오/국립중앙도서관/Open Library 응답을 모킹해 ① 카카오+쪽수 보강 ② 키 없는 Open Library 폴백 ③ 카카오 실패 시 폴백 ④ 404 ⑤ 제목 검색 ⑥ Open Library 검색 ⑦ 입력 검증·OPTIONS·POST 405 를 확인합니다.
- 프론트엔드의 인라인 `<script>` 는 `public/index.html` 안에 있습니다. 문법만 따로 보고 싶다면 `<script>` 태그 안 내용을 꺼내 `node --check` 로 검사하면 됩니다.
- 배포 전에 Vercel CLI로 띄워 보려면:

```bash
npm run dev        # = npx vercel dev (첫 실행 시 로그인/프로젝트 연결 안내가 나옵니다)
```

---

## 7. 수정하고 다시 배포하기

1. GitHub에서 파일을 고치거나(웹 편집 연필 아이콘) 로컬에서 고친 뒤 `git commit` → `git push`.
2. Vercel은 `main` 브랜치에 푸시할 때마다 **자동으로 다시 배포**합니다. 1~2분 뒤 같은 주소에 반영됩니다.
3. **`public/index.html` 을 고쳤다면 `public/sw.js` 맨 위의 `VERSION` 값도 올려 주세요** (예: `v1.0.0` → `v1.0.1`). 그래야 방문자 브라우저의 오래된 캐시가 새 버전으로 교체됩니다.
4. `api/lookup.js` 의 응답 필드 이름을 바꾸면 `public/index.html` 의 `showPreview`/`runSearch` 도 같이 맞춰야 합니다.

---

## 8. 자주 겪는 문제

| 증상 | 원인과 해결 |
| --- | --- |
| 제목 검색 결과가 안 나오거나 엉뚱한 해외 책만 나온다 | `KAKAO_REST_API_KEY` 가 없거나 오타입니다. Vercel **Settings → Environment Variables** 에서 값 확인 후 **Redeploy**. `JavaScript 키` 가 아니라 `REST API 키` 인지도 확인하세요. |
| 쪽수가 항상 비어 있다 | 카카오 API는 쪽수를 제공하지 않습니다. `NL_CERT_KEY` 를 설정하거나, 책 상세 화면의 전체 쪽수 칸에 직접 입력하세요. |
| 카메라가 안 열린다 | ① `https://` 주소(Vercel 주소)인지 확인 ② 처음 물어보는 카메라 권한에서 **허용**을 누르세요 ③ 브라우저 설정에서 이 사이트의 카메라 권한이 차단돼 있지 않은지 확인 ④ 그래도 안 되면 **사진으로 바코드 읽기**를 사용하세요. |
| 바코드 사진 인식이 안 된다 | 책 뒷면 ISBN 바코드가 크고 선명하게, 반듯하게 나온 사진으로 다시 시도하세요. 인식 라이브러리(`vendor/html5-qrcode.min.js`)는 처음 스캔할 때 내려받아 오프라인 캐시에 보관됩니다. |
| 표지가 깨지거나 안 보인다 | 카카오/Open Library 표지 서버가 느리거나 막힌 경우입니다. 표지 이미지를 불러오지 못하면 그 책의 제목·저자가 적힌 **팔레트 그라데이션 하드커버**로 자동 대체됩니다. |
| 폰을 바꿨더니 책장이 비어 있다 | 데이터는 기기 안에만 있습니다. 이전 기기에서 **내보내기 .json** → 새 기기에서 **가져오기 .json(병합/덮어쓰기)** 으로 옮기세요. |
| 홈 화면 아이콘이 다르게 나온다 | 아이폰은 홈 화면 추가 시 `apple-touch-icon` 을 캐시합니다. 앱을 지우고 다시 추가하면 새 아이콘이 반영됩니다. |
| 배포 후 404 가 난다 | Vercel 프로젝트 **Settings → General → Root Directory** 가 `./`, **Build & Development Settings → Output Directory** 가 `public` 인지 확인하세요(보통 `vercel.json` 으로 자동 적용). |

---

## 9. 크레딧·라이선스

- **html5-qrcode** v2.3.8 (Apache-2.0) — `public/vendor/html5-qrcode.min.js` 에 포함된 사본
- **Open Library** (<https://openlibrary.org>) — 키 없는 도서 메타데이터 폴백
- **카카오 책 검색 API** — 한국 도서 메타데이터 메인 소스
- **국립중앙도서관 ISBN 서지정보 API** — 쪽수 보강(선택)
- 표지 이미지는 각 API가 알려 주는 원본 URL을 그대로 표시하며, 이미지는 사용자의 브라우저가 도서 API CDN에서 직접 받아옵니다.
