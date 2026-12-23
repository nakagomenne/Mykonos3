// ============================================================
// 当日コミット(その日に獲得する、と本人が決める件数)
//   ・本人は、その日に1回だけ入れられる(入れた後は見るだけ)
//   ・管理者は、いつでも直せる。直した数が、その日に最初に入れた数より
//     多ければ「上方修正」、少なければ「下方修正」として扱う
// テーブルがまだ無い(SQL 未実行)ときは CommitUnavailableError を投げ、
// 呼び出し側は当日コミットの機能を出さない
// ============================================================
import { supabase } from '../lib/supabaseClient';
import { isMissingTableError } from './notesService';

// 入力できる上限(主商材 15、副商材 20)。DB 側の制限(20・40)より小さいので、SQL の変更は要らない
export const COMMIT_MAIN_MAX = 15;
export const COMMIT_SUB_MAX = 20;
// DB が受け付ける上限。上限を下げる前に入った数(例: 副商材 40)が残っていても、ほかの項目を直せるようにする
const COMMIT_MAIN_DB_MAX = 20;
const COMMIT_SUB_DB_MAX = 40;
export const COMMIT_SQL_FILE = 'supabase/migrations/20261218_add_daily_commits.sql';
/** 副商材を空のまま保存できるようにする SQL */
export const COMMIT_SUB_OPTIONAL_SQL_FILE = 'supabase/migrations/20261219_daily_commits_sub_optional.sql';

export interface DailyCommit {
  userName: string;
  /** "YYYY-MM-DD" */
  date: string;
  /** 今のコミット(主商材＝回線・水) */
  main: number;
  /** 今のコミット(副商材＝電気・ガス)。入れていなければ null(主商材が入っていれば「入力済み」) */
  sub: number | null;
  /** その日に最初に入れたコミット(副商材は、最初に入れた時の数。まだ入れていなければ null) */
  firstMain: number;
  firstSub: number | null;
  updatedBy: string | null;
  updatedAt: string;
}

/** 上方修正 'up'／下方修正 'down'／修正なし '' */
export type CommitRevision = 'up' | 'down' | '';

export class CommitUnavailableError extends Error {
  constructor() {
    super(`当日コミット用のテーブルがまだ作成されていません(${COMMIT_SQL_FILE} を実行してください)`);
  }
}

/** 今のコミットを、その日に最初に入れた数と比べる */
export const commitRevision = (first: number | null, current: number | null): CommitRevision =>
  first == null || current == null ? '' : current > first ? 'up' : current < first ? 'down' : '';

/** 今日の日付 "YYYY-MM-DD"(端末の時刻で) */
export function commitToday(now: Date = new Date()): string {
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().split('T')[0];
}

const inRange = (n: number, max: number): boolean => Number.isInteger(n) && n >= 1 && n <= max;

function assertRange(main: number, sub: number | null): void {
  if (!inRange(main, COMMIT_MAIN_DB_MAX)) throw new Error(`主商材のコミットは 1〜${COMMIT_MAIN_MAX} で選んでください。`);
  if (sub != null && !inRange(sub, COMMIT_SUB_DB_MAX)) throw new Error(`副商材のコミットは 1〜${COMMIT_SUB_MAX} で選んでください。`);
}

/** 副商材を空のまま保存しようとして、DB がまだ受け付けない(SQL 未実行)時のエラーか */
const isSubRequiredError = (error: any, sub: number | null): boolean =>
  sub == null && (error?.code === '23502' || String(error?.message ?? '').includes('null value'));
const SUB_REQUIRED_HINT = `副商材を空のまま保存するには、データベースの更新が必要です(${COMMIT_SUB_OPTIONAL_SQL_FILE} を実行してください)。それまでは副商材も選んでください。`;

export function rowToCommit(row: any): DailyCommit {
  return {
    userName:  row.user_name,
    date:      row.commit_date,
    main:      row.main_commit,
    sub:       row.sub_commit ?? null,
    firstMain: row.first_main,
    firstSub:  row.first_sub ?? null,
    updatedBy: row.updated_by ?? null,
    updatedAt: row.updated_at,
  };
}

