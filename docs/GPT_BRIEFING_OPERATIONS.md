# GPT briefing operations and rollback

## 종목 브리핑과 오늘의 브리핑

- **종목 브리핑**은 최신 공식 TENX 최대 5개, MLG 최대 10개의 선정 지표와 채택된 사업 근거를 모델에 전달합니다. 모델은 회사별 선정 이유와 판단을 약화시킬 유의점으로 답합니다. 응답은 선정 실행·종목·근거에 묶어 기존 암호화 결과에 붙입니다. 원본 점수와 순위는 엔진이 정합니다.
- **오늘의 브리핑**은 두 전략의 공식 후보와 채택된 정성 근거, Radar, 검증된 뉴스, 과거 성과와 계절성을 함께 읽습니다. 선정·시장 관측·뉴스는 30일 미만의 최신 검증 자료를 사용하며, 새 경보는 해당 거래일에 확인된 신호만 인용합니다. 행동 결론을 먼저 쓰고 시장 판단과 관심 종목 근거를 별도 문단에 표시합니다. 브리핑 화면에는 투자 판단을, 판단 근거에는 관측 시각과 출처를 표시합니다.
- **시장 주요 뉴스**는 최근 24시간에 발행된 원문을 검증하고, 그 후보에서 미국 시장에 영향이 가장 큰 서로 다른 이슈를 최대 세 건 고릅니다. 금리·기업 이익·자금 흐름·유가·공급망에 미치는 변화의 크기와 직접성, 영향 범위를 비교합니다. 기업 실적과 전망은 원문에서 업종 파급이 뒷받침될 때 채택합니다. 같은 사건의 발표와 가격 반응은 한 건으로 묶습니다. 법안은 대상과 현재 단계를, 보고서는 실제 발표 기관을 밝힙니다. 주 출처와 발행 시점은 각각의 뉴스에서 열어 볼 수 있습니다.
- 노동통계국의 채용·고용·물가 발표, ISM의 제조업·서비스업 발표, AP의 주요 기술·시장 보도는 별도 경로로 후보를 확보합니다. 노동통계국 자료는 원문에 적힌 공개 시간부터 고려합니다. 주요 업종에 직접 영향을 주는 기업·정책 소식도 후보에 들어갑니다. 뉴스 게시 기록에서 비교한 원문과 선정한 원문을 확인할 수 있습니다.
- Screening의 비공개 게시 작업이 뉴스·브리핑을 만들고 Radar는 시장 관측을 게시합니다. 생성은 기존 공유 월간 예산과 승인된 자료 전송 범위 안에서 실행합니다. `GENERAL_SCREENER_AI_BRIEFING_ENABLED`와 `GENERAL_SCREENER_AI_STOCK_BRIEFING_ENABLED`로 따로 제어하며, 기존 `OPENAI_API_KEY`와 게시 암호를 사용합니다.
- 종목 브리핑은 변경된 후보 묶음을 한 번에 요청합니다. 선정 기록·근거·프롬프트가 같은 유효 결과는 다시 사용합니다. 다른 종목의 근거, 근거에 없는 숫자, 복제 문장이 들어온 응답은 게시 검증에서 제외됩니다. 화면 조회 시 API를 부르지 않습니다.
- 같은 지침으로 운영할 때 시장 뉴스와 시장 브리핑은 각각 한국 날짜당 한 번 호출할 수 있습니다. 새 공식 선정이 게시되는 날에는 종목 결과를 반영하는 메인 브리핑 호출 한 번을 별도로 허용합니다. 가격 이력 갱신은 메인 브리핑을 새로 호출하지 않습니다. 새 응답이 실패하면 현재 데이터에 연결할 수 있는 마지막 검증본이 남습니다.
- 운영 반영 전 게시자에 포함된 Dashboard 계약과 배포본의 계약 해시를 맞춥니다. 두 전략의 새 실행과 동일 자료 재게시를 검증하고, 실제 응답의 근거와 표현도 화면에서 확인합니다. 문제가 생기면 해당 기능 변수를 끄고 기존 암호화 결과를 화면에서 읽을 수 있는지 확인합니다.

## 2026-11-17 development review

The development reader translates `provider_timeout` and `provider_http_error`
into Korean hold reasons. An unknown failure reason uses a fixed message rather
than showing provider internals. TENX Q remains unevaluated and the producer's
numeric ranking stays authoritative. Optional Radar news delivery now has a
15-second deadline covering both response headers and the encrypted body; a
timeout follows the existing unavailable state and lock still cancels requests.

For final visual review without a new password, start the existing Vite dev server
and open `/qualitative-preview.html`. Select `qualitative-review.json` from an
isolated engine validation run. The file must use `gpt_qualitative_review_v1`,
`numeric_current=false` and `full_cohort_evaluation=false`. The screen uses the
same `StockBriefing` component, local fonts and design tokens as the screener.
It labels the historical numeric score and limited current news separately;
an API failure is displayed as a held evaluation, never Q=0 or a completed model
response. Its receipt shows only the run ID, source SHA and request count.

The selected file lives only in page memory and is cleared by closing the data
or reloading. No password is created or stored. This separate development entry
is absent from the production build, and `verify:build` rejects its inclusion.
Never place the actual review JSON in the checkout or public assets. Existing
production ciphertext, publication journals and Pages deployment remain unchanged.

