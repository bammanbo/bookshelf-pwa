# 📱 SideStore로 아이폰에 설치하기 (서명 없는 `.ipa` 자동 빌드)

이 문서는 **개인과 지인 몇 명이 TestFlight·앱스토어 없이** 아이폰에서 「우리집 책장」을 쓰기 위한 안내예요.
Linux/웹 환경에서 직접 Xcode 빌드를 할 수 없기 때문에, **GitHub Actions의 무료 macOS 러너**가 Capacitor iOS 프로젝트를 만들고 → 권한·아이콘을 패치하고 → **서명 없는 `Bookshelf-unsigned.ipa`** 를 구워 줍니다. 이 파일을 아이폰의 **SideStore** 에서 열면 본인 Apple ID로 자동 서명되어 설치돼요. (무료 Apple ID로 충분합니다.)

빌드는 전부 **저장소에 올라간 파일만으로** 다시 만들어지므로, 무거운 Xcode 프로젝트(`ios/`, `build/`)는 저장소에 커밋하지 않습니다.

---

## 0. 준비물

- GitHub 무료 계정 (이 프로젝트는 `bammanbo` 계정 기준, `com.bammanbo.bookshelf`)
- 아이폰에 **SideStore** 설치·초기 설정 완료 (SideStore 앱이 이미 열리는 상태)
- PC의 `git` (또는 GitHub Desktop) — 명령어가 익숙하지 않으면 GitHub Desktop을 써도 됩니다

---

## ① GitHub에 빈 저장소 만들고 파일 올리기

### 1) 빈 공개 저장소 만들기

1. <https://github.com> 에 로그인합니다.
2. 오른쪽 위 **`+`** → **New repository**.
3. **Repository name**: `bookshelf-pwa`
4. 공개 범위: **Public** (무료 Actions macOS 러너를 쓰려면 Public이 편해요)
5. README·.gitignore·license는 **아무것도 추가하지 말고** 빈 저장소로 만든 뒤 **Create repository**.
   - ⚠️ README를 추가하면 첫 푸시가 충돌하니 비워 두는 게 가장 쉽습니다.

### 2) 파일 올리기 (권장: 명령어)

이 `bookshelf-pwa` 폴더에서:

```bash
cd bookshelf-pwa
git init
git add .
git commit -m "우리집 책장 PWA + SideStore용 iOS IPA 빌드 설정"
git branch -M main
git remote add origin https://github.com/bammanbo/bookshelf-pwa.git
git push -u origin main
```

> **웹 화면으로 끌어다 놓기로 올리는 경우**: 폴더째 끌어다 놓으면 `.github` 같은 숨김 폴더가 빠질 수 있어요. 올린 뒤 저장소에 **`.github/workflows/build-ios-ipa.yml`** 파일이 보이는지 꼭 확인하세요. 그 파일이 없으면 Actions 탭에 빌드가 나타나지 않습니다.

푸시하면 `.github/workflows/build-ios-ipa.yml` 이 자동으로 실행됩니다. (바로 시작하지 않으면 ②의 **Run workflow**를 누르면 됩니다.)

> Vercel에 연결한 저장소라면 푸시와 동시에 웹 배포도 다시 됩니다. `package.json` 의 `devDependencies`(Capacitor)는 빌드 도구일 뿐이라 Vercel의 `outputDirectory: "public"` 배포에는 영향이 없어요.

---

## ② Actions 탭에서 `.ipa` 내려받기

