import { ListType, Rank, CallStatus, User, AvailabilityStatus } from './types';

export const LIST_TYPE_OPTIONS: ListType[] = ['回線', 'MF', 'OK', 'NG', '保険'];
/**
 * リスト種別は、画面から無くした(入力もしない・表示もしない)。
 * ただ、データの上では「空 = 一括の全体タスク」という目印に使っているので、ふつうの案件には、この決まった値を入れておく
 * (重複チェックが、全体タスクだけを対象から外せるように)
 */
export const DEFAULT_LIST_TYPE: ListType = '回線';
/** この日より後に作った案件のリスト種別は、上の決まった値で、意味を持たない(Excel出力では空にする) */
export const LIST_TYPE_RETIRED_FROM = '2026-12-26';

// 回線前確専用ランク（通常ランクの選択肢からは除外される）
export const PRECHECK_ONLY_RANK_OPTIONS: Rank[] = ['SB光前確', 'SB光後確', 'SB光本確', 'AIR前確', 'AIR後確', 'AIR本確', '賃ね前確', 'IMP依頼', '決済待ち', 'ET待ち', 'CB対応', 'キャンセル依頼'];
// 回線前確タブの選択肢（専用ランク + 通常ランクと共通の「対応」「共有」「クレーム」）
export const PRECHECK_RANK_OPTIONS: Rank[] = [...PRECHECK_ONLY_RANK_OPTIONS, '対応', '共有', 'クレーム'];

export const RANK_OPTIONS: Rank[] = [
  '留守入電',
  'SMS反響',
  '見込C',
  '見込B',
  '見込A',
  '見込S',
  'LL見込',
  '見込C留守',
  '見込B留守',
  '見込A留守',
  '見込S留守',
  'キャッチ',
  'オナ確',
  '共有',
  'キャンセル依頼',
  '対応',
  '立ち上げ',
  'トス',
  'クレーム',
  // キャンセル依頼は上で「対応」の上に配置済みのため重複させない
  ...PRECHECK_ONLY_RANK_OPTIONS.filter(rank => rank !== 'キャンセル依頼'),
];

export const NON_PRECHECK_RANK_OPTIONS: Rank[] = RANK_OPTIONS.filter(rank => !PRECHECK_ONLY_RANK_OPTIONS.includes(rank));

export const CALL_STATUS_OPTIONS: CallStatus[] = ['追客中', '完了'];

export const EMOJI_OPTIONS: string[] = [
  '★','❤','💞','🎀','🎗','🎈','✔','🚨','🚗','🏎️','🚀','🚃','✈️','🛸',
  '🗾','🗼','🕒','☠','💩','👻','👀','💫','✨','💢','🔥','💧','⚡','❄','🍃',
  '🌞','🌙','🌈','☂️','♨️','🍙','🍘','🍱','🍔','🍝','🍶','🍷','🍺',
  '🍩','🍫','🍨','🍧','🍬','🍭','🍰','🍎','🍒','🍊','🍑','🍍','🍌',
  '🍇','🧄','🍄','🌷','🍀','🌵','⚽','⚾','⛳','💎','👑','💍','🔒',
  '🔓','🔑','⚔️','💣','🐺','😽','🐷','🐟','🐳','🦈','🐬','🦖','🐿️','🐘',
  '🦐','🦑','🐚','🦀','🐦‍🔥','🦋','🐛','🐶','🐮','🐻','🐼','🐸','🐰',
  '🐭','🤖','👽','👹','👺','🙍‍♂️','🙎','🙅‍♀️','🤷‍♂️','🙇','㊙️','❗','💯','⚠️','☣️',
];

export const AVAILABILITY_STATUS_OPTIONS: AvailabilityStatus[] = ['受付可', '一時受付不可', '当日受付不可', '非稼働'];

