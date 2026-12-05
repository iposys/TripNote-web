/* 여정노트 웹앱 설정 — 구글 드라이브 맞추기의 클라이언트 ID는 여기 한 곳에만 넣는다.
   비어 있으면 첫 화면에 "드라이브 맞추기 설정 전" 안내만 보이고 나머지 기능은 그대로(인터넷 없이) 동작한다.
   값: 구글 클라우드 콘솔 → Google 인증 플랫폼 → 클라이언트 → "웹 애플리케이션" 클라이언트 ID (…apps.googleusercontent.com).
   웹앱에는 클라이언트 보안 비밀(secret)을 넣지 않는다(쓰지 않음). 바꾼 뒤에는 sw.js의 CACHE 이름(버전)도 바꾼다.
   relayUrl (v1.3.1): 짧은 링크 중계(Cloudflare Worker, relay\worker.js) 주소. 예: 'https://tripnote-relay.<계정>.workers.dev/'
   비어 있으면 짧은 링크는 지금처럼 주소·이름으로 OpenStreetMap에서 위치를 찾는다. 넣는 방법은 relay\배포_안내.md. */
window.TN_CONFIG = {
  googleClientId: '27194804254-a9v9e1k443b70ba72eo86oa8lb2fhci5.apps.googleusercontent.com',
  driveApi: 'https://www.googleapis.com',
  relayUrl: 'https://tripnote-relay.iposys.workers.dev/'
};
