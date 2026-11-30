# 예화재단 FORUM

GitHub Pages + Firebase 기반의 모바일 우선 실시간 커뮤니티 채팅 프로젝트입니다. PC에서도 모바일 폭(최대 506px)으로 표시됩니다.

## 구현 기능
- 이메일/비밀번호 회원가입 및 로그인
- 개인 프로필 / 공개 닉네임 디렉터리
- 친구 목록에서 개인 채팅 시작
- 예화재단 채팅 / 개인 채팅 / 사용자간 단체채팅 분류
- 공개·초대 전용 채팅방
- 채팅방 내부 하위 공간(서브룸) 생성
- 역할별 열람(read), 메시지 작성(chat), 권한 관리(manage) 권한
- 방장·구성원 기본 역할 및 사용자별 역할 배정
- 방 공지사항
- 관리자 계정 별도 UID 허용 목록
- Firestore 보안 규칙으로 서버 측 권한 검사

## Firebase 준비
1. Firebase Console에서 프로젝트와 Web App을 생성합니다.
2. Authentication > Sign-in method에서 Email/Password를 켭니다.
3. Firestore Database를 생성합니다.
4. `src/firebase-config.js`의 값을 실제 웹 앱 설정으로 교체합니다.
5. Firebase Authentication > Settings > Authorized domains에 `계정명.github.io`를 등록합니다.
6. Firestore Rules에 `firestore.rules` 전체를 게시합니다.
7. `firestore.rules` 안의 `REPLACE_WITH_OWNER_FIREBASE_UID`를 플랫폼 관리자 UID로 교체합니다.
8. `src/admin-config.js`의 `ADMIN_UIDS`에도 동일한 UID를 넣습니다.

## 관리자 계정 분리
관리자 여부는 Firebase Authentication UID를 기준으로 구분합니다. `admin-config.js`는 관리자 화면을 표시하기 위한 프런트엔드 설정이고, 실제 데이터 접근은 Firestore Rules의 `platformAdmin()`이 판정합니다. 따라서 **반드시 두 파일에 동일한 실제 UID를 넣어야 합니다.** 관리자 UID를 모르는 상태에서는 임의의 계정을 관리자라고 지정하지 마세요. GitHub 저장소 쓰기 권한도 신뢰할 수 있는 관리자에게만 부여하세요.

## GitHub Pages 배포
1. 저장소 최상위에 `index.html`, `src/`, `firestore.rules`, `README.md`를 올립니다.
2. GitHub 저장소 Settings > Pages에서 Deploy from a branch를 선택합니다.
3. `main` 브랜치와 `/ (root)`를 선택해 저장합니다.
4. 배포 URL을 열어 Firebase 로그인과 실시간 동작을 확인합니다.

## Firestore 데이터 구조
- `users/{uid}`: 비공개 개인 프로필
- `userDirectory/{uid}`: 닉네임 검색용 공개 프로필
- `rooms/{roomId}`: 방 정보 및 분류
- `rooms/{roomId}/members/{uid}`: 방 참여자와 역할 ID
- `rooms/{roomId}/roles/{roleId}`: 역할별 권한(read/chat/manage)
- `rooms/{roomId}/subrooms/{subId}`: 방 내부 공간
- `rooms/{roomId}/subrooms/{subId}/messages/{messageId}`: 공간별 메시지
- `dmThreads/{uid1_uid2}`: 1:1 대화
- `dmThreads/{threadId}/messages/{messageId}`: 개인 메시지

## 권한 설계
- `read`: 방과 하위 공간, 메시지 열람
- `chat`: 메시지 작성
- `manage`: 역할·참여자·하위 공간·공지 관리
- 플랫폼 관리자: Firestore Rules의 UID allowlist에 등록된 계정

## 현재 범위와 다음 단계
- 공개 닉네임 검색을 사용합니다. 동일 닉네임 사용자는 구분되지 않으므로 고유 닉네임을 권장합니다.
- 개인 채팅은 1:1 메시지, 단체 채팅은 역할/하위 공간이 있는 채팅방으로 분리했습니다.
- 파일·사진 첨부, 푸시 알림, 온라인 상태, 메시지 수정/삭제, 신고·차단, 관리자 사용자 제재, 초대 링크, 세부 알림 설정은 후속 구현이 필요합니다.
- 관리자 센터의 전체 사용자/방 관리 메뉴는 현재 기본 화면만 제공하며, 실제 제재·감사 로그 기능은 아직 연결되지 않았습니다.
- Firebase Storage를 연결하지 않았으므로 첨부 기능은 비활성 안내만 표시합니다.
- 서비스 운영 전에는 테스트 계정으로 권한별 읽기/쓰기/관리 차단을 반드시 확인하세요.