export const ADMIN_USER_NAME = '中込賢三';
export const PRECHECKER_ASSIGNEE_NAME = '回線前確';
/** 回線前確の「前確」ランクと、そこから進む「後確」ランク */
export const LINE_MAEKAKU_RANKS: Rank[] = ['SB光前確', 'AIR前確'];
export const LINE_KOUKAKU_RANKS: Rank[] = ['SB光後確', 'AIR後確'];
/** 回線前確の案件で、いまのランクの次に進むランク(前確 → 後確 → 本確)。本確など、次が無いランクには無い */
export const LINE_NEXT_RANK: Partial<Record<Rank, Rank>> = {
  'SB光前確': 'SB光後確',
  'SB光後確': 'SB光本確',
  'AIR前確': 'AIR後確',
  'AIR後確': 'AIR本確',
};
/**
 * SB光・AIR の 前確／後確／本確 のうち、いまのランクから選べるものだけを残す(1段ずつ進める・戻す)。
 *  - 前確 → 同じ商材の後確 と、両方の前確
 *  - 後確 → 両方の前確
 *  - 本確 → 同じ商材の後確 だけ
 *  - それ以外のランク → 両方の前確 だけ
 * 「本確」は一覧からは選べない(後確の案件に、69 から始まる申込番号を入れると自動で本確になる)。
 * ほかのランク(IMP依頼 など)と、いまのランク自身は、いつも残す
 */
const LINE_STEP_RANKS: Rank[] = ['SB光前確', 'SB光後確', 'SB光本確', 'AIR前確', 'AIR後確', 'AIR本確'];
const LINE_SELECTABLE_FROM: Partial<Record<Rank, Rank[]>> = {
  'SB光前確': ['SB光後確', 'AIR前確'],
  'SB光後確': ['SB光前確', 'AIR前確'],
  'SB光本確': ['SB光後確'],
  'AIR前確': ['AIR後確', 'SB光前確'],
  'AIR後確': ['AIR前確', 'SB光前確'],
  'AIR本確': ['AIR後確'],
};
export const filterLineRankOptions = (options: Rank[], currentRank: Rank): Rank[] => {
  const selectable = LINE_SELECTABLE_FROM[currentRank] ?? ['SB光前確', 'AIR前確'];
  return options.filter(opt => !LINE_STEP_RANKS.includes(opt) || opt === currentRank || selectable.includes(opt));
};
/** 回線前確の「本確」ランク */
export const LINE_HONKAKU_RANKS: Rank[] = ['SB光本確', 'AIR本確'];
/** 「本確」に進める申込番号か(69 から始まる番号。全角の数字で入れても同じに扱う) */
export const isHonkakuApplicationNumber = (value: string | undefined | null): boolean =>
  /^69/.test((value ?? '').trim().replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)));
/** 回線前確の案件が、ほかのランクから「本確」に変わったか */
export const isChangedToHonkaku = (assignee: string, fromRank: string | undefined, toRank: string | undefined): boolean =>
  assignee === PRECHECKER_ASSIGNEE_NAME &&
  !!toRank &&
  (LINE_HONKAKU_RANKS as string[]).includes(toRank) &&
  !(LINE_HONKAKU_RANKS as string[]).includes(fromRank ?? '');
/** 回線前確の案件が「前確」から「後確」に変わったか */
export const isMaekakuToKoukaku = (assignee: string, fromRank: string | undefined, toRank: string | undefined): boolean =>
  assignee === PRECHECKER_ASSIGNEE_NAME &&
  !!fromRank && !!toRank &&
  (LINE_MAEKAKU_RANKS as string[]).includes(fromRank) &&
  (LINE_KOUKAKU_RANKS as string[]).includes(toRank);
export const ELEC_ASSIGNEE_NAME = '電気契確';
export const ELEC_RANK_OPTIONS: Rank[] = ['ジライフ契確', 'ジラ同意追跡', 'ジラ決済追跡', 'ジラ両方追跡', 'プラチナIMP', 'プラ同意追跡', 'プラ決済追跡', 'プラ両方追跡', '不備解消', '番号重複', 'キャンセル依頼', '対応', '共有', 'クレーム'];
export const ELEC_TRACKING_RANKS: Rank[] = ['ジラ同意追跡', 'ジラ決済追跡', 'ジラ両方追跡', 'プラ同意追跡', 'プラ決済追跡', 'プラ両方追跡'];
// 電気契確タブで「ジライフ契確」から変更された際に日時自動更新・対応者リセットの対象となるランク
export const JIRA_TRACKING_TARGET_RANKS: Rank[] = ['ジラ両方追跡', 'ジラ同意追跡', 'ジラ決済追跡'];
// 電気タブでAP戻しチェック時のランク選択肢
export const ELEC_AP_RETURN_RANK_OPTIONS: Rank[] = ['立ち上げ', 'キャッチ'];


const now = new Date().toISOString();

export const DEFAULT_INITIAL_PASSWORD = 'NNE040121';
export const MASTER_PASSWORD = 'RedBullGOAT33';
export const NAKAGOMI_INITIAL_PASSWORD = 'RedBullGOAT33';

