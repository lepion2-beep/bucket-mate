# 버킷메이트 (bucket-concierge)

**라이브 데모: https://lepion2-beep.github.io/bucket-mate/** (GitHub Pages · 정적 배포 · 모의 결제 모드)


버킷리스트 추천 → D-Day 준비 체크리스트 → 시간대별 일정 → 예약 연결 → 컨시어지 요청서 → **이용권 결제**까지 한 페이지에서 동작하는 웹 서비스입니다.
정적 파일 하나(`index.html`)로 화면이 돌아가고, 결제 승인만 서버 함수(`/api/confirm`)가 처리합니다.

---

## 1. 파일 구조

```
bucket-concierge/
├─ index.html                 # 화면 + 추천/일정 엔진 + 결제 호출 (단일 파일, 빌드 불필요)
├─ manifest.webmanifest       # PWA 설치 정보
├─ sw.js                      # 오프라인 캐시 (https에서만 동작)
├─ icons/                     # 앱 아이콘 192/512 + maskable
├─ api/confirm.js             # 결제 승인 — Vercel 서버리스(CommonJS)
├─ functions/api/confirm.js   # 결제 승인 — Cloudflare Pages Functions
├─ _headers                   # Cloudflare Pages 보안 헤더
├─ vercel.json                # Vercel 보안 헤더
└─ .env.example               # 서버 환경변수 예시
```

> 두 개의 `confirm` 파일은 같은 동작입니다. 호스팅하는 곳의 것만 쓰고, 나머지는 지워도 됩니다.

---

## 2. 로컬에서 확인하기

```bash
cd projects/bucket-concierge
python3 -m http.server 8080
# 브라우저에서 http://localhost:8080 접속
```

- 이 상태에서는 결제가 **모의 결제 모드**로 동작합니다(카드 승인 없음). 실제 승인은 서버 함수가 있어야 합니다.
- 5단계 → `⚙️ 결제 설정`에 토스페이먼츠 **테스트 클라이언트 키**(`test_ck_...`)를 넣으면 결제창까지 열립니다. 단, 승인은 서버가 필요하므로 실패 화면이 뜹니다.
- 데이터는 브라우저 `localStorage`에만 저장됩니다. `저장 정보 삭제`로 초기화할 수 있습니다.

---

## 3. 배포 (0원으로 시작하는 순서)

### 3-1. Cloudflare Pages (권장 — 무료, 카드 등록 없음)

1. GitHub에 새 저장소를 만들고 이 폴더의 파일을 그대로 올립니다.
2. Cloudflare 대시보드 → **Workers & Pages → Create → Pages → Connect to Git** → 저장소 선택.
3. 빌드 설정: **Framework preset = None**, Build command = *(비움)*, Build output directory = `/`(루트).
4. **Settings → Environment variables** 에 `TOSS_SECRET_KEY` 추가 (테스트 키부터).
5. 배포 후 `https://<프로젝트>.pages.dev` 접속 → `functions/api/confirm.js`가 자동으로 `/api/confirm`이 됩니다.

### 3-2. Vercel (무료 Hobby)

1. GitHub 저장소 연결 → **Import Project**.
2. Framework Preset = **Other**, Build Command·Output 은 비워둡니다.
3. **Settings → Environment Variables** 에 `TOSS_SECRET_KEY` 추가.
4. `api/confirm.js`가 자동으로 `/api/confirm`이 됩니다.

### 3-3. GitHub Pages (정적 전용)

- `index.html`·`manifest`·`icons`만 올리면 화면은 100% 동작합니다.
- 서버 함수가 없으므로 **모의 결제 모드로만** 동작합니다. 실결제를 켜려면 별도 서버가 필요합니다.
- 커스텀 도메인이 없으면 `https://<아이디>.github.io/<저장소>/` 경로에서 동작합니다(상대경로로 작성되어 있음).

### 배포 직후 확인

| 항목 | 확인 방법 |
|---|---|
| 화면 | 모바일(360px)·PC(1280px)에서 가로 스크롤이 없는지 |
| PWA 설치 | 주소창 설치 아이콘 또는 Safari 공유 → 홈 화면에 추가 |
| 결제 | 5단계에서 모의 결제 → 주문번호 표시 |
| 승인 API | `curl -X POST https://<도메인>/api/confirm -H 'Content-Type: application/json' -d '{}'` → 400 + `MISSING_PARAM` |

---

## 4. 결제 연동 (토스페이먼츠 결제위젯 v2)

