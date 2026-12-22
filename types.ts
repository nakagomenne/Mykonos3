
export type ListType = '回線' | 'MF' | 'OK' | 'NG' | '保険';

export type Rank = 
  | '留守入電' 
  | 'SMS反響' 
  | '見込C' 
  | '見込B' 
  | '見込A' 
  | '見込S' 
  | 'LL見込' 
  | '見込C留守' 
  | '見込B留守' 
  | '見込A留守' 
  | '見込S留守' 
  | 'キャッチ' 
  | 'オナ確' 
  | '共有' 
  | '対応' 
  | '立ち上げ' 
  | 'トス' 
  | 'クレーム'
  | 'SB光前確'
  | 'SB光後確'
  | 'SB光本確'
  | 'AIR前確'
  | 'AIR後確'
  | 'AIR本確'
  | '賃ね前確'
  | 'IMP依頼'
  | '決済待ち'
  | 'ET待ち'
  | '電気前確'
  | '電気申込中'
  | '電気完了'
  | 'ジライフ契確'
  | 'ジラ同意追跡'
  | 'ジラ決済追跡'
  | 'ジラ両方追跡'
  | 'プラチナIMP'
  | 'プラ同意追跡'
  | 'プラ決済追跡'
  | 'プラ両方追跡'
  | '不備解消'
  | '番号重複'
  | 'CB対応'
  | 'キャンセル依頼';

export type CallStatus = '追客中' | '完了';

export type AvailabilityStatus = '受付可' | '一時受付不可' | '当日受付不可' | '非稼働';

export type CallRequestUpdatableFields = 'customerId' | 'requester' | 'assignee' | 'listType' | 'rank' | 'dateTime' | 'notes' | 'status' | 'absenceCount' | 'prechecker' | 'imported' | 'applicationNumber' | 'emoji';

export interface EditChange {
  field: CallRequestUpdatableFields;
  oldValue: any;
  newValue: any;
}

export interface EditHistory {
  editor: string;
  timestamp: string;
  changes: EditChange[];
}
export interface CallRequest {
  id: string;
  customerId: string;
  requester: string;
  assignee: string;
  listType: ListType | '';
  rank: Rank;
  dateTime: string;
  notes: string;
  status: CallStatus;
  createdAt: string;
  completedAt?: string;
  history?: EditHistory[];
  absenceCount?: number;
  prechecker?: string | null;
  imported?: boolean;
  isStrict?: boolean;
  isDetailedTime?: boolean;
  applicationNumber?: string;
  emoji?: string;
}

export interface User {
  name: string;
  furigana?: string;
  isAdmin: boolean;
  isLinePrechecker?: boolean;
  isElecChecker?: boolean;
  /**
   * ボット(だれの顧客でもない案件を預けておくだけの、人が使わないメンバー)。
   * true のメンバーは、全体タスクや、ノートの共有・アナウンスのメンバー一覧に出さない
   */
  isBot?: boolean;
  /** コミットを取るメンバー。true のメンバーは、その日に初めて開いた時に当日コミットを入れる画面が出る */
  takesCommit?: boolean;
  isSuperAdmin?: boolean;
  createdAt: string;
  isLoggedInAsAdmin?: boolean;
  profilePicture?: string | null;
  availabilityStatus: AvailabilityStatus;
  nonWorkingDays?: string[];
  availableProducts?: string[];
  comment?: string;
  password?: string;
  commentUpdatedAt?: string;
  statusRevertAt?: string | null;
  /** 出勤時刻 "HH:MM" 形式, デフォルト "11:00" */
  workStart?: string;
  /** 退勤時刻 "HH:MM" 形式, デフォルト "20:00" */
  workEnd?: string;
  /** 当日受付不可に切り替えるオフセット分（0=退勤ちょうど, 15=15分前, 30=30分前）, null=自動切替なし */
  autoUnavailableOffset?: number | null;
}

export type FeedbackType = 'bug' | 'request' | 'other';

export interface FeedbackReport {
  id: string;
  type: FeedbackType;
  title: string;
  body: string;
  reporter: string;
  createdAt: string;
  isRead: boolean;
}

