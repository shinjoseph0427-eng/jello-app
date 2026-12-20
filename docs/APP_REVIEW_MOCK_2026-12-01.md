# Jello App Review 모의 심사

- 점검일 2026-12-01
- 대상은 현재 작업 트리, 운영 Supabase 및 공개 웹페이지, App Store Connect 초안 1.0.0, 기존 iOS STORE 빌드 24와 내부 설치용 빌드 31–33이다.
- iOS SDK 경고를 해결한 `1.0.0 (35)`의 내부 TestFlight 배포를 Apple API에서 확인했고, 사용자가 실기기 테스트 완료를 보고했다. 심사자 정보는 Apple 초안에 저장했다. 정식 심사 준비에는 콘텐츠 필터링 검증과 App Privacy 설문 등록이 남아 있다. 외부 검수 서비스 도입은 이후로 미룬다.
- 2026-12-02에 App Store 1.0.0 초안에 빌드 35와 iPhone 스크린샷 네 장을 연결했다. Apple이 두 화면 규격의 파일 8개를 모두 처리했다.

## 후속 수정 및 재검증

| 항목 | 현재 증거 | 남은 확인 |
| --- | --- | --- |
| 공개 안내 일치 | 운영 `/privacy`, `/terms`와 영문·국문 스토어 문구를 비공개 기능에 맞췄다. App Store Connect 영문 설명, 개인정보처리방침 및 지원 URL을 저장한 뒤 다시 읽어 대조했다. 초안 버전을 앱의 `1.0.0`과 맞췄다. | App Privacy 설문의 수집 항목과 공개 라벨 대조 |
| 심사자 접근 | App Review Information에 연락처, 두 데모 계정, iPhone 한 대 또는 두 대로 따라 할 영문 안내를 저장했다. 저장한 두 계정의 로그인과 합성 사진 전송·답장·완성을 운영 API에서 다시 확인했다. | 심사자 전용 링크를 통한 iPhone 화면 동작은 별도 확인 |
| 신고 운영 | 합성 메시지 신고가 운영자 목록에 들어오고 `open → reviewing → dismissed`로 처리되는 것을 확인했다. | 운영 담당자 및 실제 대응 시간 확인 |
| 삭제 | Supabase가 금지한 Storage 직접 SQL 삭제를 제거했다. 폐기용 이메일 계정으로 삭제를 재시험해 Auth 계정·합성 아바타 제거 및 대기열 완료를 확인했다. | iPhone에서 Apple 인증과 토큰 폐기, Google 로그인으로 만든 계정 삭제, 보존 기간 및 재시도 스케줄 확인 |
| 콘텐츠 검수 | 계정별 동의 기록과 철회, 동의 검증 후에만 외부 요청을 보내는 서버 함수를 배포했다. 합성 입력과 모의 HTTP로 8개 회귀 검사를 통과했다. 운영·데모 모드는 모두 비활성 상태다. | 검수 제공자 승인·서버 키, 합성 데이터로 사진·문자·음성의 실제 허용 및 차단 확인, 동의 UI 실기기 확인 |
| Expo SDK | SDK 57 권장 패치 버전을 맞춘 뒤 Expo Doctor 21개 항목 전체가 통과했다. | 새 배포용 IPA의 매니페스트와 서명 재확인 |