### 흐름

```
[브라우저] 상품 선택 → 주문요약
   ↓ requestPayment(orderId, orderName, amount, successUrl, failUrl)
[토스 결제창] 카드 입력·인증
   ↓ successUrl?payment=success&paymentKey=...&orderId=...&amount=...
[브라우저] POST /api/confirm {paymentKey, orderId, amount, planId}
   ↓ (서버, Basic 인증: TOSS_SECRET_KEY)
[토스 승인 API] POST /v1/payments/confirm
   ↓
[브라우저] 승인 결과 표시 (주문번호·금액·수단·승인시각)
```

- 클라이언트 키는 `index.html` 안에서 읽습니다: `window.__BUCKET_CONFIG__.tossClientKey` 또는 5단계 하단 **결제 설정**(브라우저에만 저장).
- **시크릿 키(`live_sk_`/`test_sk_`)는 절대 HTML·JS에 넣지 마세요.** 서버 환경변수 `TOSS_SECRET_KEY`만 사용합니다.
- 금액은 서버가 `PLAN_PRICES`로 다시 계산해 비교합니다(`AMOUNT_MISMATCH`). 클라이언트가 보낸 금액을 그대로 승인하지 않습니다.
- 이미 승인된 주문(`ALREADY_PROCESSED_PAYMENT`)은 결제 조회로 상태를 확인해 중복 승인을 막습니다.

### 3단계로 켜기

| 단계 | 할 일 | 결과 |
|---|---|---|
| 1 | 토스페이먼츠 가입 → 상점관리자 → 개발자센터 → **테스트 API 키** 발급 | 결제창이 열리고 테스트 결제 가능 |
| 2 | 서버 환경변수 `TOSS_SECRET_KEY=test_sk_...` + 브라우저 결제 설정에 `test_ck_...` | 승인까지 end-to-end 동작 |
| 3 | 카드사 심사 완료 후 `live_sk_...` / `live_ck_...`로 교체 | 실결제 |

### 심사 전에 페이지가 갖춰야 할 것 (토스페이먼츠·카드사 공통 확인 항목)

- [x] 판매 상품 1개 이상 + 금액 표시 (5단계 이용권 3종: 9,900 / 29,000 / 149,000원)
- [x] 하단 사업자 정보: 상호·사업자번호·대표자·주소·연락처 — `비즈다 / 104-11-70314`
- [ ] **통신판매업 신고번호** — 발급 후 `window.__BUCKET_CONFIG__.business.ecomNo`에 넣으면 하단에 표시됩니다. (지금은 "신고증 발급 후 기입 필요" 배지)
- [x] 환불 규정·FAQ
- [x] **이용약관·개인정보처리방침·취소/환불 규정 전문** — 하단·결제 단계에서 모달로 열람
- [x] 비회원 결제 가능 (로그인 없이 결제)

---

## 5. 아직 없는 것 (실서비스 전에 붙일 것)

1. **주문 저장** — 지금은 승인 결과를 화면에만 표시합니다. Supabase/Firebase/Cloudflare D1 등에 `orders` 테이블을 만들고 승인 성공 시 저장하세요.
2. **웹훅** — 가상계좌 입금, 취소, 부분환불은 `/api/webhook`으로 받아 처리해야 합니다.
3. **영수증·안내 메일** — 승인 후 메일 발송(Resend, SendGrid 등)을 서버에 연결하세요.
4. **관리자 화면** — 요청서 접수·진행 상태 관리.
5. **이용약관·개인정보처리방침** — ✅ 2026-12-14에 `index.html` 안에 전문 모달로 구현했습니다. 별도 URL(`/terms`)이 필요하면 같은 문서를 꺼내 정적 페이지로 만들면 됩니다.
6. **앱인토스 전환 시** — 미니앱은 외부 링크 이동이 제한되므로, 제휴 예약 링크 화면은 웹에서만 쓰고 미니앱은 추천·일정·요청서 기능으로 구성해야 합니다. 자세한 내용은 `downloads/버킷서비스_출시_및_펀딩_실행계획.md` 참고.

---

## 6. 데이터·개인정보

- 선택값·체크리스트·요청서 초안: 브라우저 `localStorage`
- 서버로 가는 값: `paymentKey`, `orderId`, `amount`, `planId` (승인 요청에 필요한 최소 정보)
- 요청서는 대표님이 복사·전송하기 전까지 외부로 나가지 않습니다.
