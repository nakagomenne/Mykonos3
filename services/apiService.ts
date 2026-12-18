// services/apiService.ts
// ============================================================
// Mykonos3β バックエンドAPIサービス層
// Supabase を使ったすべての CRUD 操作をここで管理します
// ============================================================

import { supabase } from '../lib/supabaseClient';
import { CallRequest, User, AvailabilityStatus, EditHistory, CommentReply, CommentReaction, FeedbackType, FeedbackReport } from '../types';

// ────────────────────────────────────────────────────────────
// 型変換ヘルパー
//   Supabase の snake_case カラム名 ↔ フロントエンドの camelCase
// ────────────────────────────────────────────────────────────

// DB行 → CallRequest
function rowToCallRequest(row: any): CallRequest {
  return {
    id:           row.id,
    customerId:   row.customer_id,
    requester:    row.requester,
    assignee:     row.assignee,
    listType:     row.list_type,
    rank:         row.rank,
    dateTime:     row.date_time,
    notes:        row.notes,
    status:       row.status,
    absenceCount:   row.absence_count ?? 0,
    prechecker:     row.prechecker ?? null,
    imported:       row.imported ?? false,
    isStrict:       row.is_strict ?? false,
    isDetailedTime: row.is_detailed_time ?? false,
    history:        row.history ?? [],
    completedAt:      row.completed_at ?? undefined,
    applicationNumber: row.application_number ?? '',
    emoji:             row.emoji ?? '',
    createdAt:         row.created_at,
  };
}

// CallRequest → DB行 (INSERT/UPDATE 用)
function callRequestToRow(data: Partial<CallRequest>): Record<string, any> {
  const row: Record<string, any> = {};
  if (data.customerId   !== undefined) row.customer_id   = data.customerId;
  if (data.requester    !== undefined) row.requester     = data.requester;
  if (data.assignee     !== undefined) row.assignee      = data.assignee;
  if (data.listType     !== undefined) row.list_type     = data.listType;
  if (data.rank         !== undefined) row.rank          = data.rank;
  if (data.dateTime     !== undefined) row.date_time     = data.dateTime;
  if (data.notes        !== undefined) row.notes         = data.notes;
  if (data.status       !== undefined) row.status        = data.status;
  if (data.absenceCount !== undefined) row.absence_count = data.absenceCount;
  if (data.prechecker   !== undefined) row.prechecker    = data.prechecker;
  if (data.imported       !== undefined) row.imported         = data.imported;
  if (data.isStrict       !== undefined) row.is_strict        = data.isStrict;
  if (data.isDetailedTime !== undefined) row.is_detailed_time = data.isDetailedTime;
  if (data.history        !== undefined) row.history          = data.history;
  if (data.completedAt        !== undefined) row.completed_at       = data.completedAt;
  if (data.applicationNumber  !== undefined) row.application_number = data.applicationNumber;
  if (data.emoji              !== undefined) row.emoji               = data.emoji;
  if (data.createdAt          !== undefined) row.created_at          = data.createdAt;
  return row;
}

// users.is_bot カラム(ボットの印)があるか。無い(SQL 未実行)と分かったら false にして、以後は使わない。
// (is_bot が無いだけで、ほかの項目の保存・取得まで失敗しないようにするため)
let botColumnAvailable = true;
const isMissingBotColumn = (error: any): boolean => String(error?.message ?? '').includes('is_bot');
const USER_BOT_SQL_HINT = 'データベースの更新が必要です(supabase/migrations/20261130_add_user_is_bot.sql を実行してください)';
/** ボットの印を保存できるか(SQL 未実行なら false) */
export const isBotColumnAvailable = (): boolean => botColumnAvailable;

// users.takes_commit カラム(コミットを取るメンバーの印)があるか。is_bot と同じく、無い(SQL 未実行)と分かったら以後は使わない。
let commitColumnAvailable = true;
const isMissingCommitColumn = (error: any): boolean => String(error?.message ?? '').includes('takes_commit');
/** コミット取得の印を保存できるか(SQL 未実行なら false) */
export const isCommitColumnAvailable = (): boolean => commitColumnAvailable;

// DB行 → User
function rowToUser(row: any): User {
  return {
    name:                  row.name,
    furigana:              row.furigana ?? undefined,
    isAdmin:               row.is_admin,
    isLinePrechecker:      row.is_line_prechecker,
    isElecChecker:         row.is_elec_checker ?? false,
    isBot:                 row.is_bot ?? false,
    takesCommit:           row.takes_commit ?? false,
    isSuperAdmin:          row.is_super_admin,
    password:              row.password,
    profilePicture:        row.profile_picture ?? null,
    availabilityStatus:    row.availability_status as AvailabilityStatus,
    nonWorkingDays:        row.non_working_days ?? [],
    availableProducts:     row.available_products ?? [],
    comment:               row.comment ?? '',
    commentUpdatedAt:      row.comment_updated_at ?? undefined,
    statusRevertAt:        row.status_revert_at ?? null,
    workStart:             row.work_start ?? '11:00',
    workEnd:               row.work_end ?? '20:00',
    autoUnavailableOffset: row.auto_unavailable_offset ?? null,
    createdAt:             row.created_at,
  };
}

// User → DB行 (INSERT/UPDATE 用)
function userToRow(data: Partial<User>): Record<string, any> {
  const row: Record<string, any> = {};
  if (data.name               !== undefined) row.name                = data.name;
  if (data.furigana           !== undefined) row.furigana            = data.furigana || null;
  if (data.isAdmin            !== undefined) row.is_admin            = data.isAdmin;
  if (data.isLinePrechecker   !== undefined) row.is_line_prechecker  = data.isLinePrechecker;
  if (data.isElecChecker      !== undefined) row.is_elec_checker     = data.isElecChecker;
  // is_bot カラムが無い(SQL 未実行)と分かっているあいだは送らない
  if (data.isBot              !== undefined && botColumnAvailable) row.is_bot = data.isBot;
  // takes_commit カラムが無い(SQL 未実行)と分かっているあいだは送らない
  if (data.takesCommit        !== undefined && commitColumnAvailable) row.takes_commit = data.takesCommit;
  if (data.isSuperAdmin       !== undefined) row.is_super_admin      = data.isSuperAdmin;
  if (data.password           !== undefined) row.password            = data.password;
  if (data.profilePicture     !== undefined) row.profile_picture     = data.profilePicture;
  if (data.availabilityStatus !== undefined) row.availability_status = data.availabilityStatus;
  if (data.nonWorkingDays     !== undefined) row.non_working_days    = data.nonWorkingDays;
  if (data.availableProducts  !== undefined) row.available_products  = data.availableProducts;
  if (data.comment                !== undefined) row.comment                  = data.comment;
  if (data.commentUpdatedAt       !== undefined) row.comment_updated_at       = data.commentUpdatedAt;
  if (data.statusRevertAt         !== undefined) row.status_revert_at         = data.statusRevertAt;
  if (data.workStart              !== undefined) row.work_start               = data.workStart;
  if (data.workEnd                !== undefined) row.work_end                 = data.workEnd;
  if (data.autoUnavailableOffset  !== undefined) row.auto_unavailable_offset  = data.autoUnavailableOffset;
  return row;
}