/** その日の、全員の当日コミットを読む */
export async function fetchDailyCommits(date: string): Promise<DailyCommit[]> {
  const { data, error } = await supabase.from('daily_commits').select('*').eq('commit_date', date);
  if (error) {
    if (isMissingTableError(error)) throw new CommitUnavailableError();
    throw new Error(`当日コミットの取得に失敗しました: ${error.message}`);
  }
  return (data ?? []).map(rowToCommit);
}

/**
 * その日の最初のコミットを入れる(本人が入れる時)。
 * すでに入っている時は上書きせず、入っている方を返す(設定済みのコミットは本人には変えられない)。
 */
export async function createDailyCommit(userName: string, date: string, main: number, sub: number | null, by: string): Promise<DailyCommit> {
  assertRange(main, sub);
  const { data, error } = await supabase
    .from('daily_commits')
    .insert([{ user_name: userName, commit_date: date, main_commit: main, sub_commit: sub, first_main: main, first_sub: sub, updated_by: by }])
    .select('*')
    .single();
  if (error) {
    if (isMissingTableError(error)) throw new CommitUnavailableError();
    // 別の端末や管理者が先に入れていた時は、そちらを返す
    if (error.code === '23505') {
      const { data: existing, error: readError } = await supabase
        .from('daily_commits').select('*').eq('user_name', userName).eq('commit_date', date).single();
      if (readError) throw new Error(`当日コミットの取得に失敗しました: ${readError.message}`);
      return rowToCommit(existing);
    }
    if (isSubRequiredError(error, sub)) throw new Error(SUB_REQUIRED_HINT);
    throw new Error(`当日コミットの保存に失敗しました: ${error.message}`);
  }
  return rowToCommit(data);
}

/**
 * 管理者が当日コミットを入れる・直す。
 * まだ入っていないメンバーには、これが最初のコミットになる。
 * 入っているメンバーは今のコミットだけを変え、最初のコミットは残す(上方・下方の判定に使う)。
 * 副商材がまだ入っていなかったメンバーに副商材を入れた時は、それが副商材の最初のコミットになる。
 * asFix(「修正」ボタン)の時は、入れ間違いの訂正として扱う。最初のコミットも同じ数に置き換えるので、上方にも下方にもならない。
 */
export async function adminSetDailyCommit(userName: string, date: string, main: number, sub: number | null, by: string, asFix = false): Promise<DailyCommit> {
  assertRange(main, sub);
  const { data: current, error: readError } = await supabase
    .from('daily_commits').select('*').eq('user_name', userName).eq('commit_date', date);
  if (readError) {
    if (isMissingTableError(readError)) throw new CommitUnavailableError();
    throw new Error(`当日コミットの取得に失敗しました: ${readError.message}`);
  }
  if (!current || current.length === 0) return createDailyCommit(userName, date, main, sub, by);
  const patch: Record<string, any> = { main_commit: main, sub_commit: sub, updated_by: by, updated_at: new Date().toISOString() };
  if (asFix) { patch.first_main = main; patch.first_sub = sub; }
  else if (current[0].first_sub == null && sub != null) patch.first_sub = sub;
  const { data, error } = await supabase
    .from('daily_commits')
    .update(patch)
    .eq('user_name', userName)
    .eq('commit_date', date)
    .select('*');
  if (error) {
    if (isMissingTableError(error)) throw new CommitUnavailableError();
    if (isSubRequiredError(error, sub)) throw new Error(SUB_REQUIRED_HINT);
    throw new Error(`当日コミットの保存に失敗しました: ${error.message}`);
  }
  if (data && data.length > 0) return rowToCommit(data[0]);
  return createDailyCommit(userName, date, main, sub, by);
}