This change implements the GS-GPT-02 presentation contract. MLG/TENX producers
own classification, numeric application and cohort ranking. MarketRadar owns
news selection and costs. This repo has no paid API calls, financial credentials,
or model budget ledger. Do not add browser API keys or provider requests.

## Development state and launch gate

The pinned baseline is `88943f60e4b9fcfa31c97bf397702aab695aac65`.
It is preserved remotely as `backup/pre-gpt-development-20261107`; development
uses `codex/gpt-screener-development-20261107`. The old 11/6 backup is not the
current baseline. Source backups do not contain secrets or externally retained
state. No production publish/deployment is authorized by this document.

`VITE_GPT_NEWS_ENABLED` is unset/false by default. Set it to `true` only for a
reviewed deployment with the producer's compatible encrypted sidecar. MLG/TENX
optional enrichment appears only when the authenticated screener payload contains
it. A deployment flag does not grant provider access, legal rights, budget, or
approval to switch producer pipelines.

Disable news by rebuilding with the flag unset/false. Disable stock enrichment
at the producer; existing numeric-only payloads remain compatible. To restore
source, review and deploy the pinned backup through the existing release process;
do not reset live encrypted feeds, journals or publication receipts to older
versions. Confirm existing decryption, ranking, build/publication clock and
retained data guards after rollback. Never commit secrets or synthetic test data
to `public/data/`.

## Verification

Run `npm run check`, `python -m unittest discover -s tests -p test_pages_artifact.py`
and `npm run test:browser -- tests/browser/briefing.spec.mjs`. Synthetic browser
fixtures cover full detail, overview, disclosure, history navigation, mobile
widths and lock cleanup. `tests/briefing.test.mjs` covers invalid links, unknown
statuses, future evidence, S/Q/T and MLG deltas, duplicate events and cache ages.
`tests/news-envelope.test.mjs` covers authenticated roundtrip, wrong credentials,
AAD separation, ciphertext tampering and malformed optional data. Do not repeat
full production CI or live provider calls just to test this renderer.


## 2026-11-11 isolated integration

The original development branch incorporates Dashboard main `423d2a8` without
changing its encrypted payload, Radar feed, observation or journal blobs. Pages
continues to publish main only; a development CI push is read-only validation.
No production flag, password, score engine or ranking rule changes here.

Company briefings accept the producer's limited-positive MLG E=.80 and up to
100 distinct validated event records. The first three business assertions are
visible; further business facts and excluded assertions expand on demand. This
limit applies to company evidence, not Radar's separate maximum three headlines.
Opinion, donation itself, nonbusiness and numeric-duplicate badges use normalized
producer fields. Conflicting excluded Q is quarantined rather than recalculated.
The public adapter carries only bounded enum/number metadata, never raw quotes,
provider traces or credentials. An independent supported business assertion in the
same article remains eligible. Its URL and publication clock stay attached to it.

The private review preserves original proposals separately from normalized
adoption. Old unclassified responses remain labelled as the earlier harness and
are not represented as a fresh classification pass. A new v3 model response has
not yet been paid for or verified. Actual Radar search adoption (1) and stored
response revalidation (3) remain distinct; neither is a new search on rebuild.

Validation: Node24 `npm run check`, Pages artifact guard and TEST_ONLY Playwright
at 320/390/1440px. Browser plugin not available in the local environment; local
Chromium additionally fails socket creation (EPERM), so the existing development
CI runs its normal pinned Chromium validation. A passing compile is not visual QA.
Screenshots are synthetic only; no private source or password is committed.

All new paid work is paused: the specific five-call / $0.04 plan is closed after
five calls. The existing shared allocation has $0.002727 unreserved capacity;
the owner's monthly $50 ceiling is not an automatic additional call allowance.
Site refresh and new Library uploads remain separately restricted. This source
integration does not refresh the user's previously delivered private preview.


## Resume: stored-review compatibility (2026-11-11)

Opening the unchanged Library v12 bundle exposed a renderer contract regression:
74 of 670 stored events used canonical `routine`, `unknown` or `clean` states
that the new display validator omitted. The actual company schema has seven
states; `resolved` is a stage, not an eighth state. The display now accepts the
same enum, labels routine as limited risk and unknown as uncertainty, and keeps
risk badges when `new_state=false`. Only positive/clean premiums become neutral
for no incremental change, matching the existing producer behavior.

The original 242 company cases, 121 numeric rows, dates and all source/proposal
bytes remain unchanged. The existing Radar proof still distinguishes actual 1
from cached 3. No stored response is relabelled as a v3 model classification.
Two new focused compatibility checks and actual v12 import passed. Earlier full
regression and paid calls are not rerun for this resume; any future release must
record its own applicable acceptance evidence. The local preview candidate is
prepared without refreshing Site or saving new Library versions.

### Native publisher browser regression

Use the engine's `scripts/build_general_screener_payload.py` on a private copy of tracking data. Include both strategies and at least one newly enriched recommendation when verifying a publisher or schema change. Keep its JSON outside the checkout and the public assets directory.

Run `SCREENER_PUBLISHED_REVIEW_FILE=/absolute/private/payload.json npx playwright test tests/browser/publisher-local.spec.mjs` in the dashboard checkout. The test encrypts the supplied output with an ephemeral test credential, opens the regular local dashboard, and visits one detail for every strategy and assessment status present. This exercises decryption and the display contract. Live collection, provider access, and cohort coverage require separate evidence.