// ────────────────────────────────────────────────────────────
// CallRequest CRUD
// ────────────────────────────────────────────────────────────

// history を除いたカラム一覧（初期ロード高速化・INSERT/UPDATE レスポンス用）
const CALL_REQUEST_COLUMNS_WITHOUT_HISTORY =
  'id,customer_id,requester,assignee,list_type,rank,date_time,notes,status,absence_count,prechecker,imported,is_strict,is_detailed_time,completed_at,application_number,emoji,created_at';

/** 全案件を取得する（history 除外で高速化・論理削除済みを除外） */
export async function fetchCallRequests(): Promise<CallRequest[]> {
  const { data, error } = await supabase
    .from('call_requests')
    .select(CALL_REQUEST_COLUMNS_WITHOUT_HISTORY)
    .is('deleted_at', null)
    .order('created_at', { ascending: true });

  if (error) throw new Error(`案件の取得に失敗しました: ${error.message}`);
  return (data ?? []).map(rowToCallRequest);
}

/** 特定案件の history のみを取得する（詳細モーダル用） */
export async function fetchCallHistory(id: string): Promise<CallRequest['history']> {
  const { data, error } = await supabase
    .from('call_requests')
    .select('history')
    .eq('id', id)
    .single();
  if (error) throw new Error(`履歴の取得に失敗しました: ${error.message}`);
  return data?.history ?? [];
}

/** 案件を新規作成する */
export async function createCallRequest(
  callData: Omit<CallRequest, 'id' | 'status' | 'createdAt'>
): Promise<CallRequest> {
  const row = callRequestToRow({
    ...callData,
    status: '追客中',
    prechecker: null,
    imported: false,
    history: [],
  });

  const { data, error } = await supabase
    .from('call_requests')
    .insert([row])
    .select(CALL_REQUEST_COLUMNS_WITHOUT_HISTORY)
    .single();

  if (error) throw new Error(`案件の作成に失敗しました: ${error.message}`);
  return rowToCallRequest(data);
}

/** 案件を更新する（currentCall をフロントから受け取り事前SELECTを廃止） */
export async function updateCallRequest(
  id: string,
  updatedData: Partial<Omit<CallRequest, 'id'>>,
  editorName: string,
  currentCall: CallRequest
): Promise<CallRequest> {

  // 変更差分を計算
  const changes: EditHistory['changes'] = [];
  (Object.keys(updatedData) as Array<keyof typeof updatedData>).forEach(key => {
    const oldVal = (currentCall as any)[key];
    const newVal = (updatedData as any)[key];
    if (oldVal !== newVal) {
      changes.push({ field: key as any, oldValue: oldVal, newValue: newVal });
    }
  });

  // 編集履歴は、データベースに残っているものを読み直して、その先頭に今回の変更を足す。
  // (一覧を読み込むときは、速くするために履歴を取ってきていない。
  //  画面が持っている履歴(空、または一部)に足して保存すると、それまでの履歴が消えてしまう)
  let newHistory = currentCall.history ?? [];
  /** 履歴を書き込むか。変更が無いとき・今の履歴を読めなかったときは、履歴には触らない(消さないことを優先) */
  let writeHistory = false;
  if (changes.length > 0) {
    const entry: EditHistory = {
      editor: editorName,
      timestamp: new Date().toISOString(),
      changes,
    };
    try {
      const { data: current, error: historyError } = await supabase
        .from('call_requests')
        .select('history')
        .eq('id', id)
        .single();
      if (!historyError && current) {
        newHistory = [entry, ...(Array.isArray(current.history) ? current.history : [])];
        writeHistory = true;
      }
    } catch {
      // 読めなかったときは、履歴を書き換えない
    }
  }

  // completedAt の自動セット/クリア
  const patch: Partial<CallRequest> = { ...updatedData };
  delete (patch as any).history;
  if (writeHistory) patch.history = newHistory;
  if (updatedData.status === '完了' && !currentCall.completedAt) {
    patch.completedAt = new Date().toISOString();
  } else if (updatedData.status === '追客中' && currentCall.completedAt) {
    patch.completedAt = undefined;
  }

  const row = callRequestToRow(patch);
  // completedAt を null にしたい場合の対応
  if (updatedData.status === '追客中' && currentCall.completedAt) {
    row.completed_at = null;
  }

  const { data, error } = await supabase
    .from('call_requests')
    .update(row)
    .eq('id', id)
    .select(CALL_REQUEST_COLUMNS_WITHOUT_HISTORY)
    .single();

  if (error) throw new Error(`案件の更新に失敗しました: ${error.message}`);
  // history は currentCall の newHistory を使って手動でマージ（SELECT * 廃止によるデータ節約）
  return { ...rowToCallRequest(data), history: newHistory };
}

/**
 * 「昨日以前+待機中」の案件を、当日の待機中へ進める(毎朝の自動更新用)。
 * データベース上の日時が、いまも expectedDateTime のままのときだけ書き換える。
 * (開きっぱなしの画面が持っている古い情報で、あとから設定された日時を上書きしないため)
 * 書き換えたら true、だれかがすでに日時を変えていて何もしなかったら false
 */
export async function rolloverWaitingCall(id: string, expectedDateTime: string, newDateTime: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('call_requests')
    .update({ date_time: newDateTime })
    .eq('id', id)
    .eq('date_time', expectedDateTime)
    .eq('status', '追客中')
    .select('id');

  if (error) throw new Error(`待機中案件の日付更新に失敗しました: ${error.message}`);
  return (data ?? []).length > 0;
}

/** 案件を論理削除する（deleted_at を現在時刻にセット） */
export async function deleteCallRequest(id: string): Promise<void> {
  const { error } = await supabase
    .from('call_requests')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id);

  if (error) throw new Error(`案件の削除に失敗しました: ${error.message}`);
}

/** 期限切れの完了済み案件を論理削除する（昨日以前に完了したもの） */
export async function deleteExpiredCompletedCalls(): Promise<void> {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const { error } = await supabase
    .from('call_requests')
    .update({ deleted_at: new Date().toISOString() })
    .eq('status', '完了')
    .lt('completed_at', today.toISOString())
    .is('deleted_at', null);

  if (error) throw new Error(`期限切れ案件の削除に失敗しました: ${error.message}`);
}

/**
 * 古い論理削除済みレコードを物理削除してDBサイズを削減する。
 * - deleted_at が 90日以上前のレコードを対象とする（検索履歴として90日は十分）
 * - 起動時にバックグラウンドで実行（ローディングをブロックしない）
 */