1. 저장소의 **Actions** 탭을 엽니다.
2. 왼쪽 목록에서 **Build iOS IPA (Unsigned)** 를 선택합니다.
3. **Run workflow** → 브랜치 `main` 그대로 → 초록색 **Run workflow** 를 눌러 수동 실행도 됩니다. (푸시할 때 자동으로 이미 돌았다면 건너뛰어도 돼요.)
4. 빌드는 **약 3~5분**(첫 실행은 Swift 패키지를 새로 받느라 조금 더 걸릴 수 있음) 걸립니다. 실행 항목이 초록색 체크로 바뀌면 완료예요.
5. 완료된 실행을 눌러 아래로 스크롤 → **Artifacts** 영역의 **`Bookshelf-unsigned-ipa`** 를 눌러 다운로드합니다.
6. 받은 `.zip` 압축을 풀면 안에 **`Bookshelf-unsigned.ipa`** 가 들어 있어요.

빌드 단계에서 하는 일:

| 단계 | 내용 |
| --- | --- |
| Add iOS platform | `npx cap add ios` — Capacitor 8(SPM) iOS 프로젝트를 새로 생성 |
| Sync web assets | `public/` 의 웹 앱을 iOS 프로젝트 안으로 복사 |
| Patch Info.plist permissions and app icon | `scripts/patch-ios.py` — 카메라·사진 권한 문구, 앱 이름 `우리집 책장`, `ITSAppUsesNonExemptEncryption=false`, 시스템 라이트/다크 자동, `public/icons/icon-1024.png` 로 앱 아이콘 교체 |
| Build unsigned iPhoneOS app | `xcodebuild` 로 서명 없이(`CODE_SIGNING_ALLOWED=NO`) 기기용(arm64) 빌드 |
| Package unsigned IPA | `Payload/App.app` → `Bookshelf-unsigned.ipa` 로 묶어 업로드 (30일 보관) |

빌드가 빨간색으로 실패하면, 실패한 실행을 눌러 빨간 단계의 로그를 확인한 뒤 **Re-run jobs** 를 누르면 됩니다. (Actions 화면의 로그에는 계정 정보가 없으니 지인에게도 그대로 보여줘도 됩니다.)

---

## ③ 아이폰에서 SideStore로 설치하기

1. PC에서 받은 `Bookshelf-unsigned.ipa` 를 아이폰으로 옮깁니다. (AirDrop, iCloud Drive, 카카오톡/메일로 나에게 보내기 등) → 아이폰 **파일** 앱에 저장돼요.
2. 아이폰에서 **SideStore** 앱을 엽니다.
3. 아래 탭에서 **My Apps** 를 누르고, 왼쪽 위(또는 화면의) **`+`** 버튼을 누릅니다.
4. 파일 선택 화면에서 **파일** 앱에 저장해 둔 `Bookshelf-unsigned.ipa` 를 고릅니다.
5. SideStore가 본인 Apple ID로 **자동으로 서명·설치**합니다. (무료 Apple ID로 충분하며, 처음 한 번 Apple ID 로그인/앱 암호를 요청할 수 있어요.)
6. 홈 화면에 생긴 **우리집 책장** 아이콘을 열면 끝! 처음 열 때 「확인되지 않은 개발자」 안내가 나오면 **설정 → 일반 → VPN 및 기기 관리 → 개발자 앱** 에서 본인 Apple ID를 신뢰해 주세요.

### 지인도 같은 파일로 설치할 수 있어요

- 받은 `Bookshelf-unsigned.ipa` 파일 하나를 그대로 전달하면, **각자 자기 아이폰의 SideStore에서 자기 Apple ID로** 서명해 설치합니다.
- 지인은 ②에서 받은 `.ipa`만 있으면 되고, 별도 GitHub 계정이나 빌드는 필요 없어요.
- 서명은 각자 Apple ID로 하므로 같은 번들 ID(`com.bammanbo.bookshelf`)여도 서로 충돌하지 않습니다.

---

## ④ SideStore 주의사항 (무료 Apple ID)