/** メンバーの改名に合わせて、当日コミットの名前も付け替える(表が無い時は何もしない) */
export async function renameCommitUser(oldName: string, newName: string): Promise<void> {
  const { error } = await supabase.from('daily_commits').update({ user_name: newName }).eq('user_name', oldName);
  if (error && !isMissingTableError(error)) throw new Error(`当日コミットの名前の付け替えに失敗しました: ${error.message}`);
}

/** 当日コミットの変更を受け取る(ほかの人が入れた・管理者が直した時) */
export function subscribeDailyCommits(onChange: () => void): () => void {
  const channel = supabase
    .channel(`mykonos_daily_commits_${Date.now()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_commits' }, () => onChange())
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}

// ============================================================
// 商材ごとの当日目標(チーム全体で、その日に獲得する件数)
//   ・管理者が、管理者メニューの「当日コミット」で、その日の分を 1〜99 から選ぶ
//   ・app_settings の daily_targets に、日付と一緒に1つの JSON で置く(日付が今日でなければ「未設定」)
//       { date, 回線: 20, …, first: { 回線: 18, … } }   first＝その日に最初に入れた目標
//   ・個人の当日コミットと同じく、最初の目標より多くすると「上方修正」、少なくすると「下方修正」。
//     「修正」で保存した時は入れ間違いの訂正として扱い、最初の目標も同じ数に置き換える
//   ・実績ボードの、商材ごとのカードの「本日 / 目標」に出る。未設定の商材は「–」
// ============================================================
export const TARGET_KEYS = ['回線', '水', '電気', 'ガス'] as const;
export type TargetKey = typeof TARGET_KEYS[number];
export type DailyTargets = Partial<Record<TargetKey, number>>;
export const DAILY_TARGETS_SETTING = 'daily_targets';
/** 選べる上限(1〜99) */
export const DAILY_TARGET_MAX = 99;

const pickTargets = (o: any): DailyTargets => {
  const out: DailyTargets = {};
  if (!o || typeof o !== 'object') return out;
  TARGET_KEYS.forEach(k => {
    const v = o[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 999) out[k] = v;
  });
  return out;
};
const readTargets = (raw: string | null | undefined, date: string): any => {
  if (!raw) return null;
  try { const o = JSON.parse(raw); return o && o.date === date ? o : null; } catch { return null; }
};

/** 設定の文字から、その日の当日目標を読む(日付が違う・読めない時は、すべて未設定) */
export function parseDailyTargets(raw: string | null | undefined, date: string): DailyTargets {
  return pickTargets(readTargets(raw, date));
}

/** その日に最初に入れた当日目標(記録が無い商材は、今の目標と同じとみなす＝修正なし) */
export function parseDailyTargetFirsts(raw: string | null | undefined, date: string): DailyTargets {
  const o = readTargets(raw, date);
  const cur = pickTargets(o), first = pickTargets(o?.first);
  const out: DailyTargets = {};
  TARGET_KEYS.forEach(k => { if (cur[k] != null) out[k] = first[k] ?? cur[k]; });
  return out;
}

/**
 * 当日目標を保存する時の「最初の目標」を決める。
 * まだ無かった商材は、今回の数が最初の目標になる。あった商材は、最初の目標を残す(上方・下方の判定に使う)。
 * asFix(「修正」ボタン)の時は、最初の目標も今回の数に置き換える(上方にも下方にもならない)。
 */
export function nextDailyTargetFirsts(prevFirsts: DailyTargets, next: DailyTargets, asFix: boolean): DailyTargets {
  const out: DailyTargets = {};
  TARGET_KEYS.forEach(k => { const v = next[k]; if (v != null) out[k] = asFix ? v : (prevFirsts[k] ?? v); });
  return out;
}

/** その日の当日目標を、設定に置く文字にする */
export function serializeDailyTargets(date: string, targets: DailyTargets, firsts: DailyTargets = targets): string {
  const o: Record<string, any> = { date };
  const first: Record<string, number> = {};
  TARGET_KEYS.forEach(k => { const v = targets[k]; if (v != null) { o[k] = v; first[k] = firsts[k] ?? v; } });
  o.first = first;
  return JSON.stringify(o);
}