export async function purgeOldDeletedRecords(): Promise<void> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 90);

  const { error } = await supabase
    .from('call_requests')
    .delete()
    .not('deleted_at', 'is', null)
    .lt('deleted_at', cutoff.toISOString());

  if (error) throw new Error(`古いレコードの物理削除に失敗しました: ${error.message}`);
}

/**
 * 古い feedback_reports を物理削除してDBサイズを削減する。
 * - 既読（is_read=true）かつ 90日以上前のものを対象とする
 */
export async function purgeOldFeedbackReports(): Promise<void> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 90);

  const { error } = await supabase
    .from('feedback_reports')
    .delete()
    .eq('is_read', true)
    .lt('created_at', cutoff.toISOString());

  if (error) throw new Error(`古いフィードバックの削除に失敗しました: ${error.message}`);
}

/**
 * 古い comment_replies を物理削除してDBサイズを削減する。
 * - 30日以上前のリプライを対象とする
 * - 1日1回だけ実行（localStorage で管理）
 */
const REPLIES_PURGE_KEY = 'mykonosPurgeRepliesLastRun';
function shouldRunRepliesToday(): boolean {
  const last = localStorage.getItem(REPLIES_PURGE_KEY);
  if (!last) return true;
  const lastDate = new Date(last).toLocaleDateString('ja-JP');
  const today = new Date().toLocaleDateString('ja-JP');
  return lastDate !== today;
}

export async function purgeOldCommentReplies(): Promise<void> {
  if (!shouldRunRepliesToday()) return;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);
  const { error } = await supabase
    .from('comment_replies')
    .delete()
    .lt('created_at', cutoff.toISOString());
  if (error) throw new Error(`古いリプライの削除に失敗しました: ${error.message}`);
  localStorage.setItem(REPLIES_PURGE_KEY, new Date().toISOString());
}

/** 削除済み案件を顧客IDで検索する（論理削除レコードのみ） */
export async function searchDeletedCallRequests(customerId: string): Promise<CallRequest[]> {
  // 顧客ID か 申込番号 のどちらかに含まれていればヒット。値は "..." で囲み、中の " と \ はエスケープする
  const quoted = `"%${customerId.replace(/[\\"]/g, ch => '\\' + ch)}%"`;
  const { data, error } = await supabase
    .from('call_requests')
    .select(CALL_REQUEST_COLUMNS_WITHOUT_HISTORY)
    .not('deleted_at', 'is', null)
    .or(`customer_id.ilike.${quoted},application_number.ilike.${quoted}`)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) throw new Error(`削除済み案件の検索に失敗しました: ${error.message}`);
  return (data ?? []).map(rowToCallRequest);
}

/** 複数の案件を一括作成する（全体タスク用） */
export async function createBulkCallRequests(
  calls: Omit<CallRequest, 'id' | 'status' | 'createdAt'>[]
): Promise<CallRequest[]> {
  const rows = calls.map(c =>
    callRequestToRow({
      ...c,
      status: '追客中',
      prechecker: null,
      imported: false,
      history: [],
    })
  );

  const { data, error } = await supabase
    .from('call_requests')
    .insert(rows)
    .select(CALL_REQUEST_COLUMNS_WITHOUT_HISTORY);

  if (error) throw new Error(`一括案件の作成に失敗しました: ${error.message}`);
  return (data ?? []).map(rowToCallRequest);
}

// ────────────────────────────────────────────────────────────
// User CRUD
// ────────────────────────────────────────────────────────────

/** 全ユーザーを取得する */
// profile_picture を除いたカラム一覧（初期ロード高速化）
// is_elec_checker: DDL実行済み環境ではカラムが存在するためSELECTに含める。
// DDL未実行の場合は fetchUsers 内でフォールバックして除外カラムで再取得する。
const USER_COLUMNS_WITHOUT_PICTURE_BASE =
  'name,furigana,is_admin,is_line_prechecker,is_elec_checker,is_super_admin,password,availability_status,non_working_days,available_products,comment,comment_updated_at,status_revert_at,work_start,work_end,auto_unavailable_offset,created_at';

/** 取得するカラム(is_bot は、あるときだけ含める) */
const userColumns = (): string =>
  USER_COLUMNS_WITHOUT_PICTURE_BASE + (botColumnAvailable ? ',is_bot' : '') + (commitColumnAvailable ? ',takes_commit' : '');

const USER_COLUMNS_WITHOUT_PICTURE_FALLBACK =
  'name,furigana,is_admin,is_line_prechecker,is_super_admin,password,availability_status,non_working_days,available_products,comment,comment_updated_at,status_revert_at,work_start,work_end,auto_unavailable_offset,created_at';

/** ユーザー一覧を取得する（profile_picture 除外で高速化） */
export async function fetchUsers(): Promise<User[]> {
  const { data, error } = await supabase
    .from('users')
    .select(userColumns())
    .order('created_at', { ascending: true });

  if (error) {
    // is_bot カラムが無い(SQL 未実行)ときは、それを除いて取り直す
    if (botColumnAvailable && isMissingBotColumn(error)) { botColumnAvailable = false; return fetchUsers(); }
    // takes_commit カラムが無い(SQL 未実行)ときも、それを除いて取り直す
    if (commitColumnAvailable && isMissingCommitColumn(error)) { commitColumnAvailable = false; return fetchUsers(); }
    // is_elec_checker カラムが存在しない場合（DDL未実行）はフォールバック
    if (error.message.includes('is_elec_checker') || error.code === '42703') {
      const { data: fallbackData, error: fallbackError } = await supabase
        .from('users')
        .select(USER_COLUMNS_WITHOUT_PICTURE_FALLBACK)
        .order('created_at', { ascending: true });
      if (fallbackError) throw new Error(`ユーザーの取得に失敗しました: ${fallbackError.message}`);
      return (fallbackData ?? []).map(rowToUser);
    }
    throw new Error(`ユーザーの取得に失敗しました: ${error.message}`);
  }
  return (data ?? []).map(rowToUser);
}

/** profile_picture のみを取得して既存のユーザーリストにマージする（遅延ロード用） */
export async function fetchUserProfilePictures(): Promise<Record<string, string | null>> {
  const { data, error } = await supabase
    .from('users')
    .select('name,profile_picture');
  if (error) throw new Error(`プロフィール画像の取得に失敗しました: ${error.message}`);
  const map: Record<string, string | null> = {};
  (data ?? []).forEach((row: any) => { map[row.name] = row.profile_picture ?? null; });
  return map;
}

