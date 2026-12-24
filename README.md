# 토스 쉐어링크 × 네이버 블로그 스튜디오

토스쇼핑 쉐어링크 상품 사진과 짧은 실사용 메모를 입력하면, AI가 **네이버 블로그**에 최적화된 리뷰 초안을 작성하고 약관 점검·복사까지 도와주는 프로젝트입니다.

두 가지 버전을 함께 제공합니다.
1. **GitHub Pages 웹 스튜디오 (`docs/`)** — **모바일 PWA 모드 + PC 모드 자동/수동 전환** (서버·카드 불필요, API 비용 0원 SEO 프롬프트 직접 질문 & 외부 AI JSON 가져오기 지원, PIN AES-256 잠금 지원)
2. **로컬 Python PC 스튜디오 (`app/`, `run.py`)** — PC에서 로컬 SQLite 영구 저장, 번호순 이미지 ZIP 다운로드, SEO 프롬프트 수동 복사 & 외부 AI JSON 가져오기, 네이버 스마트에디터 ONE 서식 유지 복사 지원

---

## A. GitHub Pages 웹 스튜디오 — 모바일 / PC 겸용 (`docs/`)

### 특징
* **100% 무료 · 슬립 0초:** GitHub Pages 정적 호스팅만으로 동작합니다.
* **📱 모바일 / 💻 PC 자동·수동 모드 분리:**
  * **모바일 모드:** 폰 카메라 촬영 → STEP 1~6 구간별 원클릭 복사 → **모바일 네이버 블로그 앱** 바로 발행
  * **PC 모드:** 넓은 2단 레이아웃 + 블로그 미리보기 + **PC 네이버 스마트에디터 ONE 서식 유지 복사(`Ctrl+V`)**
* **💡 API 비용 0원 · 네이버 SEO 최적화 수동 모드:**
  * 메인 타깃 키워드·서브/롱테일 키워드·검색 의도를 입력하면 **네이버 C-Rank / D.I.A.+ / 스마트블록 SEO 프롬프트**를 자동 생성합니다.
  * 복사한 프롬프트를 **Gemini 웹 · ChatGPT · Claude** 채팅창에 사진과 함께 붙여넣고, 받은 JSON 결과를 다시 붙여넣으면 SEO 키워드 밀도·약관 점검·스마트에디터 서식까지 자동 완성됩니다.
* **BYOK + PIN 잠금 보안:** API 자동 생성을 쓸 경우 본인 Gemini API 키(기본 모델 `gemini-helium`, 텍스트 직접 입력 가능)를 기기 내부(`localStorage`)에 **PIN 기반 AES-256-GCM 암호화**로 보관합니다.
* **로컬 이력 + JSON 백업:** 작성한 초안은 `IndexedDB`에 저장되며 JSON 내보내기/복원으로 모바일 ↔ PC 간 이동할 수 있습니다.

### GitHub Pages 배포 방법 (3분)
1. 이 폴더를 GitHub 저장소에 푸시합니다.
   ```powershell
   git init
   git add .
   git commit -m "feat: toss sharelink naver blog studio & mobile PWA"
   git branch -M main
   git remote add origin https://github.com/<내아이디>/<저장소이름>.git
   git push -u origin main
   ```
2. GitHub 저장소에서 **Settings → Pages**로 이동합니다.
3. **Build and deployment → Source**를 `Deploy from a branch`로 두고, Branch를 **`main`**, Folder를 **`/docs`** 로 선택한 뒤 **Save**합니다.
4. 1~2분 뒤 생성된 주소(`https://<내아이디>.github.io/<저장소이름>/`)로 휴대폰에서 접속합니다.

### 휴대폰에 앱처럼 설치하기 (PWA)
* **아이폰 (Safari):** 하단 **공유 버튼(□↑)** → **홈 화면에 추가**
* **안드로이드 (Chrome):** 우측 상단 **메뉴(⋮)** → **홈 화면에 추가 / 앱 설치**

### 로컬에서 PWA 미리 테스트하기
```powershell
python -m http.server 8080 --directory docs
```
브라우저에서 `http://127.0.0.1:8080` 접속 (모바일 화면 확인은 개발자 도구 `F12` → 기기 모드).

---

## B. PC 로컬 Python 스튜디오 (`app/`, `run.py`)

PC에서 네이버 스마트에디터 ONE에 서식 유지 붙여넣기와 번호순 이미지 ZIP 다운로드가 필요할 때 사용합니다.

### 1. 설치 및 실행 (Windows PowerShell)
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env   # GEMINI_API_KEY 입력 (비워두면 데모 모드)
python run.py
```
브라우저에서 `http://127.0.0.1:8000` 접속.

### 2. 테스트 실행
```powershell
.\.venv\Scripts\pytest.exe -v
```

---

## 프로젝트 구조
```text
sharelink/
├── docs/                        # [GitHub Pages 배포용] 모바일 PWA (서버 불필요)
│   ├── index.html               # 모바일 UI (PIN 잠금 + 카메라 + STEP별 복사)
│   ├── manifest.webmanifest     # PWA 매니페스트
│   ├── sw.js                    # 오프라인 앱 셸 서비스 워커
│   ├── icons/                   # 앱 아이콘 (192/512/apple-touch-icon)
│   ├── css/app.css
│   └── js/
│       ├── crypto.js            # PBKDF2 + AES-256-GCM PIN 키 보관소
│       ├── storage.js           # IndexedDB 이력 저장 + JSON 백업/복원
│       ├── image.js             # 브라우저 리사이즈 & EXIF 제거
│       ├── gemini.js            # Gemini Vision REST API 직접 호출 + 데모 모드
│       ├── formatter.js         # 모바일 네이버 앱용 복사 블록 & 약관 점검
│       └── app.js               # 화면 제어
├── app/                         # [PC 로컬용] FastAPI 백엔드 스튜디오
├── templates/ & static/         # [PC 로컬용] 데스크톱 웹 UI
├── run.py
└── tests/                       # 백엔드 + PWA 정합성 자동 테스트
```