export const DEFAULT_USERS: User[] = [
  { name: '脇本隆太', isAdmin: true, isLinePrechecker: true, isSuperAdmin: true, createdAt: now, profilePicture: null, availabilityStatus: '受付可', nonWorkingDays: [], availableProducts: ['回線', '水'], comment: '', password: DEFAULT_INITIAL_PASSWORD },
  { name: ADMIN_USER_NAME, isAdmin: true, isLinePrechecker: true, isSuperAdmin: true, createdAt: now, profilePicture: null, availabilityStatus: '受付可', nonWorkingDays: [], availableProducts: ['回線', '水'], comment: '', password: NAKAGOMI_INITIAL_PASSWORD },
  { name: '島袋南海', isAdmin: true, isLinePrechecker: false, isSuperAdmin: false, createdAt: now, profilePicture: null, availabilityStatus: '受付可', nonWorkingDays: [], availableProducts: ['回線', '水'], comment: '', password: DEFAULT_INITIAL_PASSWORD },
  { name: '戸田直希', isAdmin: true, isLinePrechecker: false, isSuperAdmin: false, createdAt: now, profilePicture: null, availabilityStatus: '受付可', nonWorkingDays: [], availableProducts: ['回線', '水'], comment: '', password: DEFAULT_INITIAL_PASSWORD },
  { name: '手塚紗也花', isAdmin: false, isLinePrechecker: true, isSuperAdmin: false, createdAt: now, profilePicture: null, availabilityStatus: '受付可', nonWorkingDays: [], availableProducts: ['回線', '水'], comment: '', password: DEFAULT_INITIAL_PASSWORD },
  { name: '樋口脩祐', isAdmin: false, isLinePrechecker: false, isSuperAdmin: false, createdAt: now, profilePicture: null, availabilityStatus: '受付可', nonWorkingDays: [], availableProducts: ['回線', '水'], comment: '', password: DEFAULT_INITIAL_PASSWORD },
  { name: '中尾孝祐', isAdmin: false, isLinePrechecker: false, isSuperAdmin: false, createdAt: now, profilePicture: null, availabilityStatus: '受付可', nonWorkingDays: [], availableProducts: ['回線', '水'], comment: '', password: DEFAULT_INITIAL_PASSWORD },
  { name: '長島摩里愛', isAdmin: false, isLinePrechecker: false, isSuperAdmin: false, createdAt: now, profilePicture: null, availabilityStatus: '受付可', nonWorkingDays: [], availableProducts: ['回線', '水'], comment: '', password: DEFAULT_INITIAL_PASSWORD },
  { name: '秋吉聖良', isAdmin: false, isLinePrechecker: false, isSuperAdmin: false, createdAt: now, profilePicture: null, availabilityStatus: '受付可', nonWorkingDays: [], availableProducts: ['回線', '水'], comment: '', password: DEFAULT_INITIAL_PASSWORD },
  { name: '向原将太', isAdmin: false, isLinePrechecker: false, isSuperAdmin: false, createdAt: now, profilePicture: null, availabilityStatus: '受付可', nonWorkingDays: [], availableProducts: ['回線', '水'], comment: '', password: DEFAULT_INITIAL_PASSWORD },
  { name: '内堀智博', isAdmin: false, isLinePrechecker: false, isSuperAdmin: false, createdAt: now, profilePicture: null, availabilityStatus: '受付可', nonWorkingDays: [], availableProducts: ['回線', '水'], comment: '', password: DEFAULT_INITIAL_PASSWORD },
  { name: '中川恭紀', isAdmin: false, isLinePrechecker: false, isSuperAdmin: false, createdAt: now, profilePicture: null, availabilityStatus: '受付可', nonWorkingDays: [], availableProducts: ['回線', '水'], comment: '', password: DEFAULT_INITIAL_PASSWORD },
];

export const SUPER_ADMIN_NAMES = ['脇本隆太', '中込賢三'];


export const STATUS_STYLES: Record<CallStatus, { bg: string; text: string; ring: string }> = {
  '追客中': { bg: 'bg-yellow-100', text: 'text-yellow-800', ring: 'ring-yellow-600/20' },
  '完了': { bg: 'bg-green-100', text: 'text-green-800', ring: 'ring-green-600/20' },
};