- **7일마다 갱신(Refresh)**: 무료 Apple ID 서명은 7일이 지나면 만료돼요. SideStore의 **Refresh** (또는 같은 Wi‑Fi에서의 자동 새로고침)로 다시 서명하면 계속 쓸 수 있어요. 만료돼서 앱이 안 열려도 책장 데이터는 그대로 남아 있고, 새로고침 후 다시 열립니다.
- **활성 앱 최대 3개**: 무료 Apple ID 하나당 SideStore를 포함해 동시에 유지되는 앱이 3개까지예요. (SideStore + 우리집 책장 = 2개)
- 7일이 지나 새 `.ipa`를 다시 설치(덮어쓰기 설치)해도 **책장 데이터는 기기에 남아 있어요.** 다만 앱을 완전히 삭제하면 데이터도 지워지니, 앱 안의 **백업 · 복원(오른쪽 위 상자 아이콘)** → **내보내기 .json** 으로 가끔 백업해 두세요.
- 무료 Apple ID로 서명한 앱은 App Store의 자동 업데이트 대상이 아니에요. 새 버전이 필요하면 ②를 다시 실행해 새 `.ipa`를 받아 SideStore에서 다시 설치하면 됩니다.

---

## ⑤ (선택) 카카오 책 검색 API 연결하기

앱은 인터넷이 없거나 서버 주소가 없어도 **Open Library(openlibrary.org)로 직접 조회**해서 ISBN·제목 검색과 표지 불러오기가 돼요. 다만 Open Library는 해외 도서 위주라 한국 책 결과가 적어요. 카카오 책 검색을 쓰려면:

1. 이 저장소를 **Vercel** 에 배포하고 `KAKAO_REST_API_KEY` 환경변수를 넣습니다. (자세한 절차는 [README.md](README.md) 3장)
2. Vercel 주소(`https://bookshelf-pwa-xxxx.vercel.app`)를 복사합니다.
3. 아이폰의 **우리집 책장** 앱 → 오른쪽 위 **상자 아이콘(백업 및 복원)** → 맨 아래 **API 서버 주소 (선택)** 칸에 주소를 붙여넣고 **저장**.
4. 이제부터 책 조회가 그 Vercel 서버(`/api/lookup`)를 거쳐 카카오 책 검색으로 이뤄집니다. 주소를 비우고 저장하면 다시 Open Library 직접 조회로 돌아가요.
   - 웹 브라우저(PWA)에서는 이 칸과 관계없이 항상 그 사이트 자체의 `/api/lookup` 을 씁니다.

---

## 자주 묻는 것

**Q. 앱 이름·아이콘·번들 ID를 바꾸고 싶어요.**
- 이름: `capacitor.config.json` 의 `appName`
- 번들 ID: 같은 파일의 `appId` (예: `com.bammanbo.bookshelf` → 새 ID로 바꾸면 아이폰에서는 별도의 새 앱으로 설치돼요)
- 아이콘: `public/icons/icon-1024.png` (1024×1024, RGB, 알파 없음) 교체
- 바꾼 뒤 `main` 에 푸시하면 Actions가 새 `.ipa`를 만들어 줍니다.

**Q. Actions가 목록에 안 보여요.**
- 저장소에 `.github/workflows/build-ios-ipa.yml` 파일이 있는지 확인하세요. (웹 업로드 시 숨김 폴더가 빠지기 쉬워요.) 파일이 있으면 저장소의 **Actions** 탭을 한 번 열었다 닫으면 나타납니다. 저장소 Settings → Actions → General 에서 Actions가 허용 상태인지도 확인하세요.

**Q. 카메라로 바코드가 안 읽혀요.**
- 처음 카메라를 쓸 때 뜨는 권한 창에서 **허용**을 눌러 주세요. 거절했다면 아이폰 **설정 → 우리집 책장 → 카메라** 에서 켜면 됩니다. 권한 문구는 `scripts/patch-ios.py` 에서 관리합니다.

**Q. 빌드 파일은 얼마나 보관되나요?**
- Artifact는 30일 보관 후 자동 삭제돼요. 그 뒤에는 Actions에서 **Run workflow** 로 다시 빌드하면 같은 `.ipa`를 다시 받을 수 있습니다.