export interface CommentReply {
  id: string;
  userName: string;  // リプライ先のユーザー名（コメントオーナー）
  author: string;    // リプライ投稿者名
  body: string;
  createdAt: string;
}

export interface CommentReaction {
  id: string;
  userName: string;  // リアクション先のユーザー名（コメントオーナー）
  reactor: string;   // リアクションした人の名前
  emoji: string;     // 絵文字
  createdAt: string;
}

// ============================================================
// ノート機能
// ============================================================

/** 公開範囲: 自分のみ / 全員 / 管理者のみ / 特定メンバー */
export type NoteVisibility = 'private' | 'public' | 'admin' | 'members';

export interface NoteFolder {
  id: string;
  owner: string;
  name: string;
  parentId: string | null;
  visibility: NoteVisibility;
  sharedWith: string[];
  /** 共同フォルダ: 持ち主のほかに、ノートを入れられる人(人の名前、または商材の指定) */
  contributors: string[];
  /** 共用の棚のフォルダか(全員が見られて、だれでもノートを入れられる。作る・名前を変える・削除するのは管理者) */
  isCommon?: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/** 案件備考から作成したノートに残す元案件の控え */
export interface NoteSourceSnapshot {
  /** 顧客ID(「顧客IDを伏せる」を選んだ場合は null) */
  customerId: string | null;
  rank: string;
  requester: string;
  assignee: string;
  dateTime: string;
}

export interface Note {
  id: string;
  owner: string;
  folderId: string | null;
  title: string;
  /** 本文(HTML) */
  body: string;
  visibility: NoteVisibility;
  sharedWith: string[];
  pinned: boolean;
  tags: string[];
  isAnnouncement: boolean;
  announcedAt: string | null;
  sourceCallId: string | null;
  sourceSnapshot: NoteSourceSnapshot | null;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
  /**
   * 題名か本文が最後に変わった日時と、変えた人(ピン留め・フォルダ・公開範囲などの変更では変わらない)。
   * データベースが自動で入れる。まだ一度も変わっていない・この仕組みを入れる前のときは null
   */
  contentUpdatedAt?: string | null;
  contentUpdatedBy?: string | null;
  /** 共同編集: true なら、見られる人(公開範囲に入っている人)も本文を編集できる */
  allowEdit: boolean;
  /** 人ごとの共同編集: ここに名前がある人は、共同編集がオフでも編集できる(申請を承認された人) */
  editors: string[];
  /**
   * 共有した日時(公開範囲を「自分だけ」以外にした日時)。「自分だけ」のあいだや、分からないときは null。
   * 見るだけの人には、これより前の履歴を見せない
   */
  sharedAt?: string | null;
  /** 重要なアナウンスか(未確認の人には、Mykonos を開いたときに画面中央へ表示する) */
  announceImportant: boolean;
  /** アナウンスの確認期限(YYYY-MM-DD)。なければ null */
  announceDue: string | null;
  /** 自動で削除する日(YYYY-MM-DD)。この日を過ぎると自動で削除される。決めていなければ null */
  expiresOn?: string | null;
  /**
   * 「元のノートが削除されたので、自動で残したコピー」の印。ふつうのノートは null。
   * owner = 元のノートを作った人 / deletedAt = 削除された日時 / expired = 期限切れで自動削除されたか
   */
  deletedSource?: { owner: string; deletedAt: string; expired: boolean } | null;
}

/** ノートの編集履歴(保存するたびに、保存前の内容を1件残したもの) */
export interface NoteVersion {
  id: string;
  noteId: string;
  title: string;
  body: string;
  /** この版を書いた人 */
  editedBy: string | null;
  /** この版が保存された日時 */
  editedAt: string;
}

export interface NoteRead {
  noteId: string;
  userName: string;
  readAt: string;
  /** 本人が「確認済みにして非表示」にしたアナウンスか(アナウンスの一覧から隠れる) */
  hidden: boolean;
}

export interface NoteTemplate {
  id: string;
  owner: string;
  name: string;
  body: string;
  visibility: 'private' | 'public';
  sortOrder: number;
  createdAt: string;
}