export const RANK_STYLES: Record<Rank, { backgroundColor: string; color: string; border?: string }> = {
  // Solid bg, white text
  '留守入電': { backgroundColor: '#c200c9', color: '#ffffff' },
  'SMS反響': { backgroundColor: '#ca004c', color: '#ffffff' },
  '見込C': { backgroundColor: '#0193be', color: '#ffffff' },
  '見込B': { backgroundColor: '#30dc74', color: '#ffffff' },
  '見込A': { backgroundColor: '#e465c0', color: '#ffffff' },
  '見込S': { backgroundColor: '#5a3286', color: '#ffffff' },
  'LL見込': { backgroundColor: '#ff7e6e', color: '#ffffff' },
  'トス': { backgroundColor: '#f9bb07', color: '#ffffff' },
  '賃ね前確': { backgroundColor: '#008b7c', color: '#ffffff' },
  
  // Light bg, dark/colored text
  'キャッチ': { backgroundColor: '#e6cff2', color: '#5a3286' },
  'オナ確': { backgroundColor: '#753800', color: '#ffc8aa' },
  '共有': { backgroundColor: '#d4edbc', color: '#01b96e' },
  '対応': { backgroundColor: '#b10202', color: '#ffcfc9' },
  '立ち上げ': { backgroundColor: '#e2e2e2', color: '#fd0000' },
  'SB光前確': { backgroundColor: '#ffeb00', color: '#333333' },
  // 後確は前確の配色を反転（同じ商材だと分かり、前確と見分けがつくように）
  'SB光後確': { backgroundColor: '#333333', color: '#ffeb00' },
  // 本確は淡い地色に枠線（同じ商材だと分かり、前確・後確と見分けがつくように）
  'SB光本確': { backgroundColor: '#e8eaed', color: '#475569' },
  'AIR前確': { backgroundColor: '#ffffff', color: '#003361', border: '1px solid #003361' },
  'AIR後確': { backgroundColor: '#333333', color: '#ffffff' },
  'AIR本確': { backgroundColor: '#e8eaed', color: '#475569' },
  'IMP依頼': { backgroundColor: '#f55d00', color: '#f1f1f1' },
  '決済待ち': { backgroundColor: '#e2e2e2', color: '#008b7c' },
  'ET待ち':  { backgroundColor: '#e2e2e2', color: '#f55d00' },
  'クレーム': { backgroundColor: '#3d3d3d', color: '#fff600' },
  
  // Bordered
  '見込C留守': { backgroundColor: '#ffffff', color: '#0193be', border: '1px solid #0193be' },
  '見込B留守': { backgroundColor: '#ffffff', color: '#30dc74', border: '1px solid #30dc74' },
  '見込A留守': { backgroundColor: '#ffffff', color: '#e465c0', border: '1px solid #e465c0' },
  '見込S留守': { backgroundColor: '#ffffff', color: '#5a3286', border: '1px solid #5a3286' },

  // 電気契確ランク
  'ジライフ契確':     { backgroundColor: '#2d5a9e', color: '#ffffff' },
  'ジラ同意追跡': { backgroundColor: '#ffffff', color: '#2d5a9e', border: '1px solid #2d5a9e' },
  'ジラ決済追跡': { backgroundColor: '#dde6f5', color: '#1e4080' },
  'ジラ両方追跡': { backgroundColor: '#7a9fd4', color: '#ffffff' },
  // プラチナランク（黄色系）
  'プラチナIMP':   { backgroundColor: '#d4a017', color: '#ffffff' },
  'プラ同意追跡': { backgroundColor: '#ffffff', color: '#b8860b', border: '1px solid #b8860b' },
  'プラ決済追跡': { backgroundColor: '#fef3cd', color: '#92650a' },
  'プラ両方追跡': { backgroundColor: '#f5cc5a', color: '#ffffff' },

  // 追加ランク（電気契確: 不備解消・番号重複 / 回線前確: CB対応 / 両方: キャンセル依頼）
  '不備解消': { backgroundColor: '#d1fae5', color: '#047857' },
  '番号重複': { backgroundColor: '#fee2e2', color: '#b91c1c' },
  'CB対応':   { backgroundColor: '#fde68a', color: '#92400e' },
  // キャンセル依頼（回線前確・電気契確 共通）
  'キャンセル依頼': { backgroundColor: '#fce7f3', color: '#9d174d', border: '1px solid #9d174d' },

  // 既存電気系ランク（RANK_STYLES完全網羅用）
  '電気前確':   { backgroundColor: '#f0e6ff', color: '#7c3aed' },
  '電気申込中': { backgroundColor: '#7c3aed', color: '#ffffff' },
  '電気完了':   { backgroundColor: '#e8f5e9', color: '#2e7d32' },
};

