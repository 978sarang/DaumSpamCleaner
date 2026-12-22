# 다음 메일 스팸 정리 (Android)

PC Chrome 확장프로그램과 같은 규칙으로, 휴대폰에서 다음(Daum) 메일의 스팸을 정리하는 앱입니다.

## 설치
[Releases → latest](../../releases/latest)에서 `DaumSpamCleaner_vX.Y.Z.apk`를 휴대폰으로 내려받아 설치합니다.
(처음 한 번 '출처를 알 수 없는 앱 설치' 허용이 필요합니다.)

## 사용
1. 앱 실행 → **다음 메일 로그인** → 로그인 후 **로그인 완료**
2. **배터리 최적화에서 제외** 버튼을 눌러 허용 (자동 정리가 멈추지 않게)
3. 자동 정리는 15분마다(안드로이드 최소 간격), 최근 2주 안에 온 새 메일만 처리
   - 스팸 → 휴지통(복구 가능)
   - 한글 이름 + 광고 아닌 제목 → 확인 필요 (알림)
   - 서울대·분당서울대병원·관공서 → 보류 (알림)
4. 2주 이전 메일은 **이전 메일 300/1000/3000건** 버튼으로 이어서 검사 → 확인 후 휴지통으로

## 구조 (v1.2.0부터)
판정·학습 로직은 `chrome-extension/rules.js`, `chrome-extension/core.js` 한 곳에만 있고,
PC 확장프로그램과 휴대폰 앱이 같은 코드를 씁니다. 앱은 빌드할 때 두 파일을 assets로 복사해 화면 없는 WebView에서 실행합니다.
백업 파일 형식도 같아서 PC ↔ 앱 사이에 학습 내용을 옮길 수 있습니다.

- `tests/core.test.js` — 공통 규칙 시험 (CI에서 APK 빌드 전에 실행)
- `app/src/main/assets/glue.js` — 앱 ↔ core.js 연결
- `JsEngine.kt` — WebView에서 rules.js·core.js·glue.js 실행
- `Cleaner.kt` — 자동 정리(15분)·이전 메일 검사·목록 처리·백업 (확장프로그램 content.js 와 같은 흐름)
- `DaumApi.kt` — 다음 메일 목록·이동 API (앱 안 로그인 쿠키)

## 예전 구조
- `Classifier.kt` / `Rules.kt` — 판정 로직과 기본 규칙 (PC 확장프로그램 content.js / rules.js와 동일)
- `DaumApi.kt` — 다음 메일 웹이 쓰는 목록·이동 API (앱 안 로그인 쿠키 사용)
- `Cleaner.kt` — 새 메일만 이어서 정리, 이전 메일 이어서 검사, 검사 기록
- `SpamWorker.kt` — WorkManager 15분 주기 작업 + 알림


## 버전 규칙
PC 확장프로그램(chrome-extension/manifest.json)과 휴대폰 앱(app/build.gradle.kts의 versionName)은 같은 버전 번호를 씁니다. 한쪽만 바뀌어도 둘 다 올립니다. 둘이 다르면 CI 시험이 실패합니다. (앱 1.5.0 → 1.16.0으로 맞춤)