일반 온보딩의 Apple·Google 두 버튼은 유지된다. 심사 데모는 [전용 링크](https://jellotwosides.com/review-access)에서 시작한다. 데모 비밀번호는 저장소와 이 문서에 넣지 않는다.

### 외부 검수 서비스 도입 시 확인할 항목

1. OpenAI 문서의 사진·텍스트 검수와 음성 전사 보존 조건 및 적용할 계정 설정을 검토하고, 제공자 사용이 승인되면 키를 서버 비밀로 등록한다. 실제 콘텐츠는 개인정보 고지와 앱의 계정별 명시적 동의를 확인한 뒤에만 전송한다. [OpenAI 데이터 처리 문서](https://developers.openai.com/api/docs/guides/your-data) · [Apple 5.1.2](https://developer.apple.com/app-store/review/guidelines/)
2. 테스트는 `review_only=true`로 데모 계정에 한정한다. `EXPO_PUBLIC_CONTENT_MODERATION_ENABLED=true`인 후보에서 합성 허용·차단 사례와 제공자 장애를 시험한 뒤 데모 모드 설정을 원복한다.
3. 실제 사용자 대상 전환은 호환 클라이언트가 준비된 뒤 별도로 한다. 앱은 승인 없이는 콘텐츠를 저장하지 않도록 서버와 함께 검증한다.

최종 아이콘 원본은 마지막에 첨부한 **어두운 그라데이션 속 젤로 텍스트** 이미지다. 파일은 1254×1254의 불투명 RGB PNG다.

### 최종 아이콘과 검수 회귀 점검

- 첨부 원본을 Expo의 iOS 아이콘 파이프라인으로 명암 변경 없이 크기만 변환해 1024×1024 불투명 RGB PNG로 확인했다. `assets/images/jello-app-icon.png`에 적용했다.
- 검수 회귀 테스트 8개에서 텍스트 승인 기록, 검수 거부와 장애 시 기록 미생성, 비활성 사용자·키 누락·요청 제한에서 외부 호출 방지, 동의 누락과 철회 후 다음 외부 요청 차단, JPEG의 파일 버전 검증, 음성 전사 후 검수를 확인했다. 테스트는 합성 입력과 모의 HTTP만 사용했다.
- 검수 서비스에는 사진의 개인 저장소 경로나 서명 URL 대신 JPEG 바이트만 전달하도록 변경했다. 운영 모드와 데모 모드가 모두 꺼져 있고 실제 제공자 검증은 외부 서비스 도입 시 진행한다.
- 운영 DB의 심사 계정 격리를 검증했다. 심사 계정과 일반 계정 간 검색·친구 요청·초대는 양방향으로 제한되며 심사 계정끼리의 검색·친구 목록과 일반 공개 초대 링크의 미리보기는 정상 작동했다. 적용 전에 두 계정 유형을 잇는 기존 친구·요청·Moment·채팅 기록이 없는 것도 확인했다.
- 운영 DB의 롤백 트랜잭션에서 본인 동의 저장·철회, 타인 동의 읽기·수정 거부를 확인했다. 실제 운영 모드와 데모 모드는 비활성이며, 동의 UI는 검수가 설정된 빌드에서만 노출한다.
- App Store Connect 초안에 채팅과 사용자 콘텐츠가 있음을 표시했다. 친구에게만 개별 전달하고 콘텐츠를 널리 확산시키는 공개 피드가 없어 `Social Media` 공개 확산 항목은 아니요로 응답했다. Apple API로 저장한 뒤 응답 네 개를 다시 대조했다. [Apple 연령 등급 정의](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/)
- 운영 정책의 조건부 검수 고지 배포 후 `/privacy`, `/terms`, `/review-access`의 HTTP 200 응답과 AASA의 심사 접근 경로를 다시 확인했다.

### 배포 설정

- EAS `review-preview`는 등록된 iPhone에서 설치와 핵심 기능을 확인할 수 있는 내부 배포 빌드다. 운영 백엔드에 연결되므로 모의 심사에는 전용 계정과 합성 미디어를 사용한다.
- [내부 빌드 31](https://expo.dev/accounts/shinjoseph0427/projects/jello-two-sides/builds/97a033d1-47c7-4cc9-84d1-3b6743b4ed83)의 IPA에서 iOS SDK 26.5, 카메라 패치, 위젯 확장과 App Group, 루트 개인정보 매니페스트와 사유 `CA92.1`, 동일한 두 기기를 포함한 앱·위젯 프로비저닝을 확인했다. Greenlight의 소스 분석은 루트 매니페스트와 User Defaults를 계속 경고했으나 두 항목을 IPA에서 직접 확인했다. Meta의 Hermes JavaScript 엔진은 Apple 목록의 Imgur Hermes와 별개라는 공급자 설명을 확인했다. [Meta Hermes 유지보수자 답변](https://github.com/facebook/hermes/issues/1216)
- [내부 빌드 32](https://expo.dev/accounts/shinjoseph0427/projects/jello-two-sides/builds/def79537-c553-49d3-b066-c99a36d30a8b)에서 SDWebImage를 소스로 빌드해 공식 `SDWebImage.bundle/PrivacyInfo.xcprivacy`와 파일 타임스탬프 사유 `C617.1`을 확인했다. 총 매니페스트는 19개다. [SDWebImage Podspec](https://github.com/SDWebImage/SDWebImage/blob/5.21.7/SDWebImage.podspec)
- 빌드 31과 32 모두 위젯 `CFBundleVersion`이 `1`이었다. EAS 버전 소스를 `local`로 바꿔 앱과 위젯이 생성 단계에서 같은 `app.json` 빌드 번호를 받도록 했다. 자동 증가를 유지하고 빌드 33의 입력이 `33`으로 갱신된 것을 확인했다. [Expo 빌드 번호 관리](https://docs.expo.dev/build-reference/app-versions/)
- [실기기 검증용 내부 빌드 33](https://expo.dev/accounts/shinjoseph0427/projects/jello-two-sides/builds/f70c21c6-7ffc-4565-9692-c608bc737592)은 앱과 위젯 모두 `1.0.0 (33)`이다. IPA에 iOS SDK 26.5, 카메라 패치, 개인정보 매니페스트 19개가 들어 있다. 두 실행 파일에서 App Group을 확인했으며 앱에 Apple 로그인, APNs 프로덕션 및 Universal Link 권한이 있다. 앱과 위젯이 같은 두 iPhone을 프로비저닝한다. Apple CDN이 `/invite`와 `/review-access` 설정을 제공한다.
- 빌드 33에 대한 Greenlight의 소스 검사 출력은 치명 2건 및 경고 16건이다. 두 치명 항목은 생성형 iOS 프로젝트의 루트 매니페스트 및 User Defaults 사유를 소스에서 찾지 못한 결과다. 빌드 33 IPA의 실제 `Info.plist`와 루트 매니페스트를 꺼내 함께 검사하자 치명 0건, 심각 0건, 경고 16건이었다. App Store Connect가 실제 제출용 바이너리를 처리한 결과는 아직 없다.
- EAS `testflight` 프로필로 [배포용 빌드 34](https://expo.dev/accounts/shinjoseph0427/projects/jello-two-sides/builds/f7a9df62-27ae-4ed5-8225-e95ca93c7195)를 생성했다. IPA에서 첨부 아이콘, 앱·위젯 버전 `1.0.0 (34)`, App Store 프로비저닝, 카메라 패치, 개인정보 매니페스트 19개 및 서명된 권한을 확인했다.
- [업로드 기록](https://expo.dev/accounts/shinjoseph0427/projects/jello-two-sides/submissions/1ac9e9a5-96a3-45aa-9fa6-831a2f396636)과 [App Store Connect TestFlight](https://appstoreconnect.apple.com/apps/6829979463/testflight/ios)를 대조했다. 빌드 34의 Apple 처리 결과는 `VALID`, 내부 그룹 상태는 `IN_BETA_TESTING`이다. 외부 상태는 `READY_FOR_BETA_SUBMISSION`이다.
- App Store Connect API에서 TestFlight 내부 자동 배포 그룹 1개, 외부 그룹 0개, 최신 기존 업로드 번호 24의 `VALID` 처리를 확인했다. 새 빌드가 올라가면 내부 그룹의 자동 배포 상태를 확인한다.
- 완성된 IPA의 아이콘·서명·개인정보 매니페스트를 확인한 뒤 해당 빌드 ID를 `npx eas-cli@latest submit --platform ios --profile testflight --id <빌드_ID>`로 업로드한다. App Store Connect의 처리 결과와 내부 그룹 배포 여부를 확인한다. [Expo Submit](https://docs.expo.dev/build/automate-submissions/) · [Apple 내부 테스터 안내](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers)

### iOS SDK 경고 ITMS-90725 재검증

- 빌드 34의 배포 프로필에 iOS 빌드 이미지가 지정되지 않아 EAS가 Expo SDK 57의 기본 Xcode 26.6 이미지 `macos-tahoe-26.5-xcode-26.6`를 사용했다. 실제 컴파일 로그의 `iPhoneOS26.5.sdk`, 앱과 위젯의 `DTSDKName`, 두 실행 파일의 Mach-O `LC_BUILD_VERSION`이 모두 iOS SDK 26.5를 가리켰다. Apple 업로드 기록도 처리 완료와 함께 경고 `90725`를 반환했다. [Apple 업로드 요건](https://developer.apple.com/app-store/submitting/) · [EAS 이미지 선택](https://docs.expo.dev/build-reference/infrastructure/)
- 배포 프로필을 안정 버전 Xcode 27.2 이미지에 고정했다. EAS 빌드 시작 시 iOS SDK가 27 미만이면 중단한다. Expo SDK 57에서 iOS 27 실행에 필요한 UIKit 씬 지원을 활성화했다. [Expo 씬 설정](https://docs.expo.dev/versions/v57.0.0/sdk/build-properties/)
- [빌드 35 로그](https://expo.dev/accounts/shinjoseph0427/projects/jello-two-sides/builds/8f8db9f4-95d7-4f98-8284-a4a113a8747b)는 Xcode 27.2 `27B52`, SDK 사전 검사 27.2 및 실제 컴파일 경로 `iPhoneOS27.2.sdk`를 기록했다. IPA의 앱과 위젯은 각각 `DTSDKName=iphoneos27.2`, 실행 파일의 SDK `27.2.0`, 최소 iOS `16.4`, 빌드 번호 35를 기록했다. IPA에서 앱의 씬 델리게이트, App Store 프로비저닝, 서명된 권한, 첨부 아이콘, 개인정보 매니페스트 19개를 확인했다.
- [업로드 기록](https://expo.dev/accounts/shinjoseph0427/projects/jello-two-sides/submissions/c13458fd-3031-41f9-9554-5736fa65eab2)과 [Apple TestFlight 빌드 35](https://appstoreconnect.apple.com/apps/6829979463/testflight/ios/d5d77477-bf9f-4679-9d38-c01f62e18e9f)를 대조했다. 빌드 35의 Apple 업로드 상태는 `COMPLETE`이고 경고와 오류는 각각 0건이다. 빌드는 `VALID`, 내부 상태는 `IN_BETA_TESTING`이다. 외부 상태는 `READY_FOR_BETA_SUBMISSION`이며 App Store 심사 중인 버전은 없다. [Apple 업로드 상태](https://developer.apple.com/help/app-store-connect/reference/app-uploads/build-upload-statuses/)

## 정식 App Store 심사 전에 확인할 항목

| 항목 | 판정 | 증거와 통과 조건 |
| --- | --- | --- |
| 1.2 사용자 생성 콘텐츠 | 차단 | 합성 신고의 접수와 검토·조치를 운영 서버에서 확인했다. 게시 전 검수는 제공자 키와 승인 후 합성 데이터로 검증해야 한다. 실제 사용자에게 적용하기 전 개인정보 고지와 운영 담당자도 확인한다. |
| 2.1 심사자 접근 | 실기기 미검증 | 심사 전용 링크, 데모 계정 및 운영 데이터 격리를 구현했다. 새 기기에서 링크를 열고 로그인해 Two Sides 사진 교환, 채팅, 위젯까지 확인한다. |
| 2.1 핵심 기능과 안정성 | 미검증 | STORE 빌드 24의 실행 파일에 iOS 카메라 패치의 표시 문자열이 없다. 개발 빌드 30에는 있다. 물리적 iPhone에서 검은 화면 문제가 해결됐는지와 최신 소스의 두 계정 간 전송·답장을 확인해야 한다. |
| 2.3 및 5.1.1 개인정보·설명 정확성 | App Privacy 확인 대기 | 운영 `/privacy`·`/terms`, App Store Connect 영문 설명과 URL, 연령 등급 응답을 확인했다. App Privacy의 수집 항목 및 공개 라벨은 별도로 확인한다. |
| 4.8 로그인 | 구현 확인, 실기기 미검증 | 현재 iOS 진입 화면에 Apple과 Google 버튼이 직접 표시되며 Supabase 운영 설정에서 두 공급자가 활성화되어 있다. 로그인 성공·취소·복귀·세션 복원 및 Apple 이메일 가리기는 기기에서 확인해야 한다. |
| 5.1.1(v) 계정 삭제 | 구현 확인, 실기기 미검증 | 앱 안에 삭제 기능이 있고 서버 코드가 Apple 토큰 폐기를 요청한다. 폐기 요청의 실제 성공, 세션 종료, 사용자 데이터와 미디어 처리 결과는 각각 폐기 가능한 Apple·Google 계정으로 검증해야 한다. |

## 실행한 검사

- 현재 작업 트리의 TypeScript, Expo lint, Git 공백 검사 및 iOS 번들 생성이 통과했다.
- 운영 Supabase의 DB 린트에서 오류를 발견하지 않았다. `npm audit --omit=dev` 결과는 0건이다.
- Expo SDK 57 패치 버전을 맞춘 후 Expo Doctor 21개 항목이 모두 통과했다.
- 격리한 현재 소스와 기존 STORE IPA에 Greenlight v0.2.0을 실행했다. 치명 2건과 경고 23건이 나왔다. 치명 2건은 소스에서 PrivacyInfo 및 User Defaults 사유 선언을 찾지 못한 결과다. 빌드 24 IPA에서 루트 PrivacyInfo와 User Defaults 사유 `CA92.1`을 직접 확인했다. 출시 후보에서 다시 대조해야 한다.
- 빌드 24는 앱 ID `app.jello.twosides`, iOS SDK 26.5, 최소 iOS 16.4다. IPA 안에 개인정보 매니페스트 18개, 위젯 확장, 시작 스토리보드 및 카메라·마이크 사용 설명이 있다. 프레임워크별 매니페스트 경고는 다음 출시 후보의 실제 리소스 번들과 App Store Connect 처리 결과에 대조한다.
- 운영 지원 웹페이지와 두 도메인의 AASA 응답을 확인했다. AASA에 앱 식별자와 `/invite` 경로가 있다. Safari 및 메시지에서 실제 초대 링크를 눌러 설치 상태에 따라 정상 동작하는지 확인해야 한다.
- 첨부 아이콘은 1254×1254의 알파 채널 없는 RGB PNG다. 빌드 시 1024×1024 아이콘 산출물과 홈 화면의 시스템 마스크 결과를 확인한다. 첨부 원본과 현재 앱 아이콘은 변경하지 않았다.

## 실기기 테스트 기록 및 점검표

사용자가 iPhone 실기기 테스트 완료를 확인했다. 확인은 사용자 보고를 기준으로 기록하며 새 TestFlight 후보의 IPA는 별도로 검사한다.

1. iPhone 두 대 또는 두 세션에서 Apple·Google 로그인, 프로필 설정, 초대 링크 열기와 수락을 확인한다.
2. 카메라 탭 진입·전후면 전환·재촬영·권한 거부 후 복구를 확인한다. 사진 촬영, 친구 전송, 수신, 답장, Two Sides 완성까지 기록한다.
3. 네트워크를 끊고 사진을 보낸 뒤 앱을 종료·재실행한다. 연결 복구 시 전송이 이어지고 수신자별 Moment가 한 건씩만 생성되는지 확인한다.
4. 텍스트·사진·음성 채팅, 차단 후 접근 차단, 신고부터 운영자 처리, 푸시 탭 이동, 위젯 설치·갱신을 확인한다.
5. 마지막에 폐기용 계정을 삭제한다. Apple 토큰 폐기와 두 계정의 삭제 후 접근을 확인한다.
6. 차단 항목 해소 후 첨부 아이콘을 넣은 STORE 빌드를 생성한다. 해당 IPA에서 아이콘과 개인정보 매니페스트를 확인한 뒤 내부 TestFlight로만 업로드한다. 스크린샷은 사용자가 등록한다.

## 기준

- [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- [심사에 필요한 데모 접근 정보](https://developer.apple.com/help/app-review/before-submitting-for-review/complete-review/)
- [Apple 토큰 폐기 및 계정 삭제](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple)
- [iOS SDK 최소 요구사항](https://developer.apple.com/support/upcoming-requirements/requirement-20260428a)
- [Apple 아이콘 가이드](https://developer.apple.com/design/human-interface-guidelines/app-icons/)
- [TestFlight](https://developer.apple.com/testflight/) 및 [Greenlight](https://github.com/RevylAI/greenlight)

### App Review Information 등록 확인

- [App Store Connect 1.0.0 초안](https://appstoreconnect.apple.com/apps/6829979463/distribution/ios/version/inflight)에 사용자가 지정한 심사 담당자 정보와 지원 이메일을 저장했다. 기본 계정은 Sign-In Information에, 두 번째 계정과 영어 테스트 순서는 비공개 Notes에 넣었다. API로 다시 읽어서 저장된 정보를 대조했다. 버전 상태는 `PREPARE_FOR_SUBMISSION`이다. [Apple 심사자 정보 필드](https://developer.apple.com/documentation/appstoreconnectapi/app-store-review-details)
- 심사자는 iPhone에서 [Jello 심사 전용 링크](https://jellotwosides.com/review-access)를 열고 데모 계정으로 로그인한다. 이미 서로 친구인 두 계정으로 카메라 촬영과 전송, Moments에서 **Add your side**, 답장 전송, 완성 사진 확인을 할 수 있다. 같은 iPhone에서는 프로필에서 로그아웃한 뒤 링크를 다시 열면 된다.
- 등록한 두 계정의 로그인, 한 장이 도착한 상태, 답장 후 완성 상태, 두 계정 각각에서 양쪽 JPEG 다운로드를 운영 Supabase API에서 확인했다. 완성된 합성 사진 예시를 데모 저널에 남겼다. 심사 페이지와 Apple CDN의 Universal Link 설정은 HTTP 200이다. 심사 기기에서의 링크 열기는 직접 실행하지 못했다.

### App Store 스크린샷 및 제출 상태

- 2026-12-02에 첨부한 네 장을 iPhone 중간 화면 `1206 × 2622` 및 큰 화면 `1320 × 2868`의 불투명 PNG로 변환했다. 디자인의 비율을 유지하면서 양옆 배경 여백을 다듬고 상단 배경을 연장했다. [Apple 스크린샷 규격](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications)
- 영어 스토어 페이지에 Two Sides, 사진 교환, 홈 화면 위젯, 친구 찾기 순으로 등록했다. App Store Connect에서 두 세트의 크기, 순서, 체크섬, 처리 상태 `COMPLETE`를 대조했다. [App Store Connect 1.0.0 초안](https://appstoreconnect.apple.com/apps/6829979463/distribution/ios/version/inflight)
- 검증된 빌드 35가 초안에 연결됐으며 수출 규정 값 `usesNonExemptEncryption=false`와 필수 심사자 연락처 및 데모 정보가 있다. 초안 상태는 `PREPARE_FOR_SUBMISSION`이다.
- App Privacy 게시를 확인할 수 없었고, 운영 DB에서 콘텐츠 필터링 설정 `enabled=false`, `review_only=false`를 확인했다. Apple이 게시 전 필터링 수단을 요구하므로 제출은 보류했다. 출시 지역 리소스도 공식 API에서 조회되지 않아 App Store Connect의 Pricing and Availability에서 확인이 필요하다. [Apple 심사 가이드라인 1.2](https://developer.apple.com/app-store/review/guidelines/#user-generated-content) · [Apple 출시 설정](https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/overview-of-publishing-your-app-on-the-app-store/)

### App Privacy 입력 대조표

빌드 35, 앱과 서버 코드, 외부 서비스의 데이터 수집 문서를 대조했다. [App Privacy](https://appstoreconnect.apple.com/apps/6829979463/distribution/privacy)에서 **Yes, we collect data from this app**을 선택하고 아래 유형을 추가한다. 모든 유형에서 **Used for Tracking**은 **No**다. 표의 **계정 연계**는 Apple의 **Linked to the User** 답변이다. [Apple 개인정보 유형](https://developer.apple.com/app-store/app-privacy-details/)

| Apple 데이터 유형 | 수집 목적 | 계정 연계 | Jello 수집 근거 |
| --- | --- | --- | --- |
| Name | App Functionality | Yes | Supabase 프로필에 저장하는 표시 이름 |
| Email Address | App Functionality | Yes | Apple·Google 로그인과 데모 이메일 로그인 |
| Contacts | App Functionality | Yes | 서버의 친구·차단 관계를 구성하는 소셜 그래프. iPhone 주소록의 이름과 번호는 초대 대상을 고르는 데 기기에서 처리한다. |
| Emails or Text Messages | App Functionality | Yes | 친구 간 비공개 채팅 문자와 발신·수신 계정 |
| Photos or Videos | App Functionality | Yes | Moment, 아바타, 채팅 사진 |
| Audio Data | App Functionality | Yes | 채팅 음성 녹음 |
| Customer Support | App Functionality | Yes | 지원 요청에 포함되는 계정 식별 정보와 문의 내용 |
| Other User Content | App Functionality | Yes | 콘텐츠 신고 사유와 사용자가 제출한 신고 설명 |
| User ID | App Functionality | Yes | 계정 UUID, 로그인 식별자, 사용자 이름 |
| Device ID | App Functionality, Analytics | Yes | 계정에 저장하는 푸시 설치 식별자와 토큰. 별도의 계정 비연계 Expo Update 설치 ID는 업데이트 배포와 설치 집계에 쓰인다. |
| Product Interaction | App Functionality | Yes | 반응, 알림 및 채팅 읽음·수신 상태 |
| Other Diagnostic Data | App Functionality | Yes | 계정에 연결된 푸시 배달 영수증·실패 코드 및 운영 요청 로그 |
| Crash Data | App Functionality | No | Expo Update의 시작 실패 메시지와 실패한 업데이트 ID. 빌드 35의 IPA에서 시작 시 Expo Update가 활성화된 것을 확인했다. |
| Coarse Location | App Functionality | Yes | Supabase 운영 요청 로그가 기록하는 IP 기반 국가 정보. 서명된 사용자 요청을 계정 ID로 조회할 수 있는 호스팅 로그를 포함한다. |

Expo Update의 계정 비연계 진단과 Supabase의 운영 로그도 설문에 반영했다. [Expo Update 개인정보 신고 안내](https://docs.expo.dev/eas-update/store-privacy-declarations/) · [Supabase 로그 필드](https://supabase.com/docs/guides/observability/log-field-reference)

Privacy Policy URL은 `https://jellotwosides.com/privacy`다. App Privacy 설문의 저장 및 **Publish**는 아직 남아 있다. Apple 공개 API 4.6.1에서 해당 설문의 쓰기 경로를 찾지 못했고, computer-use 스킬의 브라우저 연결도 사용할 수 없었다. App Store Connect에서 표 입력 후 **Product Page Preview**를 대조하고 **Publish**로 라벨을 저장한다. [Apple App Privacy 관리](https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy/)
