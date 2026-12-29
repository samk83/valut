# STATUS — JellyDock PrivateVault

Last Updated: 2026-12-29 (금고 열림 효과)

| Task / Thread | Status | Progress | Last Updated | Next Action | Owner Action | Branch |
|---|---|---|---|---|---|---|
| PRD 문서화 + 설계·보안 검토 | DONE | PR #1 Merge 완료 | 2026-10-30 | - | - | main |
| SPEC 승인 | BLOCKED | 초안 작성 | 2026-10-30 | Owner 승인 후 확정 | SPEC 승인 (확정: 사진+동영상, PIN 4자리+, iOS·Android 동시, 앱 내 카메라 포함) | - |
| Phase 1 Security PoC — 공통 보안 코어 | DONE | 코어 구현 + 테스트 60개 통과, PR #4 Merge 완료 | 2026-10-30 | - | - | main |
| Phase 1 Security PoC — 실기기 (Android/iOS 보안칩) | BLOCKED | 0 | 2026-10-30 | Android SDK 받기 / iOS 빌드 경로 결정 | `dl.google.com` 허용, Mac 여부 결정 | - |
| Phase 2 UI/UX 디자인 | DONE | 최종 시안 16개 화면 승인 (docs/DESIGN.md) | 2026-10-30 | 잠금 화면 점 표시를 입력 자릿수만큼으로 수정 | - | - |
| Android 테스트 앱 (APK) | DONE (실기기 검증 대기) | Expo 앱 + 보안 코어 연결, APK 빌드, 내부 QA 11건·PR 리뷰 2건 수정, PR #5 Merge | 2026-10-30 | Owner 실기기 설치·확인 | 실기기 테스트 결과 알려주기 | main |
| iPhone Expo Go 미리보기 + 승인 시안(19화면) 적용 | REVIEW | 시안 승인(10-31) 후 전 화면 시안대로 구현, 내부 QA 2회(각 5건·3건) 수정, 재게시. 실기기 확인 전 | 2026-10-31 | Owner iPhone 확인 | Expo Go로 다시 열어 확인 (PR #6·#7 Merge 완료) | main |
| 자료 무손실 설계 + 제약 (AC-50) | REVIEW | 이중 저장·자동 복구·촬영본 대기함·원본 일치 확인 구현, 테스트 80개 통과, 내부 QA 8건 수정, APK v0.2.0 | 2026-10-30 | PR #7 Merge 완료 | 실기기 확인 | main |
| iPhone·iPad 앱 (App Store 출시 준비) | DONE (실기기 검증 대기) | 보안 코어 Swift 이식(테스트 27개 통과, Argon2 결과 Android와 동일), Secure Enclave 키, iOS 네이티브 모듈, iPad·Duo 화면 대응, app.json·eas.json, 출시 가이드 | 2026-11-10 | EAS 빌드 → TestFlight (PR #8 Merge 2026-11-11, main) | 첫 `eas build` 실행(Apple 로그인 1회), TestFlight 실기기 확인, 정식 심사 제출 승인(L3) | main |
| 1.1 프리미엄(100개 무료 + $9.99 평생) + 새 폰 옮기기 | REVIEW | 전송 코어 Kotlin·Swift(테스트 + Android↔iPhone 상호 전송 통과), StoreKit 2·Play Billing 8 결제, 100개 제한·구매·복원·QR 옮기기 화면, Android 빌드 | 2026-11-11 | PR #10 Merge 완료 (main, 1.1 문구 11개 언어 포함). Owner 결정 2026-11-11: 옮기기 무료, iPhone 먼저 출시·Android는 나중, 첫 출시 = 1.1(인앱 구매 함께 제출). 다음: iPhone 1.1 빌드 → TestFlight → Paid Apps Active 확인 후 제출 | App Store Connect에 상품 등록(docs/PREMIUM_SETUP.md 1장, Apple 로그인 필요), 실기기 확인 | main |
| 앱 언어팩 (스마트폰 사용자 상위 10개국 + 한국어) | DONE (원어민 검토 권장) | 앱 문구 약 250개를 언어팩으로 분리, 11개 언어(영어·중국어 간체·힌디어·인도네시아어·포르투갈어(브라질)·러시아어·일본어·스페인어·독일어·터키어·한국어), 기기 언어 자동 선택, iOS 권한 안내문·이용약관 번역 | 2026-11-11 | PR #9 Merge 완료 (main) | 원어민 검토 권장(특히 이용약관), 실기기 확인 | main |
| 두 겹 잠금 (휴대폰 잠금 → 앱 PIN·패턴, C안) | REVIEW | 구현 + 11개 언어, 타입·언어팩·테스트 통과, Lint 새 오류 0건, 내부 QA 리뷰 11건 확인·주요 7건 수정 | 2026-11-12 | PR Merge 후 다음 iPhone 빌드에 포함 | PR 확인·Merge, TestFlight 실기기 확인 | feature/two-step-unlock |
| 사진 절대 손실 방지 (점검 + 수정) | DONE (실기기 검증 대기) | 점검 보고서 작성 → Owner 결정(파기 대신 대기 시간, 복사만 가져오기) → 구현: 대기 시간 잠금(1·5·15·60분), 맞는 PIN 횟수 버그 수정, 새 설치 판단 안전장치, 원본 삭제 기능·권한 제거, 11개 언어·약관. Kotlin 테스트 96개·Swift 42개·앱 테스트 5개·Android 컴파일 통과, 내부 QA 필수 2건·자동 리뷰 1건 수정, PR #19 Merge (PR #14 두 겹 잠금과 함께 동작) | 2026-11-12 | iPhone TestFlight 빌드에 포함 | 실기기에서 3회 틀린 뒤 대기 화면, 가져온 뒤 원본이 갤러리에 남는지 확인 | main |
| PIN 입력 칸 점 가운데 정렬 (TestFlight 빌드 3 피드백) | REVIEW | ui.tsx 한 줄 수정(alignContent center), 타입·테스트 통과, 배치 계산으로 위치 확인(위 0px → 가운데 14px) | 2026-11-12 | Merge 후 다음 TestFlight 빌드에 포함 | PR Merge, 새 빌드에서 확인 | fix/pin-dots-centered |
| 촬영 시 두 번 깜빡임 수정 | REVIEW | #24(빌드 4)·#31(빌드 5) 후에도 남음(Owner 실기기). 근본 원인 후보: expo-camera 기본 셔터 효과 자체 → 끄고 자체 1회 플래시로 교체, 사진 저장 중 화면 변화 0. 타입·테스트·언어팩 통과, Lint 새 오류 0건 | 2026-11-14 | PR Merge 후 빌드 6에서 확인. EAS Update(무선 업데이트) 도입 여부 Owner 결정 대기 | PR Merge, 무선 업데이트 결정, 빌드 6 실기기 확인 | fix/camera-flicker-root |
| 앱 삭제·재설치 대비 암호화 백업 + 복구 키 (무료) | REVIEW | 구현 완료: Kotlin·Swift 코어(iPhone↔Android 상호 복원), Android·iPhone 연결, 화면(복구 키·끝 4자 확인·폴더·자동 백업·복원·이어서 복원), 약관 v2026-11-12.2·11개 언어. 테스트 Kotlin 110·Swift 52·앱 5 통과, Android 컴파일 OK, 내부 QA 2회(지적 13건 수정) | 2026-11-12 | 실기기 확인 | PR 확인 후 Merge, 실기기 앱 삭제→재설치→복원 확인 | feature/encrypted-backup |
| 전체화면 갤러리 + 사진 검색 (OCR) | REVIEW | 시안 승인(2026-11-12) 후 구현: 홈 정리, 전체화면 갤러리, 폰 안 글자·사진 인식(iOS Vision / Android ML Kit), 암호화 검색 노트, 검색 화면, 사진 속 글자 표시·복사, 11개 언어. Kotlin·Swift 43개·앱 13개 테스트, 타입·Lint 새 오류 0 | 2026-11-12 | PR 검토 → Merge, 다음 iPhone 빌드에 포함 | PR 확인·Merge, TestFlight에서 검색 확인 | feature/gallery-photo-search |
| iPhone 개발용 앱 (PVV Dev, TestFlight 없이 화면 확인) | REVIEW | 별도 앱 ID(.dev)·이름 PVV Dev 변형, eas `development` 프로필, `npm run dev`, Dev 백업 폴더 분리(Swift 테스트 55개 통과), 안내서 docs/DEV_BUILD.md. 타입·앱 테스트 13개 통과, Lint 새 오류 0 | 2026-11-13 | Owner가 기기 등록·빌드·설치 → PR #31 확인 | `eas device:create`, `eas build --profile development` 실행(Apple 로그인), iPhone 설치 | feature/dev-build |
| 홈 화면 수정: 무료/Pro 표시 윗줄, 사진·비디오 카드 글씨 (빌드 4 피드백) | REVIEW | 구현, 타입·테스트 13개·언어팩 통과, Lint 새 오류 0 | 2026-11-13 | PR Merge 후 다음 iPhone 빌드에 포함 | PR 확인·Merge, TestFlight에서 확인 | fix/home-plan-badge-cards |
| 설정 맨 위 업그레이드 카드 (A안, Owner 승인 2026-11-16) | DONE (실기기 확인 대기) | 무료/거의 참(10개 이하 남음)/다 참/Premium 4가지 상태 카드, 가격은 스토어 값(없으면 가격 없이), 11개 언어. 타입·앱 테스트 14개·언어팩 통과, Lint 새 오류 0, 웹 화면 캡처로 확인 | 2026-11-16 | PR #37 Merge 완료 (2026-11-17, 1.1 승인 후). 1.1.1에 포함 | 1.1.1 빌드 후 TestFlight에서 확인 | main |
| 1.1.1 출시 준비 | REVIEW | 버전 1.1.1, What's New(영어·한국어) docs/release/1.1.1.md | 2026-11-17 | Owner production 빌드·업로드 → 심사 제출 | 1.1 Release, `eas build`·`eas submit` 실행, App Store Connect 제출 (L3) | main |
| 사진·동영상 여러 장 선택 파기 (A안, Owner 승인 2026-11-26) | REVIEW | 갤러리 길게 누르기→선택 모드, 탭·끌기·전체 선택, 아래 "파기 (N)" → 확인 화면(개수·사진/동영상 수·용량·미리보기)의 파기 버튼으로만 파기, 실패 항목은 선택 유지. 11개 언어. 타입·앱 테스트 26개·언어팩 통과, Lint 새 오류 0, 웹 화면으로 동작 확인 | 2026-11-26 | PR Merge → 다음 앱 버전 빌드에 포함 | 새 버전 빌드·제출 승인(L3), 실기기에서 길게 눌러 끌기 확인 | feature/multi-select-destroy |
| 앨범 폴더 (A안 홈 앨범 줄, Owner 승인 2026-11-26) | REVIEW | 홈 앨범 줄·폴더+ 버튼·이름 짓기, 선택 모드 "앨범에 넣기", 앨범 화면(⋯: 사진 추가·빼기·대표 사진·이름 바꾸기·앨범 삭제). 앨범은 라벨만(사진은 파기 버튼으로만 지워짐). 봉인 저장, 암호화 백업(albums.pvba)·새 폰 옮기기 포함(예전 버전과 호환). 11개 언어. Kotlin·Swift 테스트 + Android↔iPhone 상호 전송, 앱 테스트 34개, 타입 통과, Lint 새 오류 0, 웹 화면 확인 | 2026-11-26 | PR Merge → 다음 앱 버전 빌드(네이티브 변경 있음, 새 빌드 필요) | 새 버전 빌드·제출 승인(L3), 실기기 확인 | feature/albums |
| 앱 안 별점 요청 (Owner 승인 2026-11-27, ASO) | REVIEW | 가져오기 완료 뒤 조건(10개+·3일+·120일 간격·최대 3번) 맞을 때만 기본 별점 창. 타입 통과, 앱 테스트 38개 통과, Lint 새 오류 0 | 2026-11-27 | PR #45 Merge(2026-12-06) → 1.1.5 빌드(네이티브 모듈 추가, 새 빌드 필요) | 1.1.5 빌드·제출 승인(L3), 실기기 확인 | main |
| ASO 점검 + 1.1.5 스토어 문구 (영어·한국어·일본어·스페인어(멕시코)) | REVIEW | 4개국 71개 검색어 순위 측정(iTunes 검색 API), 경쟁 앱 비교, 이름·부제·키워드·설명 개선안을 docs/aso/listing.json에 반영(build.py 글자 수·중복 검사 통과). 설명의 옛 이름 Private Vision Vault 제거, 앨범·여러 장 선택 문장 추가 | 2026-11-27 | PR #44 Merge 완료(2026-12-06). 1.1.4 승인 후 1.1.5 빌드와 함께 App Store Connect 입력 | 1.1.5 빌드·제출 승인(L3) (별점 요청 넣기로 결정 2026-11-27) | main |
| Phase 3 MVP 개발 | TODO | 0 (미착수) | 2026-10-30 | 디자인 승인 후 | 개발 승인 | - |
| 베타 홈페이지 (jellydock.com/beta/myvisionvault) | REVIEW | PR #18·#23 Merge. 2026-11-13: 최신 앱 화면 11장(갤러리·사진 검색·백업)으로 영상·스크린샷·설명 교체, 오리지널 배경음악 추가, 개인정보처리방침에 백업·검색 반영 | 2026-11-13 | jellydock.com 배포(PC 연결 필요), Apple 승인 후 `reviewPending: false` | 배포 시 PC 켜기 | feature/beta-video-v2 |
| 소개 웹사이트 | DONE (미배포) | 영어 기본 소개 페이지 + 개인정보처리방침 + 글꼴 직접 호스팅 (한국어는 ko/ 보관). 1.1 내용(새 핸드폰으로 옮기기, 100개 무료 + 평생 프리미엄 $9.99, 11개 언어, iPhone 먼저 출시) 반영, PR #3 main 머지. 2026-11-12: 이름을 Private Vision Vault로 변경, 틀린 입력은 대기 시간(파기 없음)·가져오기는 복사 전용으로 문구 변경. 암호화 백업·복구 키 반영 (PR #27) | 2026-11-12 | 공개 배포 (Owner 승인 후) | 배포 방식 승인 (L3), 방침의 연락처 이메일·사업자 정보·시행일 [ ] 항목 | main |
| App Store ASO (검색·전환 최적화) | REVIEW | 이름 Private Vision Vault 확정 반영, 11개 언어 이름·부제·키워드·설명·프로모션·인앱 구매 문구(글자 수 자동 검사), 스크린샷 7장 순서·문구, 자동 촬영·합성 도구, EAS Metadata 파일 (docs/aso/) | 2026-11-12 | 스크린샷 154장 완료 (PR #19·#14·#15 화면). Owner 문구 확인 후 Merge | 문구 확인, 웹사이트 주소, 중국 본토 판매 여부 | docs/aso-listing |
| 외부 보안 감사 | TODO | 0 | 2026-10-30 | 견적 조사 | 비용 승인 (L3) | - |

GitHub Actions: 사용하지 않음.
| 금고 열림 효과 (PIN·패턴 통과 뒤, Owner 요청 2026-12-29) | REVIEW | 구현(0.7초, 다이얼 회전 → 문 열림), 타입 통과, 앱 테스트 38개 통과, Lint 새 오류 0, 웹 화면으로 실측 약 0.72초 확인 | 2026-12-29 | PR 확인 → 1.1.6 빌드에 포함(새 네이티브 코드 없음) | PR 확인·Merge, 실기기에서 속도·느낌 확인 | feature/vault-open-animation |