/** ユーザーを更新する（name をキーとして使用） */
export async function updateUser(name: string, updatedData: Partial<User>): Promise<void> {
  const row = userToRow(updatedData);

  // .select() を付けないことで profile_picture を含む大きなペイロードを
  // Realtimeに乗せず、ペイロードサイズ超過によるアイコン消失を防ぐ
  const { error } = await supabase
    .from('users')
    .update(row)
    .eq('name', name);

  if (error) {
    // is_bot カラムが無い(SQL 未実行)ときは、それを除いて保存し直す
    if (botColumnAvailable && isMissingBotColumn(error)) {
      botColumnAvailable = false;
      if (Object.keys(row).length === 1) throw new Error(USER_BOT_SQL_HINT);   // ボットの印だけを変えようとした
      return updateUser(name, updatedData);
    }
    // takes_commit カラムが無い(SQL 未実行)ときは、それを除いて保存し直す
    if (commitColumnAvailable && isMissingCommitColumn(error)) {
      commitColumnAvailable = false;
      if (Object.keys(row).length === 1) return;   // コミット取得の印だけを変えようとした(呼び出し側で知らせる)
      return updateUser(name, updatedData);
    }
    // is_elec_checker カラムが存在しない場合（DDL未実行）はそのカラムを除いて再試行
    if ((error.message.includes('is_elec_checker') || error.code === '42703') && row.is_elec_checker !== undefined) {
      const { is_elec_checker: _omit, ...rowWithout } = row;
      const { error: retryError } = await supabase
        .from('users')
        .update(rowWithout)
        .eq('name', name);
      if (retryError) throw new Error(`ユーザーの更新に失敗しました: ${retryError.message}`);
      return;
    }
    throw new Error(`ユーザーの更新に失敗しました: ${error.message}`);
  }
}

/** 複数ユーザーを一括 upsert する（AdminMenu の保存用） */
export async function upsertUsers(users: User[]): Promise<User[]> {
  const rows = users.map(u => userToRow(u));

  const { data, error } = await supabase
    .from('users')
    .upsert(rows, { onConflict: 'name' })
    .select(userColumns());

  if (error) {
    // is_bot カラムが無い(SQL 未実行)ときは、それを除いて保存し直す(ボットの印だけ保存されない)
    if (botColumnAvailable && isMissingBotColumn(error)) { botColumnAvailable = false; return upsertUsers(users); }
    if (commitColumnAvailable && isMissingCommitColumn(error)) { commitColumnAvailable = false; return upsertUsers(users); }
    // is_elec_checker カラムが存在しない場合（DDL未実行）はそのカラムを除いて再試行
    if (error.message.includes('is_elec_checker') || error.code === '42703') {
      const rowsWithout = rows.map(r => { const { is_elec_checker: _omit, ...rest } = r; return rest; });
      const { data: d2, error: e2 } = await supabase
        .from('users')
        .upsert(rowsWithout, { onConflict: 'name' })
        .select(USER_COLUMNS_WITHOUT_PICTURE_FALLBACK);
      if (e2) throw new Error(`ユーザーの一括更新に失敗しました: ${e2.message}`);
      return (d2 ?? []).map(rowToUser);
    }
    throw new Error(`ユーザーの一括更新に失敗しました: ${error.message}`);
  }
  return (data ?? []).map(rowToUser);
}

/** ユーザーを削除する */
export async function deleteUser(name: string): Promise<void> {
  const { error } = await supabase
    .from('users')
    .delete()
    .eq('name', name);

  if (error) throw new Error(`ユーザーの削除に失敗しました: ${error.message}`);
}

// ユーザー名を参照している列（users.name をキーとして各テーブルが名前で紐づいている）
const USER_NAME_COLUMNS: { table: string; column: string }[] = [
  { table: 'call_requests',     column: 'requester' },
  { table: 'call_requests',     column: 'assignee' },
  { table: 'call_requests',     column: 'prechecker' },
  { table: 'comment_replies',   column: 'user_name' },
  { table: 'comment_replies',   column: 'author' },
  { table: 'comment_reactions', column: 'user_name' },
  { table: 'comment_reactions', column: 'reactor' },
  { table: 'note_folders',      column: 'owner' },
  { table: 'notes',             column: 'owner' },
  { table: 'notes',             column: 'updated_by' },
  { table: 'note_reads',        column: 'user_name' },
  { table: 'note_templates',    column: 'owner' },
];
// ユーザー名の配列を持つ列（ノートの「特定メンバーのみ」共有先）
const USER_NAME_ARRAY_COLUMNS: { table: string; column: string }[] = [
  { table: 'note_folders', column: 'shared_with' },
  { table: 'notes',        column: 'shared_with' },
];

/**
 * ユーザー名を変更する。
 * 案件・コメント・ノートなど名前で紐づくデータを先に付け替え、最後に users の行を改名する。
 * （途中で失敗しても users は旧名のまま残るので、同じ改名をやり直せば続きから完了できる）
 * 案件の編集履歴（history）と不具合報告の報告者名は、当時の記録としてそのまま残す。
 */
export async function renameUser(oldName: string, newName: string): Promise<void> {
  if (oldName === newName) return;

  const { data: clash, error: clashError } = await supabase
    .from('users')
    .select('name')
    .eq('name', newName)
    .limit(1);
  if (clashError) throw new Error(`ユーザー名の確認に失敗しました: ${clashError.message}`);
  if (clash && clash.length > 0) throw new Error(`「${newName}」という名前のユーザーがすでに存在します。`);

  for (const { table, column } of USER_NAME_COLUMNS) {
    const { error } = await supabase
      .from(table)
      .update({ [column]: newName })
      .eq(column, oldName);
    if (error) throw new Error(`ユーザー名の変更に失敗しました（${table}.${column}）: ${error.message}`);
  }

  for (const { table, column } of USER_NAME_ARRAY_COLUMNS) {
    const { data, error } = await supabase
      .from(table)
      .select(`id,${column}`)
      .contains(column, [oldName]);
    if (error) throw new Error(`ユーザー名の変更に失敗しました（${table}.${column}）: ${error.message}`);
    for (const row of (data ?? []) as any[]) {
      const replaced = Array.from(new Set(((row[column] ?? []) as string[]).map(n => (n === oldName ? newName : n))));
      const { error: updateError } = await supabase
        .from(table)
        .update({ [column]: replaced })
        .eq('id', row.id);
      if (updateError) throw new Error(`ユーザー名の変更に失敗しました（${table}.${column}）: ${updateError.message}`);
    }
  }

  const { error: userError } = await supabase
    .from('users')
    .update({ name: newName })
    .eq('name', oldName);
  if (userError) throw new Error(`ユーザー名の変更に失敗しました: ${userError.message}`);
}

/** ユーザーを新規作成する（INSERT） */
export async function insertUser(user: User): Promise<User> {
  const row = userToRow(user);
  const { data, error } = await supabase
    .from('users')
    .insert([row])
    .select(userColumns())
    .single();
  if (error) {
    // is_bot カラムが無い(SQL 未実行)ときは、それを除いて作り直す
    if (botColumnAvailable && isMissingBotColumn(error)) { botColumnAvailable = false; return insertUser(user); }
    if (commitColumnAvailable && isMissingCommitColumn(error)) { commitColumnAvailable = false; return insertUser(user); }
    // is_elec_checker カラムが存在しない場合（DDL未実行）はそのカラムを除いて再試行
    if (error.message.includes('is_elec_checker') || error.code === '42703') {
      const { is_elec_checker: _omit, ...rowWithout } = row;
      const { data: d2, error: e2 } = await supabase
        .from('users')
        .insert([rowWithout])
        .select(USER_COLUMNS_WITHOUT_PICTURE_FALLBACK)
        .single();
      if (e2) throw new Error(`ユーザーの作成に失敗しました: ${e2.message}`);
      return rowToUser(d2);
    }
    throw new Error(`ユーザーの作成に失敗しました: ${error.message}`);
  }
  return rowToUser(data);
}