// ── ダークモード用のランクの色 ──────────────────────────────
// 色みはそのままで、少しだけ暗くする(暗い画面で、ランクの札だけがまぶしく浮かないように)
//   ・濃い地に明るい文字の札: 地の色だけを暗くする
//   ・明るい地に濃い文字の札: 地の色を少し暗くし、文字も同じだけ暗くして読みやすさを保つ
const shadeHex = (hex: string, f: number): string =>
  '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * f).toString(16).padStart(2, '0')).join('');
const hexLuminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map(i => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
type RankStyle = { backgroundColor: string; color: string; border?: string };
const DARK_RANK_STYLES: Partial<Record<Rank, RankStyle>> = {};
/** ランクの札の色。ダークモードのときは、少し暗くした色を返す。色の決まっていないランクは undefined */
export const rankStyleFor = (rank: Rank | string, isDark: boolean): RankStyle | undefined => {
  const base = RANK_STYLES[rank as Rank];
  if (!base || !isDark) return base;
  const cached = DARK_RANK_STYLES[rank as Rank];
  if (cached) return cached;
  const lightText = hexLuminance(base.color) > hexLuminance(base.backgroundColor);
  const style: RankStyle = lightText
    ? { backgroundColor: shadeHex(base.backgroundColor, 0.78), color: base.color }
    : { backgroundColor: shadeHex(base.backgroundColor, 0.82), color: shadeHex(base.color, 0.66) };
  if (base.border) style.border = `1px solid ${style.color}`;
  DARK_RANK_STYLES[rank as Rank] = style;
  return style;
};

export const AVAILABILITY_STATUS_STYLES: Record<AvailabilityStatus, { bg: string; text: string }> = {
  '受付可': { bg: 'bg-[#0193be]', text: 'text-white' },
  '一時受付不可': { bg: 'bg-yellow-500', text: 'text-white' },
  '当日受付不可': { bg: 'bg-red-500', text: 'text-white' },
  '非稼働': { bg: 'bg-slate-500', text: 'text-white' },
};

const generateTimeSlots = (): string[] => {
  const slots: string[] = [];
  for (let h = 11; h <= 21; h++) {
    for (let m = 0; m < 60; m += 15) {
      if (h === 21 && m > 0) continue;
      const hour = h.toString().padStart(2, '0');
      const minute = m.toString().padStart(2, '0');
      slots.push(`${hour}:${minute}`);
    }
  }
  return slots;
};
export const TIME_SLOTS = generateTimeSlots();

export const SPECIAL_TIME_OPTIONS_TOP = ['待機中', '至急', 'このあとOK'];
// 回線前確・電気契確の案件では「このあとOK」の代わりに「順次」を使う(順次は当日以外の日付でも選べる)
export const PRECHECK_SPECIAL_TIME_OPTIONS_TOP = ['待機中', '至急', '順次'];
/**
 * 回線前確・電気契確の案件の時間が「このあとOK」なら「順次」に直した日時を返す(それ以外はそのまま)。
 * どの画面から保存しても、前確・契確に「このあとOK」が残らないようにするための最後の関門
 */
export const normalizePrecheckDateTime = (assignee: string | undefined, dateTime: string): string => {
  if (assignee !== '回線前確' && assignee !== '電気契確') return dateTime;
  const [datePart, timePart] = dateTime.split('T');
  if (!timePart || timePart.replace(/\s/g, '') !== 'このあとOK') return dateTime;
  return `${datePart}T順次`;
};
/** 日付が本日のときだけ選べる時間 */
export const TODAY_ONLY_TIME_OPTIONS = ['至急', 'このあとOK'];
/** 時刻ではない時間の指定(並び替え・表示・通知の対象外判定などで使う) */
export const NON_CLOCK_TIME_OPTIONS = ['待機中', '至急', 'このあとOK', '順次', '時設なし', '入電待ち'];
export const SPECIAL_TIME_OPTIONS_BOTTOM = ['時設なし', '入電待ち'];
export const ALL_TIME_OPTIONS = [
  ...SPECIAL_TIME_OPTIONS_TOP,
  ...TIME_SLOTS,
  ...SPECIAL_TIME_OPTIONS_BOTTOM,
];
export const PRECHECK_ALL_TIME_OPTIONS = [
  ...PRECHECK_SPECIAL_TIME_OPTIONS_TOP,
  ...TIME_SLOTS,
  ...SPECIAL_TIME_OPTIONS_BOTTOM,
];