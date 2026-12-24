// ============================================================
// 営業実績ボードの数字(Apps Script の JSON)
//   ボードの画面(public/sales-board.html)が読んでいるのと同じ所から読む。
//   ここでは、メンバーの並び(ボードの列の順＝今月の主商材の件数が多い順)だけを使う
// ============================================================
const BOARD_API = 'https://script.google.com/macros/s/AKfycbzQyjXOCELXj5nhxnY9mX1Qb4Hwb-x0szNFk9E9DBU_r8klW_dakeABdAqPQhoJwhWsEQ/exec';

/** 名前を突き合わせる時の形(空白を除く。ボードの画面と同じ決め方) */
export const boardNameKey = (name: string): string => String(name ?? '').replace(/[ 　]/g, '');

/** ボードの列の順に並んだ、メンバーの名前(boardNameKey の形) */
export async function fetchBoardOrder(): Promise<string[]> {
  const res = await fetch(`${BOARD_API}?format=json`, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const d = await res.json();
  if (!d || !Array.isArray(d.members)) throw new Error('ボードの数字を読めませんでした');
  return d.members.map((m: any) => boardNameKey(m?.name)).filter(Boolean);
}