/** ユーザーの稼働ステータスを更新する */
export async function updateUserAvailabilityStatus(
  name: string,
  status: AvailabilityStatus
): Promise<void> {
  const { error } = await supabase
    .from('users')
    .update({ availability_status: status })
    .eq('name', name);

  if (error) throw new Error(`ステータスの更新に失敗しました: ${error.message}`);
}

/** 稼働ステータスを更新し、'一時受付不可'の場合は90分後・'当日受付不可'の場合は翌日JST0:00を復帰時刻として保存する */
export async function updateUserAvailabilityStatusWithRevert(
  name: string,
  status: AvailabilityStatus
): Promise<void> {
  let revertAt: string | null = null;
  if (status === '一時受付不可') {
    revertAt = new Date(Date.now() + 90 * 60 * 1000).toISOString();
  } else if (status === '当日受付不可') {
    // 翌日のJST 0:00（= UTC 15:00）を復帰時刻として設定
    const now = new Date();
    const jstNow = new Date(now.getTime() + 9 * 60 * 60 * 1000);
    const jstMidnight = new Date(
      Date.UTC(jstNow.getUTCFullYear(), jstNow.getUTCMonth(), jstNow.getUTCDate() + 1, 0, 0, 0, 0)
      - 9 * 60 * 60 * 1000
    );
    revertAt = jstMidnight.toISOString();
  }
  const { error } = await supabase
    .from('users')
    .update({ availability_status: status, status_revert_at: revertAt })
    .eq('name', name);

  if (error) throw new Error(`ステータスの更新に失敗しました: ${error.message}`);
}

/** ユーザーのパスワードを更新する */
export async function updateUserPassword(name: string, newPassword: string): Promise<void> {
  const { error } = await supabase
    .from('users')
    .update({ password: newPassword })
    .eq('name', name);

  if (error) throw new Error(`パスワードの更新に失敗しました: ${error.message}`);
}

/** ユーザーの非稼働日を更新する */
export async function updateUserNonWorkingDays(name: string, dates: string[]): Promise<void> {
  const { error } = await supabase
    .from('users')
    .update({ non_working_days: dates })
    .eq('name', name);

  if (error) throw new Error(`非稼働日の更新に失敗しました: ${error.message}`);
}

/** ユーザーのコメントを更新する */
export async function updateUserComment(name: string, comment: string): Promise<void> {
  const { error } = await supabase
    .from('users')
    .update({
      comment,
      comment_updated_at: new Date().toISOString(),
    })
    .eq('name', name);

  if (error) throw new Error(`コメントの更新に失敗しました: ${error.message}`);
}

/** プロフィール画像のみを更新する（base64を単独で送信してタイムアウトを避ける） */
export async function updateUserProfilePicture(name: string, profilePicture: string | null): Promise<void> {
  const { error } = await supabase
    .from('users')
    .update({ profile_picture: profilePicture })
    .eq('name', name);

  if (error) throw new Error(`プロフィール画像の更新に失敗しました: ${error.message}`);
}

// ────────────────────────────────────────────────────────────
// Storage: プロフィール画像アップロード（Base64 → Storage URL）
// ────────────────────────────────────────────────────────────

const STORAGE_BUCKET = 'profile-pictures';

/**
 * Base64データURLをStorageにアップロードしてpublic URLを返す。
 * GIFはアニメーションを維持するためそのまま保存する。
 */
export async function uploadProfilePictureToStorage(
  userName: string,
  base64DataUrl: string
): Promise<string> {
  // "data:image/gif;base64,XXXX" → MIMEタイプとバイナリに分解
  const match = base64DataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) throw new Error('不正な画像データです');
  const mimeType = match[1];
  const base64Data = match[2];

  // base64 → Uint8Array
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

  // 拡張子を決定
  const ext = mimeType === 'image/gif' ? 'gif'
    : mimeType === 'image/png' ? 'png'
    : mimeType === 'image/webp' ? 'webp'
    : 'jpg';

  // 保存先のファイル名には、日本語などの文字を使えない(使うと「Invalid key」で保存に失敗する)。
  // 名前を英数字だけの形(UTF-8 の16進)に直して、フォルダ名にする
  const safeName = Array.from(new TextEncoder().encode(userName)).map(b => b.toString(16).padStart(2, '0')).join('');
  const filePath = `u_${safeName}/avatar.${ext}`;

  const { error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(filePath, bytes, {
      contentType: mimeType,
      upsert: true, // 同名ファイルを上書き
    });

  if (error) throw new Error(`画像のアップロードに失敗しました: ${error.message}`);

  // public URL を取得（キャッシュバスターを付与して即時反映）
  const { data } = supabase.storage
    .from(STORAGE_BUCKET)
    .getPublicUrl(filePath);

  return `${data.publicUrl}?t=${Date.now()}`;
}

/**
 * プロフィール画像を保存する。
 * Storage が使えれば Storage → DB に URL を保存。
 * フォールバックとして Base64 直接保存も残す。
 */
export async function saveProfilePicture(
  userName: string,
  base64DataUrl: string | null
): Promise<void> {
  if (base64DataUrl === null) {
    // 削除：DBをnullに
    await updateUserProfilePicture(userName, null);
    return;
  }
  try {
    const publicUrl = await uploadProfilePictureToStorage(userName, base64DataUrl);
    // DBにはStorage URLを保存（Base64ではなくURL文字列）
    await updateUserProfilePicture(userName, publicUrl);
  } catch (storageErr) {
    console.warn('Storage アップロード失敗、Base64フォールバック:', storageErr);
    // 大きい画像(動く GIF など)は、データベースにじかに入れない(メンバーの一覧が重くなり、全員の画面が遅くなるため)
    if (base64DataUrl.length > 700 * 1024) {   // もとの画像で約0.5MBより大きいもの
      const reason = storageErr instanceof Error ? storageErr.message : String(storageErr);
      throw new Error(`画像を保存できませんでした。時間をおいてもう一度お試しください。くり返す場合は、もっと小さい画像にしてください。\n(くわしい理由: ${reason})`);
    }
    // Storage が使えない場合（バケット未作成など）はBase64で保存
    await updateUserProfilePicture(userName, base64DataUrl);
  }
}

// ────────────────────────────────────────────────────────────
// AppSettings CRUD
// ────────────────────────────────────────────────────────────

