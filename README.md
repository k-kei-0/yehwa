# 예화재단 FORUM

GitHub Pages + Firebase 기반 모바일 우선 실시간 커뮤니티 포럼입니다. PC에서도 모바일 폭(최대 506px)으로 표시됩니다.

## 구현 기능
- 이메일/비밀번호 회원가입 및 로그인
- 개인 프로필, 프로필 사진 변경, 닉네임 디렉터리
- 개인 프로필 게시물 작성 및 이미지 첨부·삭제
- 친구 목록에서 프로필 확인 및 1:1 개인 채팅 시작
- 예화재단 채팅 / 개인 채팅 / 사용자 간 단체 채팅 분류
- 공개·초대 전용 채팅방
- 채팅방별 여러 하위 채널 및 채널별 실시간 메시지
- 역할별 열람(read), 메시지 작성(chat), 권한 관리(manage) 권한
- 사용자 지정 역할 추가·수정·삭제 및 역할 순위 설정
- 상위 역할은 자신보다 낮은 순위의 역할만 관리 가능
- 관리자는 자신보다 높은 권한을 부여할 수 없고, 상위 역할의 권한을 변경할 수 없음
- 방장/플랫폼 관리자의 채팅방 삭제(하위 채널·메시지 포함)
- 방 공지사항
- Firebase Authentication UID 기반 플랫폼 관리자
- Firestore와 Storage 보안 규칙

## Firebase 준비
1. Firebase Console에서 프로젝트와 Web App을 생성합니다.
2. Authentication > Sign-in method에서 Email/Password를 켭니다.
3. **Cloud Firestore Database를 생성합니다.** 이 프로젝트는 Realtime Database가 아니라 Cloud Firestore SDK와 Firestore Rules를 사용합니다. Realtime Database만 만든 상태라면 현재 코드는 그대로 작동하지 않습니다.
4. Storage를 활성화합니다.
5. `src/firebase-config.js`의 값을 실제 웹 앱 설정으로 교체합니다. `storageBucket`도 실제 버킷 이름인지 확인합니다.
   - **기존 사이트를 업데이트할 때는 기존 `src/firebase-config.js`를 보존하세요.** 배포 ZIP 안의 해당 파일은 설정 입력용 예시이며, 실제 프로젝트 설정값을 담고 있지 않습니다. 다른 파일만 교체하거나, 기존 설정값을 새 파일에 다시 입력해야 합니다.
6. Authentication > Settings > Authorized domains에 `계정명.github.io`를 등록합니다.
7. Firestore Database > Rules에 `firestore.rules` 전체를 게시합니다.
8. Storage > Rules에 `storage.rules` 전체를 게시합니다.
9. `firestore.rules`와 `src/admin-config.js`의 관리자 UID가 플랫폼 관리자 계정의 실제 Firebase Authentication UID와 일치하는지 확인합니다.

## 관리자 계정 분리
`src/admin-config.js`는 관리자 화면 표시용이고, 실제 데이터 접근은 Firestore Rules의 `platformAdmin()`이 판정합니다. 두 위치의 UID가 다르면 화면과 실제 권한이 일치하지 않습니다. GitHub 저장소 쓰기 권한은 신뢰하는 관리자에게만 부여하세요.

## 배포
1. 저장소 최상위에 `index.html`, `src/`, `firestore.rules`, `storage.rules`, `README.md`를 올립니다.
2. GitHub 저장소 Settings > Pages에서 Deploy from a branch를 선택합니다.
3. `main` 브랜치와 `/ (root)`를 선택해 저장합니다.
4. 배포 URL에서 회원가입, 로그인, 프로필 수정, 게시물, 채팅방/역할 권한을 테스트합니다.

## Firestore 데이터 구조
- `users/{uid}`: 본인만 읽는 개인 프로필
- `users/{uid}/posts/{postId}`: 프로필 게시물
- `userDirectory/{uid}`: 로그인 사용자에게 공개되는 검색용 프로필
- `rooms/{roomId}`: 채팅방 정보 및 분류
- `rooms/{roomId}/members/{uid}`: 참여자와 역할 ID
- `rooms/{roomId}/roles/{roleId}`: 권한과 순위(rank)
- `rooms/{roomId}/subrooms/{subId}`: 채팅방 내부 하위 채널
- `rooms/{roomId}/subrooms/{subId}/messages/{messageId}`: 채널별 메시지
- `dmThreads/{uid1_uid2}`: 1:1 대화
- `dmThreads/{threadId}/messages/{messageId}`: 개인 메시지
- Storage `avatars/{uid}/...`: 프로필 사진
- Storage `posts/{uid}/...`: 게시물 이미지

## 역할 순위
- 순위 숫자가 높을수록 상위 역할입니다.
- 기본 `owner` 역할은 1000, `member` 역할은 0으로 처리됩니다. 사용자 지정 역할은 0~999 범위입니다.
- 기존 사용자 지정 역할에 `rank`가 없으면 10으로 간주해 이전 데이터도 표시할 수 있습니다.
- 일반 관리자는 자신의 순위보다 낮은 역할만 만들고, 수정하고, 삭제하거나 다른 사용자에게 부여할 수 있습니다.
- 기본 시스템 역할은 삭제할 수 없습니다. 사용자 지정 역할 삭제 시 해당 역할의 참여자를 기본 구성원 역할로 변경한 뒤 보관(archived) 처리합니다. 실제 문서는 채팅방 데이터 무결성을 위해 남겨 둡니다.
- 채팅방 삭제는 방장 또는 플랫폼 관리자만 할 수 있습니다. 삭제 기능은 하위 채널과 메시지 문서도 함께 정리합니다.

## 운영 전 확인
- 사진 업로드와 게시물 이미지에는 Firebase Storage가 필요합니다. Storage가 활성화되지 않았거나 Storage Rules가 게시되지 않으면 해당 기능이 실패합니다.
- 채팅방 삭제는 브라우저에서 하위 문서를 순차적으로 조회하고 배치 삭제합니다. 데이터가 매우 많은 방은 서버 측 Cloud Functions를 통한 삭제 작업으로 전환하는 것이 안전합니다.
- 현재 공개 닉네임 검색은 동명이인을 자동 식별하지 않습니다.
- 푸시 알림, 온라인 상태, 메시지 수정, 신고·차단, 관리자 제재/감사 로그, 초대 링크는 아직 포함되지 않았습니다.
- 운영 전 테스트 계정으로 일반 구성원/하위 관리자/방장/플랫폼 관리자 각각의 권한 제한을 확인하세요.
