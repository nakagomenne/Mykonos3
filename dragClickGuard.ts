/**
 * 文字をドラッグで選んでいる途中に、マウスが入力画面の外へ出てから指を離すと、
 * ブラウザは「外側(暗い背景)を押した」とみなして click を出す。そのせいで、入力画面が閉じてしまっていた。
 *
 * ここでは、「押し始めた場所」と「click が届いた場所」が違い、マウスが動いていた(=ドラッグだった)ときに、
 * その click を無かったことにする。ボタンやリンクの上で終わったドラッグは、今までどおり押したことにする。
 */
const DRAG_PX = 6;
const INTERACTIVE = 'button, a, label, input, select, textarea, summary, [role="button"], [role="menuitem"], [role="option"], [role="tab"]';

let downTarget: EventTarget | null = null;
let downX = 0;
let downY = 0;

const onDown = (e: MouseEvent) => {
  if (e.button !== 0) { downTarget = null; return; }
  downTarget = e.target;
  downX = e.clientX;
  downY = e.clientY;
};

const onClick = (e: MouseEvent) => {
  const from = downTarget;
  downTarget = null;
  // キーボードでの操作(Enter など)や、押し始めと同じ場所で終わったクリックは、そのまま通す
  if (!from || e.detail === 0 || from === e.target) return;
  if (!(from instanceof Node) || !(e.target instanceof Element)) return;
  if (Math.hypot(e.clientX - downX, e.clientY - downY) < DRAG_PX) return;
  // 押し始めた場所を中に含む、外側の要素に click が届いた = ドラッグが外で終わった
  if (!e.target.contains(from)) return;
  if (e.target.closest(INTERACTIVE)) return;
  e.stopPropagation();
  e.preventDefault();
};

if (typeof document !== 'undefined') {
  document.addEventListener('mousedown', onDown, true);
  document.addEventListener('click', onClick, true);
}

export {};