/** アプリ設定を取得する */
export async function fetchAppSettings(): Promise<Record<string, string>> {
  const { data, error } = await supabase
    .from('app_settings')
    .select('key,value');

  if (error) throw new Error(`アプリ設定の取得に失敗しました: ${error.message}`);

  const settings: Record<string, string> = {};
  (data ?? []).forEach((row: any) => {
    settings[row.key] = row.value;
  });
  return settings;
}

/** アプリ設定を更新する */
export async function updateAppSetting(key: string, value: string): Promise<void> {
  const { error } = await supabase
    .from('app_settings')
    .upsert({ key, value }, { onConflict: 'key' });

  if (error) throw new Error(`アプリ設定の更新に失敗しました: ${error.message}`);
}

// ────────────────────────────────────────────────────────────
// Realtime Subscriptions
// すべてのテーブル変更を1本のチャンネルで購読（接続数削減）
// ────────────────────────────────────────────────────────────

export interface RealtimeCallbacks {
  onCallsChange: (updater: (prev: CallRequest[]) => CallRequest[]) => void;
  onCallInsert?: (newCall: CallRequest) => void;
  /** 案件が更新されたとき(手元の一覧に反映する前に呼ばれる) */
  onCallUpdate?: (updatedCall: CallRequest) => void;
  onUsersChange: (updater: (prev: User[]) => User[]) => void;
  onSettingsChange: (settings: Record<string, string>) => void;
  onFeedbackChange: (reports: FeedbackReport[]) => void;
  onRepliesChange: (replies: CommentReply[]) => void;
  onReactionsChange?: (reactions: CommentReaction[]) => void;
}

