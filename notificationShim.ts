// スマホのブラウザでも、通知まわりで落ちないようにする。
//  - iPhone の Safari / Chrome には、通知の仕組み(Notification)そのものがない
//    → 使う側で「あるかどうか」を確かめてから使う(ここでは何もしない)
//  - Android の Chrome には Notification はあるが、new Notification(...) がエラーになる
//    → エラーにせず、何もしない通知を返す(通知は出ないが、画面は落ちない)
const w = window as any;
if (typeof w.Notification !== 'undefined' && typeof Proxy !== 'undefined') {
  try {
    const Native = w.Notification;
    w.Notification = new Proxy(Native, {
      construct(target: any, args: any[]) {
        try {
          return new target(...args);
        } catch {
          return { onclick: null, close() {}, addEventListener() {}, removeEventListener() {} };
        }
      },
    });
  } catch { /* 包めなくても、今までどおり動く */ }
}
export {};