/** 全テーブルの変更を1本のチャンネルで購読する */
export function subscribeToAll(callbacks: RealtimeCallbacks): () => void {
  // チャンネル名にタイムスタンプを付与して複数インスタンスの競合を防止
  const channelName = `mykonos_all_changes_${Date.now()}`;
  const channel = supabase
    .channel(channelName)

    // ── call_requests ──────────────────────────────────────
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'call_requests' },
      async (payload: any) => {
        const { eventType, new: newRow, old: oldRow } = payload;
        try {
          if (eventType === 'INSERT' && newRow) {
            const newCall = rowToCallRequest(newRow);
            if (callbacks.onCallInsert) callbacks.onCallInsert(newCall);
            callbacks.onCallsChange(prev =>
              prev.some(c => c.id === newCall.id) ? prev : [...prev, newCall]
            );
          } else if (eventType === 'UPDATE' && newRow) {
            const updatedCall = rowToCallRequest(newRow);
            if (callbacks.onCallUpdate) callbacks.onCallUpdate(updatedCall);
            callbacks.onCallsChange(prev =>
              prev.map(c => {
                if (c.id !== updatedCall.id) return c;
                return {
                  id:                c.id,
                  customerId:        updatedCall.customerId        || c.customerId,
                  requester:         updatedCall.requester         || c.requester,
                  assignee:          updatedCall.assignee          || c.assignee,
                  listType:          updatedCall.listType          || c.listType,
                  rank:              updatedCall.rank              || c.rank,
                  dateTime:          updatedCall.dateTime          || c.dateTime,
                  notes:             updatedCall.notes             !== undefined ? updatedCall.notes : c.notes,
                  status:            updatedCall.status            || c.status,
                  absenceCount:      updatedCall.absenceCount      ?? c.absenceCount,
                  prechecker:        updatedCall.prechecker        !== undefined ? updatedCall.prechecker : c.prechecker,
                  imported:          updatedCall.imported          ?? c.imported,
                  isStrict:          updatedCall.isStrict          ?? c.isStrict,
                  isDetailedTime:    updatedCall.isDetailedTime    ?? c.isDetailedTime,
                  completedAt:       updatedCall.completedAt       !== undefined ? updatedCall.completedAt : c.completedAt,
                  applicationNumber: updatedCall.applicationNumber !== undefined ? updatedCall.applicationNumber : c.applicationNumber,
                  emoji:             updatedCall.emoji             !== undefined ? updatedCall.emoji : c.emoji,
                  createdAt:         updatedCall.createdAt         || c.createdAt,
                  history:           updatedCall.history?.length   ? updatedCall.history : c.history,
                };
              })
            );
          } else if (eventType === 'DELETE' && oldRow?.id) {
            callbacks.onCallsChange(prev => prev.filter(c => c.id !== oldRow.id));
          }
        } catch (e) {
          console.error('[Realtime] call_requests エラー:', e);
        }
      }
    )

    // ── users ───────────────────────────────────────────────
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'users' },
      async (payload: any) => {
        const { eventType, new: newRow, old: oldRow } = payload;
        try {
          if (eventType === 'INSERT' && newRow) {
            callbacks.onUsersChange(prev => {
              // 同名ユーザーがすでに存在する場合は重複追加しない
              if (prev.some(u => u.name === newRow.name)) return prev;
              return [...prev, rowToUser(newRow)];
            });
          } else if (eventType === 'UPDATE' && newRow) {
            const name = newRow.name;
            if (!name) return;
            // 改名されたユーザーは新しい名前では見つからないので、一覧を取り直して反映する
            let refetchQueued = false;
            callbacks.onUsersChange(prev => {
              if (prev.length === 0 || prev.some(u => u.name === name) || refetchQueued) return prev;
              refetchQueued = true;
              fetchUsers()
                .then(latest => {
                  callbacks.onUsersChange(current => {
                    const picMap = new Map(current.map(u => [u.name, u.profilePicture ?? null]));
                    return latest.map(u => ({
                      ...u,
                      profilePicture: picMap.get(u.name) ?? (u.name === name ? newRow.profile_picture ?? null : null),
                    }));
                  });
                })
                .catch(e => console.error('[Realtime] users 再取得エラー:', e));
              return prev;
            });
            callbacks.onUsersChange(prev =>
              prev.map(u => {
                if (u.name !== name) return u;
                const pick = <T>(newVal: T | undefined, oldVal: T): T =>
                  newVal !== undefined ? newVal : oldVal;
                return {
                  name:                 u.name,
                  furigana:             pick(newRow.furigana,                u.furigana),
                  isAdmin:              pick(newRow.is_admin,                u.isAdmin),
                  isLinePrechecker:     pick(newRow.is_line_prechecker,      u.isLinePrechecker),
                  isElecChecker:        pick(newRow.is_elec_checker,         u.isElecChecker),
                  isSuperAdmin:         pick(newRow.is_super_admin,          u.isSuperAdmin),
                  password:             pick(newRow.password,                u.password),
                  // profile_picture はペイロードサイズ超過で欠落しやすいため既存値を優先
                  profilePicture:       newRow.profile_picture !== undefined && newRow.profile_picture !== null
                                          ? newRow.profile_picture
                                          : (newRow.profile_picture === null && u.profilePicture === null)
                                            ? null
                                            : u.profilePicture,
                  availabilityStatus:   pick(newRow.availability_status,    u.availabilityStatus) || u.availabilityStatus,
                  nonWorkingDays:       pick(newRow.non_working_days,        u.nonWorkingDays),
                  availableProducts:    pick(newRow.available_products,      u.availableProducts),
                  isBot:                pick(newRow.is_bot,                  u.isBot),
                  takesCommit:          pick(newRow.takes_commit,            u.takesCommit),
                  comment:              pick(newRow.comment,                 u.comment),
                  commentUpdatedAt:     pick(newRow.comment_updated_at,      u.commentUpdatedAt),
                  statusRevertAt:       pick(newRow.status_revert_at,        u.statusRevertAt),
                  workStart:            pick(newRow.work_start,              u.workStart),
                  workEnd:              pick(newRow.work_end,                u.workEnd),
                  autoUnavailableOffset: pick(newRow.auto_unavailable_offset, u.autoUnavailableOffset),
                  createdAt:            u.createdAt,
                };
              })
            );
          } else if (eventType === 'DELETE' && oldRow?.name) {
            callbacks.onUsersChange(prev => prev.filter(u => u.name !== oldRow.name));
          }
        } catch (e) {
          console.error('[Realtime] users エラー:', e);
        }
      }
    )

    // ── app_settings ────────────────────────────────────────
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'app_settings' },
      async () => {
        try {
          const settings = await fetchAppSettings();
          callbacks.onSettingsChange(settings);
        } catch (e) {
          console.error('[Realtime] app_settings エラー:', e);
        }
      }
    )

    // ── feedback_reports ────────────────────────────────────
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'feedback_reports' },
      async () => {
        try {
          const reports = await fetchFeedbackReports();
          callbacks.onFeedbackChange(reports);
        } catch (e) {
          console.error('[Realtime] feedback_reports エラー:', e);
        }
      }
    )

    // ── comment_replies ─────────────────────────────────────
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'comment_replies' },
      async () => {
        try {
          const replies = await fetchCommentReplies();
          callbacks.onRepliesChange(replies);
        } catch (e) {
          console.error('[Realtime] comment_replies エラー:', e);
        }
      }
    )

    .subscribe((status, err) => {
      if (status === 'SUBSCRIBED') {
        console.info('[Realtime] チャンネル接続成功 ✅');
      } else if (status === 'CHANNEL_ERROR') {
        console.error('[Realtime] チャンネルエラー ❌', err);
      } else if (status === 'TIMED_OUT') {
        console.warn('[Realtime] 接続タイムアウト ⚠️');
      } else if (status === 'CLOSED') {
        console.warn('[Realtime] チャンネルクローズ 🔒');
      }
    });

  // ── comment_reactions（メインチャンネルと分離して安全に購読）──────
  // comment_reactions は Realtime 未設定でもメインチャンネルに影響しないよう別チャンネル化
  let reactionsChannel: ReturnType<typeof supabase.channel> | null = null;
  if (callbacks.onReactionsChange) {
    const onReactionsChange = callbacks.onReactionsChange;
    reactionsChannel = supabase
      .channel(`mykonos_reactions_${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'comment_reactions' },
        async () => {
          try {
            const reactions = await fetchCommentReactions();
            onReactionsChange(reactions);
          } catch (e) {
            console.error('[Realtime] comment_reactions エラー:', e);
          }
        }
      )
      .subscribe((status, err) => {
        if (status === 'CHANNEL_ERROR') {
          console.warn('[Realtime] comment_reactions チャンネルエラー（Realtime未設定の可能性）:', err);
        }
      });
  }

  return () => {
    supabase.removeChannel(channel);
    if (reactionsChannel) supabase.removeChannel(reactionsChannel);
  };
}

// 後方互換ラッパー（既存の個別購読関数を呼んでいる箇所がある場合のフォールバック）
export function subscribeToCallRequests(
  callback: (updater: (prev: CallRequest[]) => CallRequest[]) => void,
  onInsert?: (newCall: CallRequest) => void
) {
  return subscribeToAll({
    onCallsChange:    callback,
    onCallInsert:     onInsert,
    onUsersChange:    () => {},
    onSettingsChange: () => {},
    onFeedbackChange: () => {},
    onRepliesChange:  () => {},
  });
}
export function subscribeToUsers(callback: (updater: (prev: User[]) => User[]) => void) {
  return subscribeToAll({
    onCallsChange:    () => {},
    onUsersChange:    callback,
    onSettingsChange: () => {},
    onFeedbackChange: () => {},
    onRepliesChange:  () => {},
  });
}
export function subscribeToAppSettings(callback: (settings: Record<string, string>) => void) {
  return subscribeToAll({
    onCallsChange:    () => {},
    onUsersChange:    () => {},
    onSettingsChange: callback,
    onFeedbackChange: () => {},
    onRepliesChange:  () => {},
  });
}

// ────────────────────────────────────────────────────────────
// Feedback Reports CRUD
// ────────────────────────────────────────────────────────────

function rowToFeedback(row: any): FeedbackReport {
  return {
    id:        row.id,
    type:      row.type as FeedbackType,
    title:     row.title,
    body:      row.body ?? '',
    reporter:  row.reporter,
    createdAt: row.created_at,
    isRead:    row.is_read ?? false,
  };
}

// feedback_reports の必要カラム（id,type,title,body,reporter,created_at,is_read）
const FEEDBACK_COLUMNS = 'id,type,title,body,reporter,created_at,is_read';

/** フィードバック一覧を取得（SA用・最新200件） */
export async function fetchFeedbackReports(): Promise<FeedbackReport[]> {
  const { data, error } = await supabase
    .from('feedback_reports')
    .select(FEEDBACK_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(`フィードバックの取得に失敗しました: ${error.message}`);
  return (data ?? []).map(rowToFeedback);
}

/** フィードバックを送信 */
export async function submitFeedbackReport(
  params: { type: FeedbackType; title: string; body: string; reporter: string }
): Promise<void> {
  const { type, title, body, reporter } = params;
  const { error } = await supabase
    .from('feedback_reports')
    .insert({ type, title, body, reporter });
  if (error) throw new Error(`フィードバックの送信に失敗しました: ${error.message}`);
}

/** フィードバックを既読にする */
export async function markFeedbackRead(id: string): Promise<void> {
  const { error } = await supabase
    .from('feedback_reports')
    .update({ is_read: true })
    .eq('id', id);
  if (error) throw new Error(`既読更新に失敗しました: ${error.message}`);
}

/** フィードバックを削除 */
export async function deleteFeedbackReport(id: string): Promise<void> {
  const { error } = await supabase
    .from('feedback_reports')
    .delete()
    .eq('id', id);
  if (error) throw new Error(`フィードバックの削除に失敗しました: ${error.message}`);
}

/** フィードバックのリアルタイム購読（subscribeToAll に統合済み・後方互換ラッパー） */
export function subscribeToFeedbackReports(callback: (reports: FeedbackReport[]) => void): () => void {
  return subscribeToAll({
    onCallsChange:    () => {},
    onUsersChange:    () => {},
    onSettingsChange: () => {},
    onFeedbackChange: callback,
    onRepliesChange:  () => {},
  });
}

// ============================================================
// コメントリプライ (comment_replies)
// ============================================================

function rowToReply(row: any): CommentReply {
  return {
    id:        row.id,
    userName:  row.user_name,
    author:    row.author,
    body:      row.body,
    createdAt: row.created_at,
  };
}

// comment_replies の必要カラム（id,user_name,author,body,created_at）
const REPLY_COLUMNS = 'id,user_name,author,body,created_at';

/** 全リプライを取得（最新500件・古いものは自動クリーンアップ対象） */
export async function fetchCommentReplies(): Promise<CommentReply[]> {
  const { data, error } = await supabase
    .from('comment_replies')
    .select(REPLY_COLUMNS)
    .order('created_at', { ascending: true })
    .limit(500);
  // テーブルが未作成の場合は空配列を返す（graceful fallback）
  if (error) {
    if (error.message?.includes('schema cache') || error.code === 'PGRST205') return [];
    throw new Error(`リプライの取得に失敗しました: ${error.message}`);
  }
  return (data ?? []).map(rowToReply);
}

/** リプライを投稿 */
export async function addCommentReply(
  params: { userName: string; author: string; body: string }
): Promise<CommentReply> {
  const { data, error } = await supabase
    .from('comment_replies')
    .insert({ user_name: params.userName, author: params.author, body: params.body })
    .select(REPLY_COLUMNS)
    .single();
  if (error) throw new Error(`リプライの投稿に失敗しました: ${error.message}`);
  return rowToReply(data);
}

/** 特定ユーザーへのリプライをすべて削除（コメント削除時に呼ぶ） */
export async function deleteRepliesByUserName(userName: string): Promise<void> {
  const { error } = await supabase
    .from('comment_replies')
    .delete()
    .eq('user_name', userName);
  if (error) throw new Error(`リプライの削除に失敗しました: ${error.message}`);
}

/** リプライのリアルタイム購読（subscribeToAll に統合済み・後方互換ラッパー） */
export function subscribeToCommentReplies(callback: (replies: CommentReply[]) => void): () => void {
  return subscribeToAll({
    onCallsChange:    () => {},
    onUsersChange:    () => {},
    onSettingsChange: () => {},
    onFeedbackChange: () => {},
    onRepliesChange:  callback,
  });
}

// ============================================================
// コメントリアクション (comment_reactions)
// ============================================================

function rowToReaction(row: any): CommentReaction {
  return {
    id:        row.id,
    userName:  row.user_name,
    reactor:   row.reactor,
    emoji:     row.emoji,
    createdAt: row.created_at,
  };
}

const REACTION_COLUMNS = 'id,user_name,reactor,emoji,created_at';

/** 全リアクションを取得 */
export async function fetchCommentReactions(): Promise<CommentReaction[]> {
  const { data, error } = await supabase
    .from('comment_reactions')
    .select(REACTION_COLUMNS)
    .order('created_at', { ascending: true });
  // テーブルが未作成の場合は空配列を返す（graceful fallback）
  if (error) {
    if (error.message?.includes('schema cache') || error.code === 'PGRST205' || error.message?.includes('does not exist')) return [];
    throw new Error(`リアクションの取得に失敗しました: ${error.message}`);
  }
  return (data ?? []).map(rowToReaction);
}

/** リアクションをトグル（同じ絵文字が既存なら削除、なければ追加） */
export async function toggleCommentReaction(
  params: { userName: string; reactor: string; emoji: string }
): Promise<{ action: 'added' | 'removed'; reaction?: CommentReaction }> {
  // 既存を検索
  const { data: existing, error: fetchErr } = await supabase
    .from('comment_reactions')
    .select(REACTION_COLUMNS)
    .eq('user_name', params.userName)
    .eq('reactor', params.reactor)
    .eq('emoji', params.emoji)
    .maybeSingle();

  if (fetchErr && !fetchErr.message?.includes('does not exist')) {
    throw new Error(`リアクション確認に失敗しました: ${fetchErr.message}`);
  }

  if (existing) {
    // 既存 → 削除
    const { error: delErr } = await supabase
      .from('comment_reactions')
      .delete()
      .eq('id', existing.id);
    if (delErr) throw new Error(`リアクションの削除に失敗しました: ${delErr.message}`);
    return { action: 'removed' };
  } else {
    // 未存在 → 追加
    const { data, error: insErr } = await supabase
      .from('comment_reactions')
      .insert({ user_name: params.userName, reactor: params.reactor, emoji: params.emoji })
      .select(REACTION_COLUMNS)
      .single();
    if (insErr) throw new Error(`リアクションの追加に失敗しました: ${insErr.message}`);
    return { action: 'added', reaction: rowToReaction(data) };
  }
}

/** シンプルな「いいね」をトグル（絵文字の種類は問わず、reactor×userNameの既存行を全て対象にする） */
export async function toggleCommentLike(
  params: { userName: string; reactor: string }
): Promise<{ action: 'added' | 'removed'; reaction?: CommentReaction }> {
  const { data: existingRows, error: fetchErr } = await supabase
    .from('comment_reactions')
    .select(REACTION_COLUMNS)
    .eq('user_name', params.userName)
    .eq('reactor', params.reactor);

  if (fetchErr && !fetchErr.message?.includes('does not exist')) {
    throw new Error(`いいねの確認に失敗しました: ${fetchErr.message}`);
  }

  if (existingRows && existingRows.length > 0) {
    // 既存（旧スタンプ機能の絵文字含む）→ すべて削除していいね解除
    const { error: delErr } = await supabase
      .from('comment_reactions')
      .delete()
      .eq('user_name', params.userName)
      .eq('reactor', params.reactor);
    if (delErr) throw new Error(`いいねの解除に失敗しました: ${delErr.message}`);
    return { action: 'removed' };
  } else {
    const { data, error: insErr } = await supabase
      .from('comment_reactions')
      .insert({ user_name: params.userName, reactor: params.reactor, emoji: '👍' })
      .select(REACTION_COLUMNS)
      .single();
    if (insErr) throw new Error(`いいねの追加に失敗しました: ${insErr.message}`);
    return { action: 'added', reaction: rowToReaction(data) };
  }
}

/** 特定ユーザーへのリアクションをすべて削除（コメント削除時に呼ぶ） */
export async function deleteReactionsByUserName(userName: string): Promise<void> {
  const { error } = await supabase
    .from('comment_reactions')
    .delete()
    .eq('user_name', userName);
  if (error && !error.message?.includes('does not exist')) {
    throw new Error(`リアクションの削除に失敗しました: ${error.message}`);
  }
}
