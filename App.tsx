import React, { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { CallRequest, User, CallStatus, AvailabilityStatus, EditHistory, EditChange, CallRequestUpdatableFields, FeedbackReport, CommentReply, CommentReaction, Note } from './types';
import CallList from './components/CallList';
import MemberListTabs from './components/MemberListTabs';
import { PlusIcon, UserIcon, UsersGroupIcon, ChevronDownIcon, ChevronUpIcon, MagnifyingGlassIcon, ShieldCheckIcon, StarIcon, ArrowRightStartOnRectangleIcon, CalendarIcon, ChevronRightIcon, ChevronLeftIcon, CheckIcon, CircleIcon, BellIcon, PencilIcon, SpeechBubbleIcon, SpeechBubbleGradientIcon, KeyIcon, XMarkIcon, PhotoIcon, FlagIcon, ClockIcon, ClipboardDocumentListIcon, ThumbUpIcon, ThumbUpSolidIcon, HeartIcon, HeartSolidIcon, NotebookIcon, QuestionMarkCircleIcon } from './components/icons';
import { isAnnounceOverdue, formatAnnounceDue } from './services/notesService';
import { useNotes } from './hooks/useNotes';
import { setNoteLinkApi, replaceNoteLinks } from './components/noteLinks';
import { useMikopos } from './hooks/useMikopos';
import { useDailyCommits } from './hooks/useDailyCommits';
import DailyCommitModal from './components/DailyCommitModal';
import { renameCommitUser, COMMIT_SQL_FILE, DailyTargets, DAILY_TARGETS_SETTING, parseDailyTargets, parseDailyTargetFirsts, nextDailyTargetFirsts, serializeDailyTargets } from './services/commitService';
import type { MikoposNotice } from './hooks/useMikopos';
import MikoposTimeline from './components/MikoposTimeline';
import MikoposLogo from './components/MikoposLogo';
import { MIKOPOS_LIKE, MIKOPOS_EVERYONE, mikoposMentions, isOpenQuestionFor } from './services/mikoposService';
const NotesPanel = lazy(() => import('./components/NotesPanel'));
const MoveToNoteModal = lazy(() => import('./components/MoveToNoteModal'));
const UsageGuideModal = lazy(() => import('./components/UsageGuideModal'));
const SalesBoardPanel = lazy(() => import('./components/SalesBoardPanel'));
import { DEFAULT_USERS, SUPER_ADMIN_NAMES, AVAILABILITY_STATUS_OPTIONS, AVAILABILITY_STATUS_STYLES, ADMIN_USER_NAME, PRECHECKER_ASSIGNEE_NAME, ELEC_ASSIGNEE_NAME, isMaekakuToKoukaku, isChangedToHonkaku, LINE_KOUKAKU_RANKS, LINE_NEXT_RANK, isHonkakuApplicationNumber, normalizePrecheckDateTime, ELEC_RANK_OPTIONS, DEFAULT_INITIAL_PASSWORD, NAKAGOMI_INITIAL_PASSWORD, RANK_OPTIONS, RANK_STYLES } from './constants';
import CallRequestForm from './components/CallRequestForm';
import CallDetailModal from './components/CallDetailModal';
import Login from './components/Login';
import AdminMenu from './components/AdminMenu';
import FeedbackModal from './components/FeedbackModal';
import ScheduleModal from './components/ScheduleModal';
import NoteAudioMiniPlayer from './components/NoteAudioMiniPlayer';
import ConfirmationModal from './components/ConfirmationModal';
import ShiftCalendar from './components/ShiftCalendar';
import CommentModal from './components/CommentModal';
import PasswordSettingsModal from './components/PasswordSettingsModal';
import WorkHoursModal from './components/WorkHoursModal';
import { processProfileImage } from './utils/imageUtils';
import { pickRareLogoAnimation, rareLogoDurationMs, rareCharClass, rareCharStyle, type RareLogoAnimation } from './components/logoRare';
import NotificationSettingsModal, {
  NotificationSettings,
  DEFAULT_NOTIFICATION_SETTINGS,
  NotifyTiming,
} from './components/NotificationSettingsModal';
import {
  fetchCallRequests,
  fetchCallHistory,
  createCallRequest,
  updateCallRequest as apiUpdateCallRequest,
  rolloverWaitingCall as apiRolloverWaitingCall,
  deleteExpiredCompletedCalls,
  purgeOldDeletedRecords,
  purgeOldFeedbackReports,
  purgeOldCommentReplies,
  createBulkCallRequests,
  fetchUsers,
  fetchUserProfilePictures,
  updateUser,
  upsertUsers,
  isBotColumnAvailable,
  isCommitColumnAvailable,
  deleteUser as apiDeleteUser,
  insertUser as apiInsertUser,
  renameUser as apiRenameUser,
  updateUserAvailabilityStatus,
  updateUserAvailabilityStatusWithRevert,
  updateUserPassword as apiUpdateUserPassword,
  updateUserNonWorkingDays,
  updateUserComment,
  updateUserProfilePicture,
  saveProfilePicture,
  fetchAppSettings,
  updateAppSetting,
  subscribeToAll,
  submitFeedbackReport,
  fetchFeedbackReports,
  deleteFeedbackReport as apiDeleteFeedbackReport,
  markFeedbackRead as apiMarkFeedbackRead,
  fetchCommentReplies,
  addCommentReply,
  deleteRepliesByUserName,
  fetchCommentReactions,
  toggleCommentLike,
  deleteReactionsByUserName,
  searchDeletedCallRequests,
} from './services/apiService';

interface SearchResultItem {
  type: 'customer' | 'user' | 'note';
  /** ノートでヒットしたときの、そのノートと、当たった場所(title: 題名 / tag: タグ / body: 本文)・本文の抜き書き */
  note?: Note;
  noteHit?: 'title' | 'tag' | 'body';
  noteSnippet?: string;
  value: string;
  call?: CallRequest;
  user?: User;
  isDeleted?: boolean;
  /** 申込番号でヒットしたときの、その申込番号 */
  appNumber?: string;
}

interface Alert {
  type: 'schedule' | 'overdue';
  userName: string;
  message: string;
}

// プッシュ通知本文に追加する「ランク」「備考」の行を組み立てる
// 備考は改行を空白にまとめ、長い場合は切り詰める（空の場合は行ごと省略）
const NOTIFY_NOTES_MAX_LENGTH = 80;
const buildCallDetailLines = (call: { rank?: string; notes?: string }): string => {
  const lines: string[] = [];
  if (call.rank) lines.push(`ランク: ${call.rank}`);
  // ノートリンク(長い URL)は「📝ノート」に置き換える
  const notes = replaceNoteLinks(call.notes ?? '').replace(/\s+/g, ' ').trim();
  if (notes) {
    lines.push(`備考: ${notes.length > NOTIFY_NOTES_MAX_LENGTH ? notes.slice(0, NOTIFY_NOTES_MAX_LENGTH) + '…' : notes}`);
  }
  return lines.length > 0 ? '\n' + lines.join('\n') : '';
};

/**
 * Mikonote の未確認アナウンスを流す帯の中身。管理画面からのお知らせと同じ流し方:
 * 同じ文を画面幅の3倍ぶん以上ならべ、1つぶんの幅だけ動かして繰り返す(間が空かず、文字数に関わらず同じ速さ)
 */
const NoteAnnounceMarquee: React.FC<{ text: string; className: string }> = ({ text, className }) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [repeat, setRepeat] = useState(4);
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const measure = () => {
      const span = track.querySelector<HTMLSpanElement>('span');
      const spanWidth = span ? span.getBoundingClientRect().width : 0;
      if (!spanWidth) return;
      setRepeat(Math.max(3, Math.ceil((window.innerWidth * 3) / spanWidth)));
      const PX_PER_SEC = 80; // 管理画面からのお知らせと同じ速さ
      track.style.setProperty('--marquee-duration', `${Math.max(4, spanWidth / PX_PER_SEC)}s`);
      track.style.setProperty('--marquee-span-width', `${spanWidth}px`);
    };
    const raf = requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', measure); };
  }, [text]);
  return (
    <div
      ref={trackRef}
      className="flex whitespace-nowrap"
      style={{ animation: 'marquee-item var(--marquee-duration, 8s) linear infinite' }}
    >
      {Array.from({ length: repeat }).map((_, i) => (
        <span key={i} aria-hidden={i > 0} className={className}>{text}</span>
      ))}
    </div>
  );
};

/** ひとことの吹き出しの色(ダークでは、まぶしくない落ち着いた色にする) */
const BUBBLE_HEX: Record<string, [string, string]> = {
  '受付可': ['#0193be', '#0d566f'],
  '一時受付不可': ['#eab308', '#7a5c0a'],
  '当日受付不可': ['#ef4444', '#8f2b2b'],
  '非稼働': ['#64748b', '#465368'],
};
const bubbleHexFor = (status: string, isDark: boolean): string => (BUBBLE_HEX[status] ?? BUBBLE_HEX['受付可'])[isDark ? 1 : 0];
/** 受付可以外のときの、プロフィールカードの色(ダークでは、同じ色みのまま暗くする) */
const STATUS_CARD_HEX: Record<string, [string, string]> = {
  '一時受付不可': ['#eab308', '#5a470d'],
  '当日受付不可': ['#ef4444', '#6a2222'],
  '非稼働': ['#64748b', '#343e4f'],
};
const statusCardHexFor = (status: string, isDark: boolean): string => (STATUS_CARD_HEX[status] ?? STATUS_CARD_HEX['非稼働'])[isDark ? 1 : 0];

const App: React.FC = () => {
  // ──────────────────────────────────────────────────────────
  // ローディング・エラー状態
  // ──────────────────────────────────────────────────────────
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // ──────────────────────────────────────────────────────────
  // ログインユーザー（セッションのみ localStorage に保存）
  // ──────────────────────────────────────────────────────────
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    const savedUser = localStorage.getItem('mykonosUser');
    try {
      if (!savedUser) return null;
      const parsed = JSON.parse(savedUser);
      // isLoggedInAsAdmin はセキュリティ上 localStorage に保存しないが、
      // isAdmin / isSuperAdmin フラグが立っていればリロード後も管理者として復元する
      if (parsed && (parsed.isAdmin || parsed.isSuperAdmin)) {
        parsed.isLoggedInAsAdmin = true;
      }
      return parsed;
    } catch {
        return null;
    }
  });

  // ──────────────────────────────────────────────────────────
  // ユーザー・案件・設定 → Supabase から取得
  // ──────────────────────────────────────────────────────────
  const [users, setUsers] = useState<User[]>([]);
  const [calls, setCalls] = useState<CallRequest[]>([]);
  
  const [selectedMember, setSelectedMember] = useState<string>('全体');
  const [isFormVisible, setIsFormVisible] = useState(false);
  const [isShiftCalendarVisible, setIsShiftCalendarVisible] = useState(false);
  const [selectedCall, setSelectedCall] = useState<CallRequest | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedCallId, setHighlightedCallId] = useState<string | null>(null);
  const [recentlyUpdatedCallId, setRecentlyUpdatedCallId] = useState<string | null>(null);
  const [recentlyAddedCallId, setRecentlyAddedCallId] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<CallRequest[] | null>(null);
  const [isSearchDeleted, setIsSearchDeleted] = useState(false);
  const [searchResultsList, setSearchResultsList] = useState<SearchResultItem[]>([]);
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [formResetCounter, setFormResetCounter] = useState(0);
  const [viewMode, setViewMode] = useState<'mine' | 'others' | 'precheck' | 'elec'>('mine');
  const [displayViewMode, setDisplayViewMode] = useState<'mine' | 'others' | 'precheck' | 'elec'>('mine');
  const [isTabTransitioning, setIsTabTransitioning] = useState(false);
  const [announcement, setAnnouncement] = useState<string>('');
  const [announcementExpiresAt, setAnnouncementExpiresAt] = useState<string>('');
  const [announcementPriority, setAnnouncementPriority] = useState<string>('medium');
  const [workRules, setWorkRules] = useState<string>('');
  // 商材ごとの当日目標(app_settings に置いてある文字のまま持つ。日付が今日の分だけを使う)
  const [dailyTargetsRaw, setDailyTargetsRaw] = useState<string>('');
  const [isWorkRulesModalOpen, setIsWorkRulesModalOpen] = useState(false);
  const [isUsageGuideOpen, setIsUsageGuideOpen] = useState(false);
  const [isSalesBoardOpen, setIsSalesBoardOpen] = useState(false);   // 営業実績ボード（通常／LIVE）
  const [appVersion, setAppVersion] = useState<string>(`ver ${__APP_VERSION__}`);
  const [isAdminMenuOpen, setIsAdminMenuOpen] = useState(false);
  const [scheduleOpenedFromAdmin, setScheduleOpenedFromAdmin] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isCommentPopupOpen, setIsCommentPopupOpen] = useState(false);
  const commentButtonRef = useRef<HTMLButtonElement>(null);
  const commentPopupRef = useRef<HTMLDivElement>(null);
  // タイムラインインライン投稿入力
  const [inlinePostText, setInlinePostText] = useState('');
  const [inlinePostSaving, setInlinePostSaving] = useState(false);
  // リプライ入力状態管理（key: コメントオーナー名, value: 入力テキスト）
  const [replyInputs, setReplyInputs] = useState<Record<string, string>>({});
  // リプライ入力欄を開いているユーザー名（null = 閉じている）
  const [expandedReplyUser, setExpandedReplyUser] = useState<string | null>(null);
  // 最後にメンバータイムラインを開いた時刻（既読管理）
  const [lastReadCommentAt, setLastReadCommentAt] = useState<number>(() => {
    const stored = localStorage.getItem('lastReadCommentAt');
    return stored ? parseInt(stored, 10) : 0;
  });
  const [pendingDuplicate, setPendingDuplicate] = useState<{
    existingCalls: CallRequest[];
    newCallData: Omit<CallRequest, 'id' | 'status' | 'createdAt'>;
  } | null>(null);
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [isCommentModalOpen, setIsCommentModalOpen] = useState(false);
  const [isWorkHoursModalOpen, setIsWorkHoursModalOpen] = useState(false);
  const [scheduleViewingUser, setScheduleViewingUser] = useState<User | null>(null);
  const [isScheduleViewReadOnly, setIsScheduleViewReadOnly] = useState(false);
  /** 編集で、担当者の非稼働日に案件を動かそうとしたときの確認 */
  const [pendingNonWorkingUpdate, setPendingNonWorkingUpdate] = useState<{ id: string; data: Partial<Omit<CallRequest, 'id'>>; assignee: string; date: string; noTimeConfirmed?: boolean; onApplied?: () => void } | null>(null);
  const [pendingNonWorkingDayConfirmation, setPendingNonWorkingDayConfirmation] = useState<Omit<CallRequest, 'id' | 'status' | 'createdAt'> | null>(null);
  /**
   * 自分以外のメンバーの案件を「時設なし」「待機中」にしようとしたときの確認。
   * (時刻が無いので相手に通知が届かず、気づかれないおそれがある。原則禁止)
   * already: もともと「時設なし」「待機中」の案件の、備考などを編集しようとしたとき
   * onApplied: 編集画面から来たときの「編集画面を閉じる」合図。確認で「戻って直す」を選んだら呼ばないので、
   *            編集画面は書きかけのまま残る。「このまま進める」で保存するときに呼ぶ
   */
  const [pendingNoTime, setPendingNoTime] = useState<
    | { kind: 'create'; assignee: string; time: string; data: Omit<CallRequest, 'id' | 'status' | 'createdAt'> }
    | { kind: 'update'; assignee: string; time: string; id: string; data: Partial<Omit<CallRequest, 'id'>>; already?: boolean; onApplied?: () => void }
    | null
  >(null);
  const [pendingUnavailableTodayConfirmation, setPendingUnavailableTodayConfirmation] = useState<Omit<CallRequest, 'id' | 'status' | 'createdAt'> | null>(null);
  const [pendingUnavailableConfirmation, setPendingUnavailableConfirmation] = useState<Omit<CallRequest, 'id' | 'status' | 'createdAt'> | null>(null);
  const [previewMember, setPreviewMember] = useState<string | null>(null);
  const [profilePopupUser, setProfilePopupUser] = useState<User | null>(null);
  const [prefilledRequestDate, setPrefilledRequestDate] = useState<string | null>(null);
  const [prefilledAssignee, setPrefilledAssignee] = useState<string | null>(null);
  const [prefilledRequester, setPrefilledRequester] = useState<string | null>(null);
  const [lastViewedTimestamps, setLastViewedTimestamps] = useState<Record<string, string>>(() => {
    const saved = localStorage.getItem('mykonosLastViewedTimestamps');
    try {
        return saved ? JSON.parse(saved) : {};
    } catch {
        return {};
    }
  });
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('mykonosNotificationsEnabled');
    return saved ? JSON.parse(saved) : false;
  });
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings>(() => {
    const saved = localStorage.getItem('mykonosNotificationSettings');
    try {
      let settings: NotificationSettings = saved ? { ...DEFAULT_NOTIFICATION_SETTINGS, ...JSON.parse(saved) } : DEFAULT_NOTIFICATION_SETTINGS;
      // 「回線前確 即時通知」の初期値をオンに変えた(2026-11)。これまでの設定は、一度も触っていなくても
      // 「オフ」として保存されているので、このブラウザで1回だけオンに切り替える(そのあと本人がオフにすれば、オフのまま)
      if (!localStorage.getItem('mykonosPrecheckNotifyDefaultOn')) {
        settings = { ...settings, precheckInstantNotify: true };
        localStorage.setItem('mykonosPrecheckNotifyDefaultOn', '1');
      }
      return settings;
    } catch {
      return DEFAULT_NOTIFICATION_SETTINGS;
    }
  });
  const [isNotificationSettingsModalOpen, setIsNotificationSettingsModalOpen] = useState(false);
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [feedbackReports, setFeedbackReports] = useState<FeedbackReport[]>([]);
  const [commentReplies, setCommentReplies] = useState<CommentReply[]>([]);
  const [commentReactions, setCommentReactions] = useState<CommentReaction[]>([]);
  const [likingUsers, setLikingUsers] = useState<Set<string>>(new Set()); // アニメーション中のユーザー名セット
  const [isLogoWaving, setIsLogoWaving] = useState(false);
  const [isLogoFlying, setIsLogoFlying] = useState(false);
  /** ロゴを押したとき、たまに出す「いつもと違うアニメーション」を再生中なら、その種類 */
  const [logoRare, setLogoRare] = useState<RareLogoAnimation | null>(null);
  /** ロゴのアニメーションを始めるたびに変わる番号(変わると、再生中でも最初からやり直す) */
  const [logoAnimKey, setLogoAnimKey] = useState(0);
  /** 再生中のアニメーションを終わらせるタイマー */
  const logoEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * ロゴのアニメーションを始める(再生中でも受け付けて、新しいほうを最初から再生する)。
   * fly: 3連打の「飛ぶ」/ wave: いつもの「波打ち」/ それ以外: たまに出る「いつもと違うアニメーション」の種類
   */
  const startLogoAnimation = (kind: 'fly' | 'wave' | RareLogoAnimation) => {
    if (logoEndTimerRef.current) clearTimeout(logoEndTimerRef.current);
    setIsLogoFlying(kind === 'fly');
    setIsLogoWaving(kind === 'wave');
    setLogoRare(kind === 'fly' || kind === 'wave' ? null : kind);
    setLogoAnimKey(k => k + 1);
    const duration = kind === 'fly'
      ? 1200 + 6 * 80 + 80            // 全文字の最大delay(6*80ms) + duration(1200ms) + 余裕
      : kind === 'wave'
      ? 650 + 6 * 60 + 50
      : rareLogoDurationMs(kind, 'Mykonos'.length) + 120;
    logoEndTimerRef.current = setTimeout(() => {
      setIsLogoFlying(false);
      setIsLogoWaving(false);
      setLogoRare(null);
    }, duration);
  };
  const logoClickCountRef = useRef(0);
  const logoClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [normalDuplicateIds,   setNormalDuplicateIds]   = useState<Set<string>>(new Set());
  const [precheckDuplicateIds, setPrecheckDuplicateIds] = useState<Set<string>>(new Set());
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('mykonosDarkMode');
    return saved ? JSON.parse(saved) : false;
  });

  // ダークモード: html要素への class 付与
  useEffect(() => {
    const html = document.documentElement;
    if (isDarkMode) {
      html.classList.add('dark');
    } else {
      html.classList.remove('dark');
    }
    localStorage.setItem('mykonosDarkMode', JSON.stringify(isDarkMode));
  }, [isDarkMode]);


  const userMenuRef = useRef<HTMLDivElement>(null);
  const announcementMarqueeRef = useRef<HTMLDivElement>(null);
  const announcementTrackRef = useRef<HTMLDivElement>(null);
  const [marqueeRepeat, setMarqueeRepeat] = useState(4);
  const searchRef = useRef<HTMLDivElement>(null);
  const iconFileInputRef = useRef<HTMLInputElement>(null);
  // Realtime コールバック内で最新のstateを参照するためのref
  const notificationSettingsRef = useRef<NotificationSettings>(notificationSettings);
  const currentUserRef = useRef<User | null>(currentUser);
  const usersRef = useRef<User[]>(users);
  const statusCheckedRef = useRef(false); // 起動時の稼働ステータス自動補正を1回だけ実行するフラグ
  useEffect(() => { notificationSettingsRef.current = notificationSettings; }, [notificationSettings]);
  useEffect(() => { currentUserRef.current = currentUser; }, [currentUser]);
  // 通知の判定で「変わる前の案件」を見るための控え
  const callsRef = useRef<CallRequest[]>(calls);
  useEffect(() => { callsRef.current = calls; }, [calls]);
  useEffect(() => { usersRef.current = users; }, [users]);

  // ── Mikopos(タイムライン) ──
  // 通知するのは、自分あての投稿(@自分 と名前を呼ばれたポスト)だけ。返信・いいねは通知しない(バッジと画面で分かる)
  const handleMikoposNotice = useCallback((notice: MikoposNotice) => {
    if (notice.kind !== 'mention') return;
    if (notificationSettingsRef.current.mikoposNotify === false) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const clip = (s: string) => (s.length > 60 ? `${s.slice(0, 60)}…` : s);
    const title = notice.kind === 'mention' ? `Mikopos: ${notice.post.author} さんがあなたを呼んでいます`
      : notice.kind === 'reply' ? `Mikopos: ${notice.from} さんから返信`
      : `Mikopos: ${notice.from} さんがいいねしました`;
    const body = notice.kind === 'reply' ? clip(notice.body) : clip(notice.post.body || '(画像・投票のポスト)');
    const n = new Notification(title, { body, tag: `mikopos_${notice.kind}_${notice.post.id}_${Date.now()}`, icon: '/favicon.ico' });
    n.onclick = () => {
      window.focus();
      setIsCommentPopupOpen(true);
      n.close();
    };
  }, []);
  const mikopos = useMikopos({ me: currentUser, onNotice: handleMikoposNotice });
  // まだ読んでいない中に、@自分 と名前を呼ばれたポスト・返信があるか(右上のアイコンと未読の数の色を変える)
  const mikoposMentioned = useMemo(() => {
    const my = currentUser?.name;
    if (!my || !mikopos.available) return false;
    const unread = (iso: string) => new Date(iso).getTime() > lastReadCommentAt;
    return mikopos.posts.some(p => p.author !== my && unread(p.createdAt) && mikoposMentions(p, my)) ||
      mikopos.replies.some(r => r.author !== my && unread(r.createdAt) && (r.body.includes(`@${my}`) || r.body.includes(`@${MIKOPOS_EVERYONE}`)));
  }, [currentUser?.name, mikopos.available, mikopos.posts, mikopos.replies, lastReadCommentAt]);
  // Mikopos を開いている間に届いたポスト・返信は、その場で読んだことにする(右上の未読の数を出さない)。
  // 画面の外に届いた分は、Mikopos の中の知らせ(MikoposTimeline)で伝える
  useEffect(() => {
    if (!isCommentPopupOpen || !mikopos.available) return;
    const markRead = () => {
      // 時計のずれで、届いた物の時刻のほうが少し先になることがあるので、いちばん新しい時刻にも合わせる
      let latest = Date.now();
      for (const p of mikopos.posts) { const t = new Date(p.createdAt).getTime(); if (t > latest) latest = t; }
      for (const r of mikopos.replies) { const t = new Date(r.createdAt).getTime(); if (t > latest) latest = t; }
      setLastReadCommentAt(prev => (latest > prev ? latest : prev));
      localStorage.setItem('lastReadCommentAt', String(latest));
    };
    markRead();
    // 閉じた時にも、その時点までを読んだことにする
    return markRead;
  }, [isCommentPopupOpen, mikopos.available, mikopos.posts, mikopos.replies]);
  // まだ解決していない質問が、自分あてにあるか(右上のアイコンを点滅させる。投稿した人が「解決済み」を押すまで続く)
  const mikoposOpenQuestion = useMemo(() => {
    const my = currentUser?.name;
    if (!my || !mikopos.available) return false;
    // 自分がもう返信した質問は「回答済み」として、点滅させない
    const answered = new Set(mikopos.replies.filter(r => r.author === my).map(r => r.postId));
    return mikopos.posts.some(p => isOpenQuestionFor(p, my) && !answered.has(p.id));
  }, [currentUser?.name, mikopos.available, mikopos.posts, mikopos.replies]);

  // ── 当日コミット ─────────────────────────────────────────
  // 「コミット取得」のチェックが入っているメンバーは、その日に初めて開いた時に入力の画面を出す。
  // 「後で入力」を選んだ日は、その日のうちはもう出さず、入れるまで右上の名前を赤く点滅させる。
  const dailyCommits = useDailyCommits(currentUser?.name ?? null);
  // 実績ボードに渡す、今日の稼働・非稼働(各メンバーの非稼働日の予定から。ボットは除く)
  const boardDayOff = useMemo(
    () => users.filter(u => !u.isBot).map(u => ({ name: u.name, off: (u.nonWorkingDays || []).includes(dailyCommits.date) })),
    [users, dailyCommits.date]);
  // 実績ボードと管理者メニューに渡す、今日の商材ごとの当日目標(未設定の商材は入らない)
  const dailyTargets = useMemo(() => parseDailyTargets(dailyTargetsRaw, dailyCommits.date), [dailyTargetsRaw, dailyCommits.date]);
  /** その日に最初に入れた当日目標(上方・下方の判定に使う) */
  const dailyTargetFirsts = useMemo(() => parseDailyTargetFirsts(dailyTargetsRaw, dailyCommits.date), [dailyTargetsRaw, dailyCommits.date]);
  const handleSetDailyTargets = async (targets: DailyTargets, asFix = false) => {
    const raw = serializeDailyTargets(dailyCommits.date, targets, nextDailyTargetFirsts(dailyTargetFirsts, targets, asFix));
    await updateAppSetting(DAILY_TARGETS_SETTING, raw);
    setDailyTargetsRaw(raw);
  };
  const [isCommitPromptOpen, setIsCommitPromptOpen] = useState(false);
  const [isCommitModalOpen, setIsCommitModalOpen] = useState(false);
  const commitMe = currentUser ? users.find(u => u.name === currentUser.name) : undefined;
  /** 自分が、当日コミットを入れる対象か */
  const takesCommit = !!commitMe?.takesCommit && !commitMe.isBot && dailyCommits.available;
  const myDailyCommit = currentUser
    ? dailyCommits.commits.find(c => c.userName === currentUser.name && c.date === dailyCommits.date) ?? null
    : null;
  /** 今日のコミットを、まだ入れていない */
  const isCommitMissing = takesCommit && dailyCommits.loaded && !myDailyCommit;
  const commitLaterKey = currentUser ? `mykonos.commit.later.${currentUser.name}` : '';
  useEffect(() => {
    if (!isCommitMissing || !commitLaterKey) { setIsCommitPromptOpen(false); return; }
    let later = false;
    try { later = localStorage.getItem(commitLaterKey) === dailyCommits.date; } catch { /* 読めない時は出す */ }
    setIsCommitPromptOpen(!later);
  }, [isCommitMissing, commitLaterKey, dailyCommits.date]);
  const handleCommitLater = () => {
    try { localStorage.setItem(commitLaterKey, dailyCommits.date); } catch { /* 保存できなくても閉じる */ }
    setIsCommitPromptOpen(false);
  };

  // ── 新しいバージョンのお知らせ ──
  // 開きっぱなしの画面は古いプログラムのまま動く。お知らせつきで本番に出したとき(release-notice.json の
  // noticeId を上げたとき)だけ、配信先の番号(version.json)が変わるので、「再読み込みしてください」と出す
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updateSnoozedUntil, setUpdateSnoozedUntil] = useState(0);
  useEffect(() => {
    if (__NOTICE_ID__ === 'dev') return;
    let stopped = false;
    const check = async () => {
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (!stopped && data && typeof data.noticeId === 'string' && data.noticeId !== 'dev' && data.noticeId !== __NOTICE_ID__) setUpdateAvailable(true);
      } catch { /* 通信できないときは、次の機会にもう一度確かめる */ }
    };
    const timer = window.setInterval(check, 5 * 60 * 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', onVisible);
    void check();
    return () => { stopped = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  // 「あとで」を押したら30分後にもう一度出す
  useEffect(() => {
    if (!updateSnoozedUntil) return;
    const timer = window.setTimeout(() => setUpdateSnoozedUntil(0), Math.max(0, updateSnoozedUntil - Date.now()));
    return () => window.clearTimeout(timer);
  }, [updateSnoozedUntil]);

  // ── ノート機能 ──
  const [isNotesOpen, setIsNotesOpenRaw] = useState(false);
  /** Mikonote を小さくたたんでいるか(開いたまま、画面だけ隠して小さな窓にしている) */
  const [isNotesMinimized, setIsNotesMinimized] = useState(false);
  /** 開く・閉じるときは、たたんだ状態を必ず解く(どこから開いても、元の大きさで出る) */
  const setIsNotesOpen = useCallback((open: boolean) => { setIsNotesOpenRaw(open); setIsNotesMinimized(false); }, []);
  const [notesInitialId, setNotesInitialId] = useState<string | null>(null);
  const [moveToNoteCall, setMoveToNoteCall] = useState<CallRequest | null>(null);
  const handleNoteAnnounce = useCallback((note: Note, isReminder = false) => {
    // マイメニュー > 通知設定 の「ミコノートの通知」がオフなら出さない
    if (notificationSettingsRef.current.noteAnnounceNotify === false) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const n = new Notification(`${isReminder ? '【再通知】' : ''}アナウンス: ${note.title || '(無題)'}`, {
      body: isReminder
        ? `${note.owner} さんのアナウンスが、まだ未確認です。内容を確認してください。`
        : `${note.owner} さんからのアナウンスです。内容を確認してください。`,
      // 再通知は、前の通知が残っていてももう一度出るように別の通知として出す
      tag: isReminder ? `note_announce_${note.id}_${Date.now()}` : `note_announce_${note.id}`,
      icon: '/favicon.ico',
    });
    n.onclick = () => {
      window.focus();
      setNotesInitialId(note.id);
      setIsNotesOpen(true);
      n.close();
    };
  }, []);
  const handleNoteComment = useCallback((note: Note, comment: { id: string; author: string; body: string }) => {
    // マイメニュー > 通知設定 の「ミコノートの通知」がオフなら出さない
    if (notificationSettingsRef.current.noteAnnounceNotify === false) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const n = new Notification(`コメント: ${note.title || '(無題)'}`, {
      body: `${comment.author} さん: ${comment.body.length > 80 ? `${comment.body.slice(0, 80)}…` : comment.body}`,
      tag: `note_comment_${comment.id}`,
      icon: '/favicon.ico',
    });
    n.onclick = () => {
      window.focus();
      setNotesInitialId(note.id);
      setIsNotesOpen(true);
      n.close();
    };
  }, []);
  const handleNoteShared = useCallback((note: Note) => {
    // マイメニュー > 通知設定 の「ミコノートの通知」がオフなら出さない
    if (notificationSettingsRef.current.noteAnnounceNotify === false) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const n = new Notification(`共有: ${note.title || '(無題)'}`, {
      body: `${note.owner} さんが、ノートを共有しました。`,
      tag: `note_shared_${note.id}`,
      icon: '/favicon.ico',
    });
    n.onclick = () => {
      window.focus();
      setNotesInitialId(note.id);
      setIsNotesOpen(true);
      n.close();
    };
  }, []);
  /** 共同編集の通知を、同じノートで続けて出さないための記録(ノートのID → 最後に出した時刻) */
  const noteEditedNotifiedAtRef = useRef<Record<string, number>>({});
  const handleNoteEdited = useCallback((note: Note) => {
    // マイメニュー > 通知設定 の「ミコノートの通知」がオフなら出さない
    if (notificationSettingsRef.current.noteAnnounceNotify === false) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    // 同じノートが続けて保存されても、3分に1回まで
    const last = noteEditedNotifiedAtRef.current[note.id] ?? 0;
    if (Date.now() - last < 3 * 60 * 1000) return;
    noteEditedNotifiedAtRef.current[note.id] = Date.now();
    const n = new Notification(`編集: ${note.title || '(無題)'}`, {
      body: `${note.contentUpdatedBy ?? ''} さんが、ノートを編集しました。`,
      tag: `note_edited_${note.id}`,
      icon: '/favicon.ico',
    });
    n.onclick = () => {
      window.focus();
      setNotesInitialId(note.id);
      setIsNotesOpen(true);
      n.close();
    };
  }, []);
  const handleNoteEditRequest = useCallback((note: Note, kind: 'request' | 'approved', from?: string) => {
    // マイメニュー > 通知設定 の「ミコノートの通知」がオフなら出さない
    if (notificationSettingsRef.current.noteAnnounceNotify === false) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const n = new Notification(kind === 'request' ? `共同編集の申請: ${note.title || '(無題)'}` : `共同編集が承認されました: ${note.title || '(無題)'}`, {
      body: kind === 'request' ? `${from ?? ''} さんが、ノートの共同編集を申請しました。` : 'このノートを編集できるようになりました。',
      tag: `note_edit_${kind}_${note.id}_${from ?? ''}`,
      icon: '/favicon.ico',
    });
    n.onclick = () => {
      window.focus();
      setNotesInitialId(note.id);
      setIsNotesOpen(true);
      n.close();
    };
  }, []);
  const notesApi = useNotes({ me: currentUser, users, onAnnounce: handleNoteAnnounce, onComment: handleNoteComment, onShared: handleNoteShared, onEditRequest: handleNoteEditRequest, onEdited: handleNoteEdited });

  // ── ノートリンク(ミコポス・案件の備考・コメントなどに貼った、ノートへのリンク) ──
  /** ノートの一覧を1回は読み込み終えたか */
  const [notesEverLoaded, setNotesEverLoaded] = useState(false);
  const notesLoadSeenRef = useRef(false);
  useEffect(() => {
    if (!currentUser) { notesLoadSeenRef.current = false; setNotesEverLoaded(false); return; }
    if (notesApi.loading) { notesLoadSeenRef.current = true; return; }
    // 読み込みが始まって終わった、またはノートが1件でも届いた / 使えないと分かったら「読み込み済み」
    if (notesLoadSeenRef.current || notesApi.notes.length > 0 || notesApi.unavailable) setNotesEverLoaded(true);
  }, [currentUser, notesApi.loading, notesApi.notes.length, notesApi.unavailable]);
  // 読み込みの合図が来ない場合に備えて、少し待ったら読み込み済みとして扱う
  useEffect(() => {
    if (!currentUser || notesEverLoaded) return;
    const timer = window.setTimeout(() => setNotesEverLoaded(true), 4000);
    return () => window.clearTimeout(timer);
  }, [currentUser, notesEverLoaded]);
  const openNoteById = useCallback((noteId: string) => {
    // 同じノートをもう一度指定しても開き直せるように、いったん外してから入れる
    setNotesInitialId(null);
    window.setTimeout(() => { setNotesInitialId(noteId); setIsNotesOpen(true); }, 0);
  }, []);
  useEffect(() => {
    if (!currentUser) { setNoteLinkApi(null); return; }
    const titles = new Map(notesApi.notes.map(n => [n.id, n.title] as const));
    setNoteLinkApi({
      ready: notesEverLoaded,
      titleOf: id => (titles.has(id) ? titles.get(id) ?? '' : null),
      open: openNoteById,
    });
  }, [currentUser, notesApi.notes, notesEverLoaded, openNoteById]);
  // アドレスに ?note=ID が付いているとき(Mykonos の外に貼ったリンクから来たとき)は、そのノートを開く
  useEffect(() => {
    if (!currentUser || !notesEverLoaded) return;
    const params = new URLSearchParams(window.location.search);
    const noteId = params.get('note');
    if (!noteId) return;
    params.delete('note');
    const rest = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`);
    if (notesApi.notes.some(n => n.id === noteId)) openNoteById(noteId);
    else alert('このノートは見られません(削除されたか、公開範囲に入っていません)。');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, notesEverLoaded]);

  // 重要なアナウンス(未確認)を画面中央に出す。「あとで」を押したら、次に開く(再読み込みする)か、
  // 新しい重要なアナウンスが来るまで出さない
  const [importantDismissedKey, setImportantDismissedKey] = useState('');
  const importantUnread = useMemo(
    () => (notesApi.readsLoaded ? notesApi.unreadAnnouncements.filter(n => n.announceImportant) : []),
    [notesApi.readsLoaded, notesApi.unreadAnnouncements]
  );
  const importantKey = importantUnread.map(n => `${n.id}@${n.announcedAt ?? ''}`).sort().join(',');
  /** ダイアログに並べる未確認のアナウンス(重要 → 期限の近い順) */
  const unreadForDialog = useMemo(
    () => (notesApi.readsLoaded
      ? [...notesApi.unreadAnnouncements].sort((a, b) =>
          (Number(b.announceImportant) - Number(a.announceImportant)) ||
          (a.announceDue ?? '9999').localeCompare(b.announceDue ?? '9999'))
      : []),
    [notesApi.readsLoaded, notesApi.unreadAnnouncements]
  );
  // 重要でないアナウンスは、Mykonos を開いたとき(ログイン時)に1回だけダイアログを出す。
  // 開いたあとに届いた分は、帯と通知で知らせる(作業中に画面をふさがないため)
  const [openDialogDone, setOpenDialogDone] = useState(false);
  const openDialogCheckedRef = useRef(false);
  useEffect(() => {
    if (!notesApi.readsLoaded || openDialogCheckedRef.current) return;
    openDialogCheckedRef.current = true;
    if (notesApi.unreadAnnouncements.length === 0) setOpenDialogDone(true);
  }, [notesApi.readsLoaded, notesApi.unreadAnnouncements]);
  const hasImportantToShow = importantUnread.length > 0 && importantKey !== importantDismissedKey;

  // ── 非稼働日の入れ忘れ ─────────────────────────────────
  // 今月の非稼働日が1日も入っていない、または 28日以降なのに来月の非稼働日が1日も入っていないとき:
  //   ・その日はじめて Mykonos を開いたときに、そのまま設定できる画面を出す(アナウンスの画面より先)
  //   ・自分の案件一覧の、カレンダーのボタンに赤い「!」を付ける(入れるまで付いたまま)
  const scheduleMissing = useMemo(() => {
    const me = currentUser ? users.find(u => u.name === currentUser.name) : undefined;
    if (!me || me.isBot) return null;
    const now = new Date();
    const prefixOf = (dt: Date) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    const days = me.nonWorkingDays || [];
    const current = !days.some(x => x.startsWith(prefixOf(now)));
    const next = now.getDate() >= 28 && !days.some(x => x.startsWith(prefixOf(new Date(now.getFullYear(), now.getMonth() + 1, 1))));
    return current || next ? { current, next } : null;
  }, [currentUser, users]);
  /** 入れ忘れの画面に出している内容(出していないときは null) */
  const [scheduleWarn, setScheduleWarn] = useState<{ current: boolean; next: boolean } | null>(null);
  /** 開いたときの確認が済んだか(済むまでは、アナウンスの画面を待たせる) */
  const [scheduleWarnChecked, setScheduleWarnChecked] = useState(false);
  const scheduleWarnUserRef = useRef<string | null>(null);
  useEffect(() => {
    if (!currentUser) { scheduleWarnUserRef.current = null; setScheduleWarnChecked(false); setScheduleWarn(null); return; }
    if (isLoading || users.length === 0 || scheduleWarnUserRef.current === currentUser.name) return;
    scheduleWarnUserRef.current = currentUser.name;
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const storageKey = `mykonos_schedule_warn_${currentUser.name}`;
    let shownToday = false;
    try { shownToday = localStorage.getItem(storageKey) === todayKey; } catch { /* 覚えられなくても、出すことはできる */ }
    if (scheduleMissing && !shownToday) {
      try { localStorage.setItem(storageKey, todayKey); } catch { /* 同上 */ }
      setScheduleWarn(scheduleMissing);
    }
    setScheduleWarnChecked(true);
  }, [currentUser, isLoading, users, scheduleMissing]);

  // ── 立て込みの確認: 「受付可」のまま、すぐ対応する案件が3件以上たまったら、「一時受付不可」にするかを聞く ──
  //   数えるもの(自分が担当の、今日の、追客中の案件):
  //     ・時間が「至急」「このあとOK」の、留守入電・見込
  //     ・時間が今から90分以内の、留守入電・見込(時刻を過ぎていても、過ぎてから60分以内なら数える)
  const [busyTick, setBusyTick] = useState(0);
  useEffect(() => {
    // 時計が進むと「90分以内」に入る案件が変わるので、1分ごとに数え直す
    const timer = window.setInterval(() => setBusyTick(t => t + 1), 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);
  const busyCalls = useMemo(() => {
    if (!currentUser) return [] as { call: CallRequest; time: string; order: number }[];
    const me = users.find(u => u.name === currentUser.name);
    if (!me || me.availabilityStatus !== '受付可') return [];
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const out: { call: CallRequest; time: string; order: number }[] = [];
    for (const c of calls) {
      if (c.assignee !== currentUser.name || c.status !== '追客中') continue;
      const [date, timeRaw = ''] = (c.dateTime || '').split('T');
      if (date !== todayKey) continue;
      const rank = String(c.rank || '');
      // 見込は、見込C・B・A・S だけ(見込〇留守と LL見込は数えない)
      const isMikomi = ['見込C', '見込B', '見込A', '見込S'].includes(rank);
      const time = timeRaw.replace(/\s/g, '');
      if (time === '至急' || time === 'このあとOK') {
        if (isMikomi || rank === '留守入電') out.push({ call: c, time, order: time === '至急' ? -2 : -1 });
        continue;
      }
      if (!isMikomi && rank !== '留守入電') continue;
      const m = /^(\d{1,2}):(\d{2})/.exec(time);
      if (!m) continue;
      const at = Number(m[1]) * 60 + Number(m[2]);
      if (at >= nowMin - 60 && at <= nowMin + 90) out.push({ call: c, time: `${m[1].padStart(2, '0')}:${m[2]}`, order: at });
    }
    return out.sort((a, b) => a.order - b.order);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calls, users, currentUser, busyTick]);
  const BUSY_THRESHOLD = 3;
  /** いまの時刻(0時からの分)。一覧で、時刻を過ぎた案件を赤くするのに使う */
  const busyNowMin = (() => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); })();
  const [busyPromptOpen, setBusyPromptOpen] = useState(false);
  /** すでに聞いた案件(「受付可のまま」を選んだあとは、新しい案件が加わるまで、もう聞かない) */
  const busyAskedRef = useRef<{ key: string; ids: Set<string> }>({ key: '', ids: new Set() });
  const busyAsked = useCallback(() => {
    const name = currentUser?.name ?? '';
    const now = new Date();
    const key = `${name}|${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    if (busyAskedRef.current.key !== key) {
      let ids: string[] = [];
      try {
        const saved = JSON.parse(localStorage.getItem(`mykonos_busy_asked_${name}`) || 'null');
        if (saved && saved.key === key && Array.isArray(saved.ids)) ids = saved.ids;
      } catch { /* 覚えていなければ、もう一度聞く */ }
      busyAskedRef.current = { key, ids: new Set(ids) };
    }
    return busyAskedRef.current;
  }, [currentUser]);
  const rememberBusyAsked = useCallback(() => {
    const asked = busyAsked();
    busyCalls.forEach(b => asked.ids.add(b.call.id));
    try { localStorage.setItem(`mykonos_busy_asked_${currentUser?.name ?? ''}`, JSON.stringify({ key: asked.key, ids: [...asked.ids] })); } catch { /* 覚えられなくても動く */ }
  }, [busyAsked, busyCalls, currentUser]);
  useEffect(() => {
    if (!currentUser || isLoading) return;
    if (busyCalls.length < BUSY_THRESHOLD) { setBusyPromptOpen(false); return; }
    const asked = busyAsked();
    if (busyCalls.some(b => !asked.ids.has(b.call.id))) setBusyPromptOpen(true);
  }, [busyCalls, currentUser, isLoading, busyAsked]);

  const showAnnounceDialog = (!isNotesOpen || isNotesMinimized) && scheduleWarnChecked && !scheduleWarn && unreadForDialog.length > 0 && (hasImportantToShow || !openDialogDone);
  const closeAnnounceDialog = () => { setImportantDismissedKey(importantKey); setOpenDialogDone(true); };

  // Mykonos を開いたとき、閉じていた間に出た未確認のアナウンスがあれば1回だけ通知する
  const unreadAnnouncementsRef = useRef(notesApi.unreadAnnouncements);
  useEffect(() => { unreadAnnouncementsRef.current = notesApi.unreadAnnouncements; }, [notesApi.unreadAnnouncements]);
  const notesWereLoadingRef = useRef(false);
  const openNotifiedRef = useRef(false);
  useEffect(() => {
    if (notesApi.loading) { notesWereLoadingRef.current = true; return; }
    if (!notesWereLoadingRef.current || openNotifiedRef.current) return;
    openNotifiedRef.current = true;
    // 確認済みの情報が読み込まれるのを少し待ってから数える
    const timer = window.setTimeout(() => {
      const unread = unreadAnnouncementsRef.current;
      if (unread.length === 0) return;
      if (notificationSettingsRef.current.noteAnnounceNotify === false) return;
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      const first = unread[0];
      const n = new Notification(`未確認のアナウンスが ${unread.length} 件あります`, {
        body: unread.slice(0, 3).map(x => `・${x.title || '(無題)'}`).join('\n') + (unread.length > 3 ? '\nほか' : ''),
        tag: 'note_announce_unread_on_open',
        icon: '/favicon.ico',
      });
      n.onclick = () => {
        window.focus();
        setNotesInitialId(first.id);
        setIsNotesOpen(true);
        n.close();
      };
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [notesApi.loading]);

  /** "HH:MM" → "H時MM分" 形式（MM=00 の場合は "H時"）*/
  const formatWorkTime = (hhmm?: string): string => {
    if (!hhmm) return '';
    const [h, m] = hhmm.split(':');
    return m === '00' ? `${parseInt(h)}時` : `${parseInt(h)}時${m}分`;
  };

  const formatRelativeTime = (isoString?: string): string => {
    if (!isoString) return '';
    const date = new Date(isoString);
    const now = new Date();
    const diffSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

    if (diffSeconds < 60) return 'たった今';
    
    const diffMinutes = Math.floor(diffSeconds / 60);
    if (diffMinutes < 60) return `${diffMinutes}分前`;

    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours}時間前`;
    
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const day = date.getDate().toString().padStart(2, '0');
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');

    return `${month}/${day} ${hours}:${minutes}`;
  };

  useEffect(() => {
    // ──────────────────────────────────────────────
    // 初回マウント: Supabase から全データを取得
    // ──────────────────────────────────────────────
    let isMounted = true;

    const loadInitialData = async () => {
      try {
        setIsLoading(true);
        setLoadError(null);

        // 期限切れ案件の削除はバックグラウンドで実行（ローディングをブロックしない）
        deleteExpiredCompletedCalls().catch(cleanupErr => {
          console.warn('期限切れ案件の削除をスキップしました:', cleanupErr);
        });
        // 古い論理削除済みレコードとフィードバックの物理削除（90日以上削除済み・既読済み）
        purgeOldDeletedRecords().catch(() => {});
        purgeOldFeedbackReports().catch(() => {});
        purgeOldCommentReplies().catch(() => {});

        // 表示に必要なデータのみ並列取得
        const [fetchedUsers, fetchedCalls, settings] = await Promise.all([
          fetchUsers(),
          fetchCallRequests(),
          fetchAppSettings(),
        ]);

        if (!isMounted) return;

        setUsers(fetchedUsers);
        setCalls(fetchedCalls);
        if (settings.announcement              !== undefined) setAnnouncement(settings.announcement);
        if (settings.app_version               !== undefined) setAppVersion(settings.app_version);
        if (settings.announcement_expires_at   !== undefined) setAnnouncementExpiresAt(settings.announcement_expires_at);
        if (settings.announcement_priority     !== undefined) setAnnouncementPriority(settings.announcement_priority || 'medium');
        if (settings.work_rules                !== undefined) setWorkRules(settings.work_rules);
        if (settings[DAILY_TARGETS_SETTING]    !== undefined) setDailyTargetsRaw(settings[DAILY_TARGETS_SETTING]);

      } catch (err: any) {
        if (!isMounted) return;
        console.error('初期データの取得に失敗しました:', err);
        setLoadError(err?.message ?? '初期データの取得に失敗しました。');
      } finally {
        if (isMounted) setIsLoading(false);
      }

      // ローディング完了後にバックグラウンドで遅延取得
      // ① プロフィール画像（Base64 / 大きいので後回し）
      fetchUserProfilePictures().then(picMap => {
        if (!isMounted) return;
        setUsers(prev => prev.map(u => ({ ...u, profilePicture: picMap[u.name] ?? u.profilePicture ?? null })));
      }).catch(() => {});
      // ② フィードバック（SA以外には不要）
      fetchFeedbackReports().then(r => { if (isMounted) setFeedbackReports(r); }).catch(() => {});
      // ③ コメントリプライ
      fetchCommentReplies().then(r => { if (isMounted) setCommentReplies(r); }).catch(() => {});
      // ④ コメントリアクション
      fetchCommentReactions().then(r => { if (isMounted) setCommentReactions(r); }).catch(() => {});
    };

    loadInitialData();

    // ──────────────────────────────────────────────
    // ──────────────────────────────────────────────
    // Realtime 購読（全テーブルを1本のチャンネルで購読）
    // ──────────────────────────────────────────────
    const unsubAll = subscribeToAll({
      // ── call_requests ──
      onCallsChange: setCalls,
      onCallUpdate: (updatedCall) => {
        // 回線前確の案件が「前確」→「後確」に変わったら、回線前確の権限を持つメンバー全員に即時通知する
        // (変えた本人の画面は、先に手元の一覧が後確になっているので通知されない)
        const settings = notificationSettingsRef.current;
        const user = currentUserRef.current;
        const before = callsRef.current.find(c => c.id === updatedCall.id);
        if (
          before &&
          isMaekakuToKoukaku(updatedCall.assignee || before.assignee, before.rank, updatedCall.rank) &&
          settings.precheckInstantNotify &&
          user?.isLinePrechecker &&
          typeof Notification !== 'undefined' &&
          Notification.permission === 'granted'
        ) {
          const merged = { ...before, ...updatedCall, customerId: updatedCall.customerId || before.customerId, requester: updatedCall.requester || before.requester };
          new Notification('📞回線後確 対応待ち📞', {
            body: `${updatedCall.rank}の案件があります\n顧客ID: ${merged.customerId}\n依頼者: ${merged.requester}${buildCallDetailLines(merged)}`,
            tag: `precheck_koukaku_${updatedCall.id}_${updatedCall.rank}`,
            icon: '/favicon.ico',
          });
        }
      },
      onCallInsert: (newCall) => {
        const settings = notificationSettingsRef.current;
        const user = currentUserRef.current;

        // 回線前確案件の即時通知
        if (
          settings.precheckInstantNotify &&
          user?.isLinePrechecker &&
          typeof Notification !== 'undefined' && Notification.permission === 'granted' &&
          newCall.assignee === PRECHECKER_ASSIGNEE_NAME
        ) {
          new Notification('💻回線前確 新規追加💻', {
            body: `顧客ID: ${newCall.customerId}\n依頼者: ${newCall.requester}${buildCallDetailLines(newCall)}`,
            tag: `precheck_insert_${newCall.id}`,
            icon: '/favicon.ico',
          });
        }

        // 電気契確案件の即時通知
        if (
          settings.elecInstantNotify &&
          user?.isElecChecker &&
          typeof Notification !== 'undefined' && Notification.permission === 'granted' &&
          newCall.assignee === ELEC_ASSIGNEE_NAME
        ) {
          new Notification('⚡電気契確 新規追加⚡', {
            body: `顧客ID: ${newCall.customerId}\n依頼者: ${newCall.requester}${buildCallDetailLines(newCall)}`,
            tag: `elec_insert_${newCall.id}`,
            icon: '/favicon.ico',
          });
        }

        // 担当案件の即時通知
        if (
          settings.assigneeInstantNotify &&
          user &&
          typeof Notification !== 'undefined' && Notification.permission === 'granted' &&
          newCall.assignee === user.name &&
          newCall.requester !== user.name
        ) {
          new Notification('📢担当案件 新規追加', {
            body: `顧客ID: ${newCall.customerId}\n依頼者: ${newCall.requester}${buildCallDetailLines(newCall)}`,
            tag: `assignee_insert_${newCall.id}`,
            icon: '/favicon.ico',
          });
        }

        // 他メンバーが自分宛に追加した案件を点滅
        if (user && newCall.assignee === user.name && newCall.requester !== user.name) {
          setRecentlyAddedCallId(newCall.id);
          setTimeout(() => setRecentlyAddedCallId(null), 6000);
        }
      },

      // ── users ──
      onUsersChange: setUsers,

      // ── app_settings ──
      onSettingsChange: (settings) => {
        if (settings.announcement              !== undefined) setAnnouncement(settings.announcement);
        if (settings.app_version               !== undefined) setAppVersion(settings.app_version);
        if (settings.announcement_expires_at   !== undefined) setAnnouncementExpiresAt(settings.announcement_expires_at);
        if (settings.announcement_priority     !== undefined) setAnnouncementPriority(settings.announcement_priority || 'medium');
        if (settings.work_rules                !== undefined) setWorkRules(settings.work_rules);
        if (settings[DAILY_TARGETS_SETTING]    !== undefined) setDailyTargetsRaw(settings[DAILY_TARGETS_SETTING]);
      },

      // ── feedback_reports ──
      onFeedbackChange: setFeedbackReports,

      // ── comment_replies ──
      onRepliesChange: (r) => { if (isMounted) setCommentReplies(r); },

      // ── comment_reactions ──
      onReactionsChange: (r) => { if (isMounted) setCommentReactions(r); },
    });

    // ──────────────────────────────────────────────
    // フォールバックポーリング（60秒）
    // Realtimeが切断・未接続の場合でもデータを同期する保険
    // ──────────────────────────────────────────────
    const pollInterval = setInterval(async () => {
      if (!isMounted) return;
      try {
        const [latestCalls, latestUsers] = await Promise.all([
          fetchCallRequests(),
          fetchUsers(),
        ]);
        if (!isMounted) return;
        setCalls(latestCalls);
        setUsers(prev => {
          // profile_picture は遅延ロード済みの値を保持する
          const picMap = new Map(prev.map(u => [u.name, u.profilePicture ?? null]));
          return latestUsers.map(u => ({ ...u, profilePicture: picMap.get(u.name) ?? null }));
        });
      } catch {
        // ポーリング失敗は無視（Realtimeが生きていれば問題なし）
      }
    }, 60000); // 60秒ごと

    return () => {
      isMounted = false;
      unsubAll();
      clearInterval(pollInterval);
    };
  }, []);

  // currentUser はセッション管理のため localStorage に保存
  useEffect(() => {
    if (currentUser) {
      const { isLoggedInAsAdmin, ...userToSave } = currentUser;
      localStorage.setItem('mykonosUser', JSON.stringify(userToSave));
    } else {
      localStorage.removeItem('mykonosUser');
    }
  }, [currentUser]);

  useEffect(() => {
    localStorage.setItem('mykonosLastViewedTimestamps', JSON.stringify(lastViewedTimestamps));
  }, [lastViewedTimestamps]);

  useEffect(() => {
    localStorage.setItem('mykonosNotificationsEnabled', JSON.stringify(notificationsEnabled));
  }, [notificationsEnabled]);

  useEffect(() => {
    localStorage.setItem('mykonosNotificationSettings', JSON.stringify(notificationSettings));
    // callNotifyEnabled / precheckInstantNotify / assigneeInstantNotify のいずれかが ON なら notificationsEnabled も ON に同期
    const anyEnabled = notificationSettings.callNotifyEnabled || notificationSettings.precheckInstantNotify || notificationSettings.assigneeInstantNotify || notificationSettings.elecInstantNotify;
    if (anyEnabled && !notificationsEnabled) setNotificationsEnabled(true);
    if (!anyEnabled && notificationsEnabled) setNotificationsEnabled(false);
  }, [notificationSettings]);

  useEffect(() => {
    // 重複チェック：同一 assignee 内で同一顧客IDが複数ある場合のみ重複とする
    // ・回線前確案件・電気契確案件と通常案件は別グループ
    // ・全体タスクのように異なる assignee に同じ顧客IDを振っても重複扱いしない
    // ・assignee ごとに (assignee + customerId) の組み合わせをカウント
    const normalAssigneeIds   = new Map<string, Set<string>>(); // customerId → assignee Set
    const precheckAssigneeIds = new Map<string, Set<string>>();

    calls.forEach(call => {
      if (call.status === '完了') return;
      const trimmedId = call.customerId.trim().toLowerCase();
      if (!trimmedId) return;
      // 回線前確・電気契確は専用グループで管理（通常グループに混入させない）
      if (call.assignee === PRECHECKER_ASSIGNEE_NAME || call.assignee === ELEC_ASSIGNEE_NAME) {
        if (!precheckAssigneeIds.has(trimmedId)) precheckAssigneeIds.set(trimmedId, new Set());
        precheckAssigneeIds.get(trimmedId)!.add(call.assignee + ':' + call.id); // 同一案件重複防止
      } else {
        if (!normalAssigneeIds.has(trimmedId)) normalAssigneeIds.set(trimmedId, new Set());
        // 同一 assignee 内での重複チェック用に assignee を key として件数管理
        const key = call.assignee + '::' + trimmedId;
        normalAssigneeIds.get(trimmedId)!.add(key);
      }
    });

    // 通常案件：同一 assignee で同一 customerId が2件以上ある場合を重複とする
    // ※ 回線前確・電気契確は除外（それぞれ独立した重複グループで管理）
    const normalCountPerAssignee = new Map<string, number>(); // "assignee::customerId" → count
    calls.forEach(call => {
      if (call.status === '完了') return;
      if (call.assignee === PRECHECKER_ASSIGNEE_NAME) return;
      if (call.assignee === ELEC_ASSIGNEE_NAME) return; // 電気契確案件は通常重複から除外
      const trimmedId = call.customerId.trim().toLowerCase();
      if (!trimmedId) return;
      const key = call.assignee + '::' + trimmedId;
      normalCountPerAssignee.set(key, (normalCountPerAssignee.get(key) || 0) + 1);
    });

    // 回線前確・電気契確：それぞれのタブの中で、同一 customerId が2件以上ある場合を重複とする
    // ・回線前確と電気契確にまたがって同じIDがあっても、重複にしない(タブごとに別々に数える)
    // ・キーは "担当(回線前確 / 電気契確)::customerId"
    const precheckCounts = new Map<string, number>();
    calls.forEach(call => {
      if (call.status === '完了') return;
      if (call.assignee !== PRECHECKER_ASSIGNEE_NAME && call.assignee !== ELEC_ASSIGNEE_NAME) return;
      const trimmedId = call.customerId.trim().toLowerCase();
      if (!trimmedId) return;
      const key = call.assignee + '::' + trimmedId;
      precheckCounts.set(key, (precheckCounts.get(key) || 0) + 1);
    });

    const normalDups   = new Set<string>();
    const precheckDups = new Set<string>();

    for (const [key, count] of normalCountPerAssignee.entries()) {
      if (count > 1) {
        // key = "assignee::customerId" → customerId だけ取り出す
        const customerId = key.split('::').slice(1).join('::');
        normalDups.add(customerId);
      }
    }

    // 別メンバー間の重複：同一 customerId が2人以上の通常メンバーに存在する場合も重複とする
    // ・回線前確・電気契確との重複は対象外（上のグループ分けで既に除外済み）
    // ・一括の全体タスク（listType が空）は同じIDを複数メンバーに振る仕様のため対象外
    const normalAssigneesPerId = new Map<string, Set<string>>(); // customerId → assignee Set
    calls.forEach(call => {
      if (call.status === '完了') return;
      if (call.assignee === PRECHECKER_ASSIGNEE_NAME || call.assignee === ELEC_ASSIGNEE_NAME) return;
      if (!call.listType) return;
      const trimmedId = call.customerId.trim().toLowerCase();
      if (!trimmedId) return;
      if (!normalAssigneesPerId.has(trimmedId)) normalAssigneesPerId.set(trimmedId, new Set());
      normalAssigneesPerId.get(trimmedId)!.add(call.assignee);
    });
    for (const [id, assignees] of normalAssigneesPerId.entries()) {
      if (assignees.size > 1) normalDups.add(id);
    }
    for (const [id, count] of precheckCounts.entries()) {
      if (count > 1) precheckDups.add(id);
    }
    setNormalDuplicateIds(normalDups);
    setPrecheckDuplicateIds(precheckDups);
  }, [calls]);

  useEffect(() => {
    const track = announcementTrackRef.current;
    if (!track) return;

    if (!announcement) {
      setMarqueeRepeat(4);
      return;
    }

    // 1フレーム待ってから span の実幅を計測
    const raf = requestAnimationFrame(() => {
      const span = track.querySelector<HTMLSpanElement>('[data-marquee-item]');
      const spanWidth = span ? span.getBoundingClientRect().width : announcement.length * 14 + 96;
      const viewportWidth = window.innerWidth;

      // スパンを「画面幅の3倍以上」並べる → シームレスに見える十分な量
      const count = Math.max(3, Math.ceil((viewportWidth * 3) / spanWidth));
      setMarqueeRepeat(count);

      // duration = spanWidth / 速度（px/s）→ 1個分のテキストが通過する時間
      // これをアニメの1周期にすることで速度が一定になる
      const PX_PER_SEC = 80; // ← この数値で速さを調整（大きいほど速い）
      const duration = Math.max(4, spanWidth / PX_PER_SEC);

      // --marquee-duration をCSS変数でセット（CSSアニメが参照する）
      track.style.setProperty('--marquee-duration', `${duration}s`);
      track.style.setProperty('--marquee-span-width', `${spanWidth}px`);
    });

    return () => cancelAnimationFrame(raf);
  }, [announcement, currentUser?.name, announcementPriority]);

  // ── 周知事項の期限到来チェック ──────────────────────────────────
  // announcementExpiresAt が設定されていれば、期限到来時に自動リセット
  useEffect(() => {
    if (!announcementExpiresAt || !announcement) return;

    const expiresMs = new Date(announcementExpiresAt).getTime();
    if (isNaN(expiresMs)) return;

    const msUntilExpiry = expiresMs - Date.now();

    if (msUntilExpiry <= 0) {
      // 既に期限切れなら即リセット
      handleSetAnnouncement('');
      handleSetAnnouncementExpiresAt('');
      return;
    }

    const timer = setTimeout(async () => {
      await handleSetAnnouncement('');
      await handleSetAnnouncementExpiresAt('');
    }, msUntilExpiry);

    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [announcementExpiresAt, announcement]);

  // 期限切れ案件の削除は初回ロード時に apiService 側で実行済み
  // （削除後の最新データが setCalls でセットされるため、ここは不要）

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      // 押した瞬間に画面から消えた物(例: ミコポスのメンション候補)は、「外側を押した」と数えない
      // (消えたあとだと、どの枠の中にあったか分からず、開いている画面まで閉じてしまうため)
      if (!(event.target as Node | null)?.isConnected) return;
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setIsSearchFocused(false);
      }
      if (
        commentPopupRef.current && !commentPopupRef.current.contains(event.target as Node) &&
        commentButtonRef.current && !commentButtonRef.current.contains(event.target as Node)
      ) {
        setIsCommentPopupOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);
  
  // ── 起動時・users更新時：非稼働日とステータスの整合性チェック ──
  // 起動時（初回ロード完了後）に稼働ステータスを自動補正する（1回のみ）
  // ・今日が非稼働日 かつ ステータスが非稼働でない → 非稼働に修正
  // ・今日が稼働日  かつ ステータスが非稼働       → 受付可に戻す（0時跨ぎ後の戻し漏れを補正）
  useEffect(() => {
    if (!currentUser || users.length === 0 || isLoading) return;
    if (statusCheckedRef.current) return; // 2回目以降はスキップ
    statusCheckedRef.current = true;

    const today = new Date();
    const localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60000);
    const todayStr = localDate.toISOString().split('T')[0];

    users.forEach(user => {
      const isNonWorkingDay = (user.nonWorkingDays || []).includes(todayStr);

      // 今日が非稼働日なのにステータスが非稼働でない → 非稼働に修正
      if (isNonWorkingDay && user.availabilityStatus !== '非稼働') {
        if (user.name === currentUser.name || currentUser.isAdmin) {
          handleUpdateUserStatus(user.name, '非稼働');
        }
      }

      // 今日が稼働日なのにステータスが非稼働 → 受付可に戻す
      // （前日が非稼働で0時跨ぎ後に戻し損ねたケースを補正）
      if (!isNonWorkingDay && user.availabilityStatus === '非稼働') {
        if (user.name === currentUser.name || currentUser.isAdmin) {
          handleUpdateUserStatus(user.name, '受付可');
        }
      }
      // 当日受付不可：statusRevertAt（翌日JST0:00）が過去なら日付をまたいだと判断し受付可に戻す
      if (!isNonWorkingDay && user.availabilityStatus === '当日受付不可') {
        const revertAt = user.statusRevertAt ? new Date(user.statusRevertAt).getTime() : null;
        if (revertAt !== null && revertAt <= Date.now()) {
          if (user.name === currentUser.name || currentUser.isAdmin) {
            handleUpdateUserStatus(user.name, '受付可');
          }
        }
      }
    });
  }, [currentUser, users, isLoading]);

  // ── 一時受付不可の90分後自動復帰 ──────────────────────────────
  useEffect(() => {
    // 一時受付不可のユーザーで statusRevertAt が設定されているものをチェック
    const timers: ReturnType<typeof setTimeout>[] = [];
    users.forEach(u => {
      if (u.availabilityStatus === '一時受付不可' && u.statusRevertAt) {
        const revertMs = new Date(u.statusRevertAt).getTime() - Date.now();
        if (revertMs > 0) {
          const timer = setTimeout(async () => {
            try {
              await updateUserAvailabilityStatusWithRevert(u.name, '受付可');
              setUsers(prev =>
                prev.map(p => p.name === u.name ? { ...p, availabilityStatus: '受付可', statusRevertAt: null } : p)
              );
            } catch (e) {
              console.error('自動復帰に失敗しました:', e);
            }
          }, revertMs);
          timers.push(timer);
        } else {
          // すでに時間を過ぎていたら即時復帰
          updateUserAvailabilityStatusWithRevert(u.name, '受付可').then(() => {
            setUsers(prev =>
              prev.map(p => p.name === u.name ? { ...p, availabilityStatus: '受付可', statusRevertAt: null } : p)
            );
          }).catch(e => console.error('自動復帰に失敗しました:', e));
        }
      }
    });
    return () => timers.forEach(clearTimeout);
  }, [users.map(u => `${u.name}:${u.statusRevertAt}`).join(',')]);

  // ── 毎日0時（JST）に自動ログアウト ──────────────────────────
  useEffect(() => {
    if (!currentUser) return;

    const scheduleLogout = () => {
      const now = new Date();
      // JSTの翌日0時を計算
      const jstNow = new Date(now.getTime() + 9 * 60 * 60 * 1000);
      const jstMidnight = new Date(
        Date.UTC(
          jstNow.getUTCFullYear(),
          jstNow.getUTCMonth(),
          jstNow.getUTCDate() + 1,
          0, 0, 0, 0
        ) - 9 * 60 * 60 * 1000 // JSTをUTCに戻す
      );
      const msUntilMidnight = jstMidnight.getTime() - now.getTime();

      return setTimeout(() => {
        localStorage.removeItem('mykonosUser');
        setCurrentUser(null);
      }, msUntilMidnight);
    };

    const timer = scheduleLogout();
    return () => clearTimeout(timer);
  }, [currentUser]);

  // ── 毎日0時（JST）に非稼働日チェックして自動ステータス更新 ──
  // 「自動ログアウト」より先にステータスをDBへ書き込む（ログアウト後はAPIを呼べないため1秒前に実行）
  useEffect(() => {
    if (!currentUser) return;

    const calcMsUntilMidnight = () => {
      const now = new Date();
      const jstNow = new Date(now.getTime() + 9 * 60 * 60 * 1000);
      const jstMidnight = new Date(
        Date.UTC(
          jstNow.getUTCFullYear(),
          jstNow.getUTCMonth(),
          jstNow.getUTCDate() + 1,
          0, 0, 0, 0
        ) - 9 * 60 * 60 * 1000
      );
      return jstMidnight.getTime() - now.getTime();
    };

    // 1秒前に実行（自動ログアウトが0秒なのでその前に確実に書き込む）
    const msUntilCheck = Math.max(0, calcMsUntilMidnight() - 1000);

    const timer = setTimeout(async () => {
      // 「翌日」の日付文字列を取得
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const tomorrowLocal = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60000);
      const tomorrowStr = tomorrowLocal.toISOString().split('T')[0];

      // usersRef で最新の users を参照（deps に users を入れるとタイマーが毎回リセットされるため）
      const user = usersRef.current.find(u => u.name === currentUser.name);
      if (!user) return;

      const isTomorrowNonWorking = (user.nonWorkingDays || []).includes(tomorrowStr);
      const isTodayNonWorking    = (() => {
        const now = new Date();
        const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
        const todayStr = local.toISOString().split('T')[0];
        return (user.nonWorkingDays || []).includes(todayStr);
      })();

      if (isTomorrowNonWorking && user.availabilityStatus !== '非稼働') {
        // 翌日（0時を過ぎると「今日」になる）が非稼働日 → 非稼働に変更
        try {
          await updateUserAvailabilityStatusWithRevert(currentUser.name, '非稼働');
        } catch (e) {
          console.error('0時 非稼働自動更新に失敗:', e);
        }
      } else if (!isTomorrowNonWorking && isTodayNonWorking && user.availabilityStatus === '非稼働') {
        // 今日が非稼働日だったが翌日は稼働日 → 受付可に戻す
        try {
          await updateUserAvailabilityStatusWithRevert(currentUser.name, '受付可');
        } catch (e) {
          console.error('0時 受付可自動復帰に失敗:', e);
        }
      } else if (!isTomorrowNonWorking && user.availabilityStatus === '当日受付不可') {
        // 当日受付不可は当日限り → 翌日が稼働日なら受付可に戻す
        try {
          await updateUserAvailabilityStatusWithRevert(currentUser.name, '受付可');
        } catch (e) {
          console.error('0時 当日受付不可→受付可 自動復帰に失敗:', e);
        }
      }
    }, msUntilCheck);

    return () => clearTimeout(timer);
  }, [currentUser]); // usersRef経由で最新値を参照するためusersはdepsに不要

  // ── 退勤時刻での自動「当日受付不可」切り替えタイマー ──────────────
  useEffect(() => {
    if (!currentUser) return;

    const scheduleAutoUnavailable = () => {
      const user = usersRef.current.find(u => u.name === currentUser.name);
      if (!user || user.autoUnavailableOffset == null) return null;

      const workEnd = user.workEnd ?? '20:00';
      const [endH, endM] = workEnd.split(':').map(Number);
      const offsetMins = user.autoUnavailableOffset;

      // 切り替え時刻 = 退勤時刻 - オフセット分
      const triggerH = endH;
      const triggerM = endM - offsetMins;
      const triggerTotalMins = triggerH * 60 + triggerM;

      const now = new Date();
      const todayStr = (() => {
        const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
        return local.toISOString().split('T')[0];
      })();

      // 今日が非稼働日なら設定しない
      if ((user.nonWorkingDays || []).includes(todayStr)) return null;
      // 既に当日受付不可 or 非稼働なら設定しない
      if (user.availabilityStatus === '当日受付不可' || user.availabilityStatus === '非稼働') return null;

      const nowMins = now.getHours() * 60 + now.getMinutes();
      const msUntilTrigger = (triggerTotalMins - nowMins) * 60 * 1000 - now.getSeconds() * 1000 - now.getMilliseconds();

      if (msUntilTrigger <= 0) return null; // 既に過ぎている

      return setTimeout(async () => {
        const latestUser = usersRef.current.find(u => u.name === currentUser.name);
        if (!latestUser) return;
        // 再チェック：非稼働日・既に受付不可でないか
        const todayStrCheck = (() => {
          const n = new Date();
          const local = new Date(n.getTime() - n.getTimezoneOffset() * 60000);
          return local.toISOString().split('T')[0];
        })();
        if ((latestUser.nonWorkingDays || []).includes(todayStrCheck)) return;
        if (latestUser.availabilityStatus === '当日受付不可' || latestUser.availabilityStatus === '非稼働') return;
        try {
          await updateUserAvailabilityStatusWithRevert(currentUser.name, '当日受付不可');
          setUsers(prev => prev.map(u => {
            if (u.name !== currentUser.name) return u;
            const nowInner = new Date();
            const jstNow = new Date(nowInner.getTime() + 9 * 60 * 60 * 1000);
            const jstMidnight = new Date(
              Date.UTC(jstNow.getUTCFullYear(), jstNow.getUTCMonth(), jstNow.getUTCDate() + 1, 0, 0, 0, 0)
              - 9 * 60 * 60 * 1000
            );
            return { ...u, availabilityStatus: '当日受付不可', statusRevertAt: jstMidnight.toISOString() };
          }));
        } catch (e) {
          console.error('自動当日受付不可の設定に失敗:', e);
        }
      }, msUntilTrigger);
    };

    const timer = scheduleAutoUnavailable();
    return () => { if (timer) clearTimeout(timer); };
  // workEnd/autoUnavailableOffset/availabilityStatus が変わったら再スケジュール
  }, [currentUser, users.map(u => `${u.name}:${u.workEnd}:${u.autoUnavailableOffset}:${u.availabilityStatus}`).join(',')]);

  // ── 毎朝9時：回線前確・電気契確の「昨日以前+待機中」案件を当日待機中に自動更新 ──
  useEffect(() => {
    if (!calls.length) return;

    const runDailyReset = async () => {
      const now = new Date();
      const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
      const todayStr = localNow.toISOString().split('T')[0];

      // 対象: 回線前確 or 電気契確、追客中、日付が昨日以前、時刻が待機中
      // ※ 必ず「いまの一覧」(callsRef)から選ぶ。この処理は画面を開いたときに1回だけ仕掛けるので、
      //   そのときの一覧(calls)を使うと、翌朝には前日の古い情報になっていて、
      //   あとから日時を設定した案件まで「待機中」に書き戻してしまう。
      const targets = callsRef.current.filter(call => {
        if (call.status !== '追客中') return false;
        if (call.assignee !== PRECHECKER_ASSIGNEE_NAME && call.assignee !== ELEC_ASSIGNEE_NAME) return false;
        const [datePart, timePart] = call.dateTime.split('T');
        if (timePart !== '待機中') return false;
        if (!datePart || datePart >= todayStr) return false; // 当日・未来はスキップ
        return true;
      });

      // データベース上でも、いまも同じ「昨日以前+待機中」のままの案件だけを書き換える
      const updated = new Map<string, string>(); // id → 書き換える前の日時
      for (const call of targets) {
        try {
          if (await apiRolloverWaitingCall(call.id, call.dateTime, `${todayStr}T待機中`)) updated.set(call.id, call.dateTime);
        } catch {
          // 個別失敗は無視して続行
        }
      }

      if (updated.size > 0) {
        // ローカル状態も即時反映(そのあいだに日時が変わっていた案件には触らない)
        setCalls(prev => prev.map(c => (
          updated.get(c.id) === c.dateTime ? { ...c, dateTime: `${todayStr}T待機中` } : c
        )));
      }
    };

    // 本日9時を既に過ぎている場合（＝アプリを開いた時点で未実行の可能性がある）は即時実行。
    // runDailyReset は当日日付未満の待機中案件のみを対象にする冪等な処理なので、
    // 同日中に複数回・複数タブから実行されても安全（既に当日化済みの案件は対象外になる）。
    const now0 = new Date();
    const today9am = new Date(now0);
    today9am.setHours(9, 0, 0, 0);
    if (now0 >= today9am) {
      runDailyReset();
    }

    // 次の午前9時までのミリ秒を計算
    const msUntilNext9am = (() => {
      const now = new Date();
      const next9am = new Date(now);
      next9am.setHours(9, 0, 0, 0);
      if (now >= next9am) next9am.setDate(next9am.getDate() + 1); // 今日の9時を過ぎていれば翌日
      return next9am.getTime() - now.getTime();
    })();

    // 9時ちょうどに1回実行 → 以降24時間ごとに繰り返す
    let intervalId: ReturnType<typeof setInterval> | undefined;
    const timeoutId = setTimeout(() => {
      runDailyReset();
      intervalId = setInterval(runDailyReset, 24 * 60 * 60 * 1000);
    }, msUntilNext9am);

    return () => { clearTimeout(timeoutId); if (intervalId) clearInterval(intervalId); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!calls.length]); // calls がロードされたら1回だけセットアップ

  // ── 架電時間通知（タイミング別）──────────────────────────────
  useEffect(() => {
    if (!currentUser || typeof Notification === 'undefined' || Notification.permission !== 'granted') {
      return;
    }

    const hasNormalNotify  = notificationSettings.callNotifyEnabled;
    const hasPrecheckNotify = (notificationSettings.precheckCallNotifyTimings ?? []).length > 0 && currentUser.isLinePrechecker;
    const hasElecNotify = (notificationSettings.elecCallNotifyTimings ?? []).length > 0 && !!currentUser.isElecChecker;

    if (!hasNormalNotify && !hasPrecheckNotify && !hasElecNotify) {
      return;
    }

    /** タイミング設定を「何秒前」に変換 */
    const timingToSeconds = (t: NotifyTiming): number => {
      switch (t) {
        case 'exact': return 0;
        case '5min':  return 5 * 60;
        case '10min': return 10 * 60;
        case '15min': return 15 * 60;
        case '30min': return 30 * 60;
      }
    };

    const timingToLabel = (t: NotifyTiming): string => {
      switch (t) {
        case 'exact': return 'ちょうど';
        case '5min':  return '5分前';
        case '10min': return '10分前';
        case '15min': return '15分前';
        case '30min': return '30分前';
      }
    };

    const checkCalls = () => {
      const now = new Date();

      // ── 通常担当案件（自分の案件）──
      if (hasNormalNotify) {
        const myCalls = calls.filter(
          call => call.assignee === currentUser.name && call.status === '追客中'
        );

        myCalls.forEach(call => {
          try {
            const [, timePart] = call.dateTime.split('T');
            if (!timePart || ['至急', 'このあとOK', '順次', '時設なし', '入電待ち', '待機中'].includes(timePart)) {
              return;
            }

            const callDateTime = new Date(call.dateTime);

            notificationSettings.callNotifyTimings.forEach(timing => {
              const offsetSec = timingToSeconds(timing);
              const notifyAt = callDateTime.getTime() - offsetSec * 1000;
              const diff = now.getTime() - notifyAt;

              if (diff >= 0 && diff < 30000) {
                const sessionKey = `notified_${call.id}_${timing}`;
                if (!sessionStorage.getItem(sessionKey)) {
                  const label = timingToLabel(timing);
                  new Notification('🚨担当案件 架電時間のお知らせ', {
                    body: `顧客ID: ${call.customerId}  [${label}]\n予定時間: ${timePart}${buildCallDetailLines(call)}`,
                    tag: `${call.id}_${timing}`,
                    icon: '/favicon.ico',
                  });
                  sessionStorage.setItem(sessionKey, 'true');
                }
              }
            });
          } catch {
            // invalid date などを無視
          }
        });
      }

      // ── 回線前確案件（precheckCallNotifyTimings）──
      if (hasPrecheckNotify) {
        const precheckTimings = notificationSettings.precheckCallNotifyTimings ?? ['exact'];
        const precheckCalls = calls.filter(
          call => call.assignee === PRECHECKER_ASSIGNEE_NAME && call.status === '追客中'
        );

        precheckCalls.forEach(call => {
          try {
            const [, timePart] = call.dateTime.split('T');
            if (!timePart || ['至急', 'このあとOK', '順次', '時設なし', '入電待ち', '待機中'].includes(timePart)) {
              return;
            }

            const callDateTime = new Date(call.dateTime);

            precheckTimings.forEach(timing => {
              const offsetSec = timingToSeconds(timing);
              const notifyAt = callDateTime.getTime() - offsetSec * 1000;
              const diff = now.getTime() - notifyAt;

              if (diff >= 0 && diff < 30000) {
                const sessionKey = `notified_precheck_${call.id}_${timing}`;
                if (!sessionStorage.getItem(sessionKey)) {
                  const label = timingToLabel(timing);
                  new Notification('🤖回線前確 架電時間のお知らせ🤖', {
                    body: `顧客ID: ${call.customerId}  [${label}]\n予定時間: ${timePart}${buildCallDetailLines(call)}`,
                    tag: `precheck_${call.id}_${timing}`,
                    icon: '/favicon.ico',
                  });
                  sessionStorage.setItem(sessionKey, 'true');
                }
              }
            });
          } catch {
            // invalid date などを無視
          }
        });
      }

      // ── 電気契確案件（elecCallNotifyTimings）──
      if (hasElecNotify) {
        const elecTimings = notificationSettings.elecCallNotifyTimings ?? ['exact'];
        const elecCalls = calls.filter(
          call => call.assignee === ELEC_ASSIGNEE_NAME && call.status === '追客中'
        );

        elecCalls.forEach(call => {
          try {
            const [, timePart] = call.dateTime.split('T');
            if (!timePart || ['至急', 'このあとOK', '順次', '時設なし', '入電待ち', '待機中'].includes(timePart)) {
              return;
            }

            const callDateTime = new Date(call.dateTime);

            elecTimings.forEach(timing => {
              const offsetSec = timingToSeconds(timing);
              const notifyAt = callDateTime.getTime() - offsetSec * 1000;
              const diff = now.getTime() - notifyAt;

              if (diff >= 0 && diff < 30000) {
                const sessionKey = `notified_elec_${call.id}_${timing}`;
                if (!sessionStorage.getItem(sessionKey)) {
                  const label = timingToLabel(timing);
                  new Notification('💡電気契確 架電時間のお知らせ💡', {
                    body: `顧客ID: ${call.customerId}  [${label}]\n予定時間: ${timePart}${buildCallDetailLines(call)}`,
                    tag: `elec_${call.id}_${timing}`,
                    icon: '/favicon.ico',
                  });
                  sessionStorage.setItem(sessionKey, 'true');
                }
              }
            });
          } catch {
            // invalid date などを無視
          }
        });
      }
    };

    // 即時1回チェック + 30秒ごとに定期チェック
    checkCalls();
    const intervalId = setInterval(checkCalls, 30000);

    return () => clearInterval(intervalId);
  }, [notificationSettings, calls, currentUser]);

  const [searchSuggestIndex, setSearchSuggestIndex] = useState(-1);

  /** 検索窓からノートを探すための下ごしらえ(自分が見られるノートの、題名・本文の文字) */
  const noteSearchIndex = useMemo(() => notesApi.notes.map(note => ({
    note,
    title: (note.title || '').toLowerCase(),
    text: (note.body || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim(),
  })), [notesApi.notes]);
  /** 検索語に当たるノート(題名 → 本文 の順。それぞれ新しい順)。本文は2文字以上のときだけ探す */
  const findNoteResults = useCallback((query: string, max: number): SearchResultItem[] => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const hits: { item: SearchResultItem; rank: number; at: string }[] = [];
    for (const e of noteSearchIndex) {
      let hit: 'title' | 'tag' | 'body' | null = null;
      let snippet: string | undefined;
      if (e.title.includes(q)) hit = 'title';
      else if (q.length >= 2) {
        const i = e.text.toLowerCase().indexOf(q);
        if (i >= 0) {
          hit = 'body';
          const start = Math.max(0, i - 10);
          snippet = `${start > 0 ? '…' : ''}${e.text.slice(start, i + q.length + 24)}${i + q.length + 24 < e.text.length ? '…' : ''}`;
        }
      }
      if (!hit) continue;
      hits.push({ item: { type: 'note', value: e.note.title || '(無題)', note: e.note, noteHit: hit, noteSnippet: snippet }, rank: hit === 'title' ? 0 : hit === 'tag' ? 1 : 2, at: e.note.updatedAt || '' });
    }
    hits.sort((a, b) => a.rank - b.rank || b.at.localeCompare(a.at));
    return hits.slice(0, max).map(h => h.item);
  }, [noteSearchIndex]);

  useEffect(() => {
    setSearchSuggestIndex(-1);
    // 文字を打ち直したあとに、前の文字での検索結果が遅れて届いても、候補に混ぜない
    let stale = false;
    if (searchQuery.trim().length >= 1) {
      const trimmedQuery = searchQuery.trim().toLowerCase();
      
      const matchedCalls = calls.filter(call => call.customerId.toLowerCase().includes(trimmedQuery));
      const uniqueCustomerIds = [...new Set<string>(matchedCalls.map(call => call.customerId))];
      const customerResults: SearchResultItem[] = uniqueCustomerIds.map(customerId => {
        const relatedCalls = matchedCalls.filter(c => c.customerId === customerId);
        const activeCalls = relatedCalls.filter(c => c.status === '追客中');
        const completedCalls = relatedCalls.filter(c => c.status === '完了');
        // 追客中があれば代表、なければ完了を代表に
        const call = activeCalls[0] ?? relatedCalls[0];
        const allCompleted = activeCalls.length === 0 && completedCalls.length > 0;
        return { type: 'customer', value: customerId, call, _count: relatedCalls.length, _assignee: call?.assignee, _activeCount: activeCalls.length, _completedCount: completedCalls.length, _allCompleted: allCompleted } as SearchResultItem & { _count: number; _assignee: string; _activeCount: number; _completedCount: number; _allCompleted: boolean };
      });

      // 申込番号でヒットした案件(顧客IDでは当たっていないものだけ。申込番号ごとに1行)
      const appMatchedCalls = calls.filter(call => {
        const app = (call.applicationNumber ?? '').trim().toLowerCase();
        return app !== '' && app.includes(trimmedQuery) && !call.customerId.toLowerCase().includes(trimmedQuery);
      });
      const uniqueAppNumbers = [...new Set<string>(appMatchedCalls.map(call => (call.applicationNumber ?? '').trim()))];
      const appResults: SearchResultItem[] = uniqueAppNumbers.map(appNumber => {
        const relatedCalls = appMatchedCalls.filter(c => (c.applicationNumber ?? '').trim() === appNumber);
        const activeCalls = relatedCalls.filter(c => c.status === '追客中');
        const completedCalls = relatedCalls.filter(c => c.status === '完了');
        const call = activeCalls[0] ?? relatedCalls[0];
        const allCompleted = activeCalls.length === 0 && completedCalls.length > 0;
        return { type: 'customer', value: call.customerId, call, appNumber, _count: relatedCalls.length, _assignee: call?.assignee, _activeCount: activeCalls.length, _completedCount: completedCalls.length, _allCompleted: allCompleted } as SearchResultItem & { _count: number; _assignee: string; _activeCount: number; _completedCount: number; _allCompleted: boolean };
      });

      // カタカナ→ひらがな / ひらがな→カタカナ 変換ヘルパー
      const toHiragana = (str: string) => str.replace(/[\u30A1-\u30F6]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
      const toKatakana = (str: string) => str.replace(/[\u3041-\u3096]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0x60));
      const queryHira = toHiragana(trimmedQuery);
      const queryKata = toKatakana(trimmedQuery);
      // スペース除去クエリ（「山田太郎」→「やまだたろう」のようなスペースなし入力に対応）
      const queryNoSpace = trimmedQuery.replace(/\s+/g, '');
      const queryHiraNoSpace = queryHira.replace(/\s+/g, '');
      const queryKataNoSpace = queryKata.replace(/\s+/g, '');

      const userResults: SearchResultItem[] = users
        .filter(user => {
          // 名前：通常の部分一致 + スペース除去での部分一致
          const nameNorm = user.name.toLowerCase();
          const nameNoSpace = nameNorm.replace(/\s+/g, '');
          const nameMatch = nameNorm.includes(trimmedQuery) || nameNoSpace.includes(queryNoSpace);
          // フリガナ：ひらがな・カタカナ両方でスペース除去も含めて一致
          const furiHira = toHiragana((user.furigana || '').replace(/\s+/g, ''));
          const furiKata = toKatakana((user.furigana || '').replace(/\s+/g, ''));
          const furiganaMatch = furiHira.includes(queryHiraNoSpace) || furiKata.includes(queryKataNoSpace);
          return nameMatch || furiganaMatch;
        })
        .map(user => {
          const userCallCount = calls.filter(c => c.assignee === user.name && c.status === '追客中').length;
          return { type: 'user', value: user.name, user, _count: userCallCount } as SearchResultItem & { _count: number };
        });

      // 前の日までに完了した案件(一覧から外れて「完了・削除済み」として残っているもの)も候補に足す(あとから届く)。
      // 同じ顧客IDに、いま一覧にある案件があっても、別の行として出す(以前は出していなかったので、完了済みが見つからなかった)
      // ノート(題名・本文)も候補に足す。案件・メンバーが多くても押し出されないように、その分の場所を空ける
      const noteResults = findNoteResults(trimmedQuery, 5);
      const mainResults = [...customerResults, ...appResults, ...userResults];
      const baseResults = [...mainResults.slice(0, 12 - noteResults.length), ...noteResults];
      searchDeletedCallRequests(trimmedQuery).then(deletedCalls => {
        if (stale) return;
        const uniqueDeletedIds = [...new Set<string>(deletedCalls.map(c => c.customerId))];
        const deletedResults: SearchResultItem[] = uniqueDeletedIds.slice(0, 5).map(customerId => {
          const relatedDeleted = deletedCalls.filter(c => c.customerId === customerId);
          const call = relatedDeleted[0];
          // 顧客IDではなく申込番号で当たった削除済み案件は、その申込番号も見せる
          const deletedApp = customerId.toLowerCase().includes(trimmedQuery)
            ? undefined
            : relatedDeleted.map(c => (c.applicationNumber ?? '').trim()).find(a => a !== '' && a.toLowerCase().includes(trimmedQuery));
          return { type: 'customer', value: customerId, call, isDeleted: true, appNumber: deletedApp, _count: relatedDeleted.length, _assignee: call?.assignee, _activeCount: 0, _completedCount: relatedDeleted.length, _allCompleted: true } as SearchResultItem & { _count: number; _assignee: string; _activeCount: number; _completedCount: number; _allCompleted: boolean };
        });
        if (deletedResults.length > 0) {
          // いまの案件・メンバーが多くても、完了・削除済みの行が押し出されないように、その分の場所を空ける
          setSearchResultsList([...mainResults.slice(0, Math.max(0, 12 - noteResults.length - deletedResults.length)), ...noteResults, ...deletedResults]);
        }
      }).catch(() => {/* 削除済み検索エラーは無視 */});

      setSearchResultsList(baseResults.slice(0, 12));
    } else {
      setSearchResultsList([]);
    }
    return () => { stale = true; };
  }, [searchQuery, calls, users, findNoteResults]);

  const alerts = useMemo((): Alert[] => {
    if (!currentUser?.isLoggedInAsAdmin) return [];

    const today = new Date();
    const dayOfMonth = today.getDate();

    // 削除済みでないアクティブなユーザー名のセット
    const activeUserNames = new Set(users.map(u => u.name));
    
    // Schedule Alerts: Check for next month's schedule from the 28th of the current month.
    let scheduleAlerts: Alert[] = [];
    if (dayOfMonth >= 28) {
      const nextMonthDate = new Date(today.getFullYear(), today.getMonth() + 1, 1);
      const nextMonthPrefix = `${nextMonthDate.getFullYear()}-${String(nextMonthDate.getMonth() + 1).padStart(2, '0')}`;

      scheduleAlerts = users
        .filter(user => {
          const hasScheduleForNextMonth = (user.nonWorkingDays || []).some(day => day.startsWith(nextMonthPrefix));
          return !hasScheduleForNextMonth;
        })
        .map(user => ({
          type: 'schedule' as const,
          userName: user.name,
          message: '翌月スケジュール未設定',
        }));
    }

    // Overdue Task Alerts
    const todayForOverdue = new Date();
    todayForOverdue.setHours(0, 0, 0, 0);
    const overdueCalls = calls.filter(call => {
        if (call.status === '完了') return false;
        // 削除済みユーザーが担当の案件は除外
        if (call.assignee.includes('(削除済み)')) return false;
        // アクティブなユーザーが担当の案件のみ対象
        if (!activeUserNames.has(call.assignee)) return false;
        try {
            const [datePart] = call.dateTime.split('T');
            if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return false;
            const [year, month, day] = datePart.split('-').map(Number);
            const callDate = new Date(year, month - 1, day);
            return callDate < todayForOverdue;
        } catch (e) {
            return false;
        }
    });
    const membersWithOverdueTasks = [...new Set<string>(overdueCalls.map(call => call.assignee))];
    const overdueAlerts = membersWithOverdueTasks.map(userName => ({
        type: 'overdue' as const,
        userName: userName,
        message: '赤見込あり',
    }));

    return [...scheduleAlerts, ...overdueAlerts].sort((a, b) => a.userName.localeCompare(b.userName));
  }, [users, calls, currentUser]);

  const handleLogin = (user: User, isLoggedInAsAdmin: boolean) => {
    statusCheckedRef.current = false; // ログイン時に補正チェックをリセット
    setCurrentUser({ ...user, isLoggedInAsAdmin });
    setViewMode('mine');
  };

  const handleLogout = () => {
    setCurrentUser(null);
  };
  
  const handleViewModeChange = (newMode: 'mine' | 'others' | 'precheck' | 'elec', memberToSelect?: string) => {
    // 同じモードへの切り替えでも、メンバー指定がある場合はタブ選択だけ行う
    if (newMode === viewMode) {
      if (newMode === 'others' && memberToSelect) {
        setSelectedMember(memberToSelect);
        setPreviewMember(null);
      }
      return;
    }

    const now = new Date().toISOString();

    // 離れるタブの既読タイムスタンプを更新
    if (viewMode === 'mine' && currentUser) {
      setLastViewedTimestamps(prev => ({
        ...prev,
        [currentUser.name]: now,
      }));
    } else if (viewMode === 'precheck') {
      setLastViewedTimestamps(prev => ({
        ...prev,
        [PRECHECKER_ASSIGNEE_NAME]: now,
      }));
    } else if (viewMode === 'elec') {
      setLastViewedTimestamps(prev => ({
        ...prev,
        [ELEC_ASSIGNEE_NAME]: now,
      }));
    }

    // 入るタブの既読タイムスタンプを更新（NEW バッジをクリア）
    if (newMode === 'mine' && currentUser) {
      setLastViewedTimestamps(prev => ({
        ...prev,
        [currentUser.name]: now,
      }));
    } else if (newMode === 'precheck') {
      setLastViewedTimestamps(prev => ({
        ...prev,
        [PRECHECKER_ASSIGNEE_NAME]: now,
      }));
    } else if (newMode === 'elec') {
      setLastViewedTimestamps(prev => ({
        ...prev,
        [ELEC_ASSIGNEE_NAME]: now,
      }));
    }
  
    if (newMode === 'others') {
      setPreviewMember(null);
      setSelectedMember(memberToSelect || '新規依頼');
    }
    
    setIsFormVisible(false);
    setFormResetCounter(c => c + 1);

    // フェードアウト → モード切替 → フェードイン
    setIsTabTransitioning(true);
    setTimeout(() => {
      setViewMode(newMode);
      setDisplayViewMode(newMode);
      setIsTabTransitioning(false);
    }, 200);
  };

  const handleSelectMember = (member: string) => {
    setSelectedMember(member);
    setPreviewMember(null);
    setIsShiftCalendarVisible(false);
    setIsFormVisible(false);
  };
  
  const handleListTabClick = () => {
      setSelectedMember('新規依頼');
      setPreviewMember(null);
  };

  const handleSelectMemberFromCalendar = (memberName: string, date: Date) => {
    const formattedDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    
    setPrefilledRequestDate(formattedDate);
    handleSelectMember(memberName);
    setIsFormVisible(true);
    setIsShiftCalendarVisible(false);
  };

  const handlePrefillConsumed = () => {
    setPrefilledRequestDate(null);
    setPrefilledAssignee(null);
    setPrefilledRequester(null);
  };

  const _createCall = async (callData: Omit<CallRequest, 'id' | 'status' | 'createdAt'>) => {
    // 回線前確・電気契確あての案件は「このあとOK」ではなく「順次」で作る
    callData = { ...callData, dateTime: normalizePrecheckDateTime(callData.assignee, callData.dateTime) };
    try {
      const newCall = await createCallRequest(callData);

      if (newCall.requester === newCall.assignee) {
        setLastViewedTimestamps(prev => ({
          ...prev,
          [newCall.assignee]: newCall.createdAt,
        }));
      }

      // Realtime で自動更新されるが、即時性のためにローカルにも反映
      setCalls(prevCalls => [...prevCalls, newCall]);

      setIsFormVisible(false);

      // 作成した案件が確実に表示されるビューに切り替えてから点滅
      if (newCall.assignee === currentUser?.name) {
        // 自分宛 → mine タブに切り替え
        if (viewMode !== 'mine') {
          setViewMode('mine');
          setDisplayViewMode('mine');
        }
      } else {
        // 他メンバー宛 → others タブ + 対象メンバーを選択
        if (viewMode !== 'others' || selectedMember !== newCall.assignee) {
          setViewMode('others');
          setDisplayViewMode('others');
          setSelectedMember(newCall.assignee);
          setPreviewMember(null);
        }
      }

      // ビュー切り替えを一フレーム待ってから点滅セット（確実にリストに表示された後）
      setTimeout(() => {
        setRecentlyAddedCallId(newCall.id);
        setTimeout(() => setRecentlyAddedCallId(null), 6000);
      }, 50);

    } catch (err: any) {
      console.error('案件の作成に失敗しました:', err);
      alert(`案件の作成に失敗しました: ${err?.message ?? err}`);
    }
  };

  /** 「時設なし」「待機中」を立てると確認を出す相手か(自分以外のメンバー。回線前確・電気契確の箱は対象外) */
  const isOtherMemberAssignee = (assignee: string) =>
    !!assignee && assignee !== currentUser.name && assignee !== PRECHECKER_ASSIGNEE_NAME && assignee !== ELEC_ASSIGNEE_NAME;
  /** 予定日時の時刻が「時設なし」「待機中」なら、その言葉を返す */
  const noTimeLabelOf = (dateTime: string | undefined): string | null => {
    const t = (dateTime ?? '').split('T')[1] ?? '';
    return t === '時設なし' || t === '待機中' ? t : null;
  };

  const handleAddCall = async (newCallData: Omit<CallRequest, 'id' | 'status' | 'createdAt'>, opts: { noTimeConfirmed?: boolean } = {}): Promise<boolean> => {
    const trimmedCustomerId = newCallData.customerId.trim();
    if (!trimmedCustomerId) {
        alert('顧客IDを入力してください。');
        return false;
    }

    // 自分以外のメンバーに「時設なし」「待機中」で立てようとしたら、先に確かめる
    const noTime = noTimeLabelOf(newCallData.dateTime);
    if (!opts.noTimeConfirmed && noTime && isOtherMemberAssignee(newCallData.assignee)) {
      setPendingNoTime({ kind: 'create', assignee: newCallData.assignee, time: noTime, data: newCallData });
      return false;
    }
    
    const existingCalls = calls.filter(call => call.customerId.trim().toLowerCase() === trimmedCustomerId.toLowerCase());
    if (existingCalls.length > 0) {
      const isNewCallPrecheck = newCallData.assignee === PRECHECKER_ASSIGNEE_NAME;
      const isNewCallElec = newCallData.assignee === ELEC_ASSIGNEE_NAME;
      // 電気契確案件の作成は重複チェックをスキップ（追跡案件と電気契確案件が同一IDで分かれる仕様）
      if (!isNewCallElec) {
        const hasExistingNormalCall = existingCalls.some(c => c.assignee !== PRECHECKER_ASSIGNEE_NAME && c.assignee !== ELEC_ASSIGNEE_NAME);
        const hasExistingPrecheckCall = existingCalls.some(c => c.assignee === PRECHECKER_ASSIGNEE_NAME);

        let showDuplicateDialog = false;
        if (isNewCallPrecheck && hasExistingPrecheckCall) {
          showDuplicateDialog = true;
        } else if (!isNewCallPrecheck && hasExistingNormalCall) {
          showDuplicateDialog = true;
        }

        if (showDuplicateDialog) {
          setPendingDuplicate({ existingCalls, newCallData });
          return false;
        }
      }
    }
    
    const assigneeUser = users.find(u => u.name === newCallData.assignee);
    const [requestDate, requestTime] = newCallData.dateTime.split('T');
    if (assigneeUser && (assigneeUser.nonWorkingDays || []).includes(requestDate)) {
        setPendingNonWorkingDayConfirmation(newCallData);
        return false;
    }

    const today = new Date();
    const localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60000);
    const todayStr = localDate.toISOString().split('T')[0];

    if (newCallData.requester !== newCallData.assignee) {
      if (assigneeUser?.availabilityStatus === '当日受付不可' && requestDate === todayStr) {
          setPendingUnavailableTodayConfirmation(newCallData);
          return false;
      }
      
      if (assigneeUser?.availabilityStatus === '一時受付不可' && requestDate === todayStr) {
          const isUrgentOrSoon = ['至急', 'このあとOK', '順次'].includes(requestTime);
          let isWithinTwoHours = false;
          
          if (!isUrgentOrSoon && !['時設なし', '入電待ち'].includes(requestTime)) {
              const [hours, minutes] = requestTime.split(':').map(Number);
              if (!isNaN(hours) && !isNaN(minutes)) {
                  const now = new Date();
                  const requestDateTime = new Date();
                  const [year, month, day] = requestDate.split('-').map(Number);
                  requestDateTime.setFullYear(year, month - 1, day);
                  requestDateTime.setHours(hours, minutes, 0, 0);

                  const twoHoursFromNow = new Date(now.getTime() + 2 * 60 * 60 * 1000);
                  
                  if (requestDateTime > now && requestDateTime <= twoHoursFromNow) {
                      isWithinTwoHours = true;
                  }
              }
          }

          if (isUrgentOrSoon || isWithinTwoHours) {
              setPendingUnavailableConfirmation(newCallData);
              return false;
          }
      }
    }

    _createCall(newCallData);
    return true;
  };
  
  const handleConfirmDuplicateCreation = async () => {
    if (!pendingDuplicate) return;
    await _createCall(pendingDuplicate.newCallData);
    setPendingDuplicate(null);
    setFormResetCounter(c => c + 1);
  };
  
  const handleCancelDuplicateCreation = () => {
    setPendingDuplicate(null);
  };

  const handleConfirmNonWorkingDayCreation = async () => {
    if (!pendingNonWorkingDayConfirmation) return;
    await _createCall(pendingNonWorkingDayConfirmation);
    setPendingNonWorkingDayConfirmation(null);
    setFormResetCounter(c => c + 1);
  };

  const handleConfirmUnavailableTodayCreation = async () => {
    if (!pendingUnavailableTodayConfirmation) return;
    await _createCall(pendingUnavailableTodayConfirmation);
    setPendingUnavailableTodayConfirmation(null);
    setFormResetCounter(c => c + 1);
  };

  const handleConfirmUnavailableCreation = async () => {
    if (!pendingUnavailableConfirmation) return;
    await _createCall(pendingUnavailableConfirmation);
    setPendingUnavailableConfirmation(null);
    setFormResetCounter(c => c + 1);
  };

  /** 「時設なし」「待機中」の確認で「このまま進める」を押したとき */
  const handleConfirmNoTime = async () => {
    const pending = pendingNoTime;
    if (!pending) return;
    setPendingNoTime(null);
    if (pending.kind === 'create') {
      // ほかの確認(重複・非稼働日など)が続くときは、そちらの画面が引き継ぐ
      const created = await handleAddCall(pending.data, { noTimeConfirmed: true });
      if (created) setFormResetCounter(c => c + 1);
    } else {
      // 非稼働日の確認は、この確認より先に済んでいる
      await handleUpdateCall(pending.id, pending.data, { noTimeConfirmed: true, nonWorkingConfirmed: true, onApplied: pending.onApplied });
    }
  };
  /** 編集の「非稼働日の確認」で OK を押したとき */
  const handleConfirmNonWorkingUpdate = async () => {
    const pending = pendingNonWorkingUpdate;
    if (!pending) return;
    setPendingNonWorkingUpdate(null);
    await handleUpdateCall(pending.id, pending.data, { nonWorkingConfirmed: true, noTimeConfirmed: pending.noTimeConfirmed, onApplied: pending.onApplied });
  };

  const handleUpdateCall = async (id: string, updatedData: Partial<Omit<CallRequest, 'id'>>, opts: { noTimeConfirmed?: boolean; nonWorkingConfirmed?: boolean; onApplied?: () => void } = {}) => {
    const currentCall = calls.find(c => c.id === id);
    if (!currentCall) return;
    // 担当者か日付を変えて、その担当者の非稼働日に入るときは、先に確かめる(止めはしない)
    if (!opts.nonWorkingConfirmed) {
      const nextAssignee = updatedData.assignee ?? currentCall.assignee;
      const nextDate = String(updatedData.dateTime ?? currentCall.dateTime ?? '').split('T')[0];
      const prevDate = String(currentCall.dateTime ?? '').split('T')[0];
      const moved = nextAssignee !== currentCall.assignee || nextDate !== prevDate;
      const assigneeUser = users.find(u => u.name === nextAssignee);
      if (moved && nextDate && (assigneeUser?.nonWorkingDays || []).includes(nextDate)) {
        setPendingNonWorkingUpdate({ id, data: updatedData, assignee: nextAssignee, date: nextDate, noTimeConfirmed: opts.noTimeConfirmed, onApplied: opts.onApplied });
        return;
      }
    }
    // 自分以外のメンバーの案件を、新しく「時設なし」「待機中」にしようとしたら、先に確かめる。
    // もともとそうだった案件の、備考などの中身を編集しようとしたときも確かめる(already)
    // (完了にする・留守を数える・対応者やインポートのチェック・絵文字は「編集」ではないので、確かめない)
    if (!opts.noTimeConfirmed) {
      const nextAssignee = updatedData.assignee ?? currentCall.assignee;
      const nextNoTime = noTimeLabelOf(updatedData.dateTime ?? currentCall.dateTime);
      const changed = nextAssignee !== currentCall.assignee || nextNoTime !== noTimeLabelOf(currentCall.dateTime);
      if (nextNoTime && changed && isOtherMemberAssignee(nextAssignee)) {
        setPendingNoTime({ kind: 'update', assignee: nextAssignee, time: nextNoTime, id, data: updatedData, onApplied: opts.onApplied });
        return;
      }
      const norm = (v: unknown) => String(v ?? '').trim();
      const isAction = 'status' in updatedData || 'absenceCount' in updatedData;
      const edited = (['customerId', 'listType', 'rank', 'notes', 'applicationNumber', 'dateTime'] as const)
        .some(k => k in updatedData && norm(updatedData[k]) !== norm(currentCall[k]));
      if (nextNoTime && !changed && !isAction && edited && isOtherMemberAssignee(nextAssignee)) {
        setPendingNoTime({ kind: 'update', assignee: nextAssignee, time: nextNoTime, id, data: updatedData, already: true, onApplied: opts.onApplied });
        return;
      }
    }
    // ここまで来たら保存に進む。編集画面から来ていたら、閉じてもらう
    opts.onApplied?.();
    // 回線前確の「後確」(SB光後確・AIR後確)の案件に、69 から始まる申込番号が入ったら、ランクを「本確」にする
    // (同じ保存でランクも自分で変えていたら、そちらを優先する)
    if (
      updatedData.applicationNumber !== undefined &&
      isHonkakuApplicationNumber(updatedData.applicationNumber) &&
      (LINE_KOUKAKU_RANKS as string[]).includes(currentCall.rank) &&
      (updatedData.rank === undefined || updatedData.rank === currentCall.rank) &&
      (updatedData.assignee ?? currentCall.assignee) === PRECHECKER_ASSIGNEE_NAME
    ) {
      const honkaku = LINE_NEXT_RANK[currentCall.rank];
      if (honkaku) updatedData = { ...updatedData, rank: honkaku };
    }
    // 回線前確の案件を「前確」→「後確」に変えたときは、対応者をクリアする(後確は誰が対応してもよいため)
    // 「本確」(SB光本確・AIR本確)に変えたときも、同じように対応者をクリアする
    if (
      (isMaekakuToKoukaku(updatedData.assignee ?? currentCall.assignee, currentCall.rank, updatedData.rank) ||
        isChangedToHonkaku(updatedData.assignee ?? currentCall.assignee, currentCall.rank, updatedData.rank)) &&
      currentCall.prechecker
    ) {
      updatedData = { ...updatedData, prechecker: null };
    }
    // 回線前確の案件のランクを「後確」(SB光後確・AIR後確)に変えたときは、留守回数を 0 に戻す
    // (前確のときの留守と、後確になってからの留守を分けて数えるため)
    if (
      updatedData.rank &&
      (LINE_KOUKAKU_RANKS as string[]).includes(updatedData.rank) &&
      !(LINE_KOUKAKU_RANKS as string[]).includes(currentCall.rank) &&
      (updatedData.assignee ?? currentCall.assignee) === PRECHECKER_ASSIGNEE_NAME &&
      (currentCall.absenceCount ?? 0) !== 0 &&
      updatedData.absenceCount === undefined
    ) {
      updatedData = { ...updatedData, absenceCount: 0 };
    }
    // 回線前確の案件のランクを「後確」(SB光後確・AIR後確)に変えたときは、日時を当日の「順次」にする
    // (後確は、その日のうちに順番に対応するため)。同じ保存で日時も自分で変えていたら、そちらを優先する
    if (
      updatedData.rank &&
      (LINE_KOUKAKU_RANKS as string[]).includes(updatedData.rank) &&
      !(LINE_KOUKAKU_RANKS as string[]).includes(currentCall.rank) &&
      (updatedData.assignee ?? currentCall.assignee) === PRECHECKER_ASSIGNEE_NAME &&
      (updatedData.dateTime === undefined || updatedData.dateTime === currentCall.dateTime)
    ) {
      const now = new Date();
      const todayStr = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().split('T')[0];
      updatedData = { ...updatedData, dateTime: `${todayStr}T順次` };
    }
    // 回線前確の案件のランクが「本確」(SB光本確・AIR本確)に変わったときは、日時を当日の「待機中」にする
    // (申込番号の入力で自動で本確になった場合も同じ)。同じ保存で日時も自分で変えていたら、そちらを優先する
    if (
      isChangedToHonkaku(updatedData.assignee ?? currentCall.assignee, currentCall.rank, updatedData.rank) &&
      (updatedData.dateTime === undefined || updatedData.dateTime === currentCall.dateTime)
    ) {
      const now = new Date();
      const todayStr = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().split('T')[0];
      updatedData = { ...updatedData, dateTime: `${todayStr}T待機中` };
    }
    // 担当者や日時を変えた結果、回線前確・電気契確の案件が「このあとOK」になるときは「順次」に直す
    // (担当者だけを前確・契確に付け替えた場合など)
    if ('assignee' in updatedData || 'dateTime' in updatedData) {
      const nextAssignee = updatedData.assignee ?? currentCall.assignee;
      const nextDateTime = updatedData.dateTime ?? currentCall.dateTime;
      const fixed = normalizePrecheckDateTime(nextAssignee, nextDateTime);
      if (fixed !== nextDateTime) updatedData = { ...updatedData, dateTime: fixed };
    }
    // 日時が「待機中」に変わったときは、「厳守」「詳細な時設」を外す
    // (待機中には守る時刻が無いため。自分で選んだ場合も、ランク変更などで自動で待機中になった場合も同じ)
    if (
      updatedData.dateTime &&
      updatedData.dateTime.split('T')[1] === '待機中' &&
      currentCall.dateTime.split('T')[1] !== '待機中'
    ) {
      if (updatedData.isStrict ?? currentCall.isStrict) updatedData = { ...updatedData, isStrict: false };
      if (updatedData.isDetailedTime ?? currentCall.isDetailedTime) updatedData = { ...updatedData, isDetailedTime: false };
    }
    try {
      const updated = await apiUpdateCallRequest(id, updatedData, currentUser.name, currentCall);

      // ローカル状態を即時更新（Realtime の前に反映）
      setCalls(prevCalls =>
        prevCalls.map(call => (call.id === id ? updated : call))
      );

      // 予定日時が変更された場合、または留守回数が増加した場合に6秒間点滅ハイライトを表示
      const absenceIncreased =
        'absenceCount' in updatedData &&
        typeof updatedData.absenceCount === 'number' &&
        (currentCall.absenceCount ?? 0) < updatedData.absenceCount;
      if ('dateTime' in updatedData || absenceIncreased) {
        setRecentlyUpdatedCallId(id);
        setTimeout(() => setRecentlyUpdatedCallId(null), 6000);
      }
    } catch (err: any) {
      console.error('案件の更新に失敗しました:', err);
      alert(`案件の更新に失敗しました: ${err?.message ?? err}`);
    }
  };

  // アイコン画像変更ハンドラ
  const handleIconFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentUser) return;
    // ファイルサイズ上限チェック(写真などは3MBまで。このあと小さく作り直してから保存する。動く GIF は2.5MBまでで、processProfileImage が確かめる)
    if (file.size > 3 * 1024 * 1024) {
      alert('ファイルサイズは3MB以下にしてください。\n※動くGIFの場合は2.5MB以下が必要です。');
      e.target.value = '';
      return;
    }
    try {
      // GIF はアニメーション維持のためそのまま base64 化、それ以外はリサイズ・JPEG圧縮
      const base64 = await processProfileImage(file);
      // Storage にアップロード（失敗時はBase64フォールバック）
      await saveProfilePicture(currentUser.name, base64);
      // ローカル state はBase64で即時反映（Storage URLは次回ロード時に反映）
      setUsers(prev => prev.map(u => u.name === currentUser.name ? { ...u, profilePicture: base64 } : u));
    } catch (err: any) {
      alert(`アイコンの更新に失敗しました: ${err?.message ?? err}`);
    }
    e.target.value = '';
  };

  // 完了案件を追客中に戻す（担当者変更も同時に可能）
  const handleReactivateCall = async (call: CallRequest, newAssignee?: string) => {    if (!currentUser) return;
    try {
      const updates: Partial<Omit<CallRequest, 'id'>> = { status: '追客中' };
      if (newAssignee && newAssignee !== call.assignee) updates.assignee = newAssignee;
      const updated = await apiUpdateCallRequest(call.id, updates, currentUser.name, call);
      setCalls(prev => prev.map(c => c.id === call.id ? updated : c));
    } catch (err: any) {
      alert(`更新に失敗しました: ${err?.message ?? err}`);
    }
  };
    const handleSelectCall = (call: CallRequest) => {
    setSelectedCall(call);
    setSearchResults(null);
    setIsSearchDeleted(false);
  };

  const handleSearch = async () => {
    const trimmedQuery = searchQuery.trim().toLowerCase();
    if (!trimmedQuery) return;

    const foundCalls = calls.filter(call =>
      call.customerId.toLowerCase().includes(trimmedQuery) ||
      (call.applicationNumber ?? '').toLowerCase().includes(trimmedQuery));
    if (foundCalls.length > 0) {
        setSearchResults(foundCalls);
        setIsSearchDeleted(false);
        setSelectedCall(null);
        setSearchQuery('');
        setSearchResultsList([]);
        setIsSearchFocused(false);
        return;
    }

    const foundUser = users.find(user => user.name.toLowerCase().includes(trimmedQuery));
    if (foundUser) {
        if (currentUser && foundUser.name === currentUser.name) {
            handleViewModeChange('mine');
        } else {
            handleViewModeChange('others', foundUser.name);
        }
        setSearchQuery('');
        setSearchResultsList([]);
        setIsSearchFocused(false);
        return;
    }

    // アクティブ案件・ユーザーに見つからない場合、削除済み案件を検索
    try {
      const deletedCalls = await searchDeletedCallRequests(trimmedQuery);
      if (deletedCalls.length > 0) {
        setSearchResults(deletedCalls);
        setIsSearchDeleted(true);
        setSelectedCall(null);
        setSearchQuery('');
        setSearchResultsList([]);
        setIsSearchFocused(false);
        return;
      }
    } catch {/* 削除済み検索エラーは無視 */}

    // 案件・メンバーに無ければ、ノートを探す(いちばん合うノートを開く)
    const noteHit = findNoteResults(trimmedQuery, 1)[0];
    if (noteHit?.note) {
      setSearchQuery('');
      setSearchResultsList([]);
      setIsSearchFocused(false);
      setNotesInitialId(noteHit.note.id);
      setIsNotesOpen(true);
      return;
    }

    alert('指定された顧客ID・申込番号・メンバー名・ノートに一致する情報は見つかりませんでした。');
  };
  
  const handleSearchResultClick = async (item: SearchResultItem) => {
      setSearchQuery('');
      setSearchResultsList([]);
      setIsSearchFocused(false);

      if (item.type === 'note' && item.note) {
          setNotesInitialId(item.note.id);
          setIsNotesOpen(true);
          return;
      }
      if (item.type === 'customer' && item.call) {
          if (item.isDeleted) {
            // 削除済み案件：同じ顧客IDの削除済み案件を全件取得して表示
            try {
              const deletedCalls = await searchDeletedCallRequests(item.call.customerId);
              const matchingDeleted = deletedCalls.filter(c => c.customerId.toLowerCase() === item.call!.customerId.toLowerCase());
              setSearchResults(matchingDeleted.length > 0 ? matchingDeleted : [item.call]);
              setIsSearchDeleted(true);
            } catch {
              setSearchResults([item.call]);
              setIsSearchDeleted(true);
            }
            setSelectedCall(null);
          } else {
            const matchingCalls = item.appNumber
              ? calls.filter(c => (c.applicationNumber ?? '').trim() === item.appNumber)
              : calls.filter(c => c.customerId.toLowerCase() === item.call!.customerId.toLowerCase());
            setSearchResults(matchingCalls.length > 0 ? matchingCalls : [item.call]);
            setIsSearchDeleted(false);
            setSelectedCall(null);
          }
      } else if (item.type === 'user' && item.user) {
          if (currentUser && item.user.name === currentUser.name) {
              handleViewModeChange('mine');
          } else {
              handleViewModeChange('others', item.user.name);
          }
      }
  };

  const handleJumpToCall = (call: CallRequest) => {
    setSearchResults(null);
    if (call.assignee === currentUser?.name) {
        handleViewModeChange('mine');
    } else {
        handleViewModeChange('others', call.assignee);
    }
    setTimeout(() => {
        setHighlightedCallId(call.id);
        setTimeout(() => {
            setHighlightedCallId(null);
        }, 30000);
    }, 100);
  };

  const handleJumpToMember = (userName: string) => {
    if (currentUser?.name === userName) {
      handleViewModeChange('mine');
    } else {
      handleViewModeChange('others', userName);
    }
    setIsAdminMenuOpen(false);
  };

  const handleAdminSave = async (
    updatedUsers: User[],
    deletedUserNames: string[],
    renames: { from: string; to: string }[] = []
  ) => {
    try {
      // 削除処理
      for (const name of deletedUserNames) {
        await apiDeleteUser(name);
      }

      // 改名処理（元の行を改名し、案件・ノートなど名前で紐づくデータも付け替える）
      // ※ 以前は改名後の名前を「新規ユーザー」と誤判定して追加し、元のユーザーが残っていた
      const newToOld = new Map<string, string>();
      const oldToNew = new Map<string, string>();
      for (const { from, to } of renames) {
        await apiRenameUser(from, to);
        await renameCommitUser(from, to);
        newToOld.set(to, from);
        oldToNew.set(from, to);
      }

      // 既存ユーザーのname一覧（削除前のstateを参照）
      const existingNames = new Set(users.map(u => u.name));

      // 新規ユーザーと既存ユーザーを分離して個別処理
      for (const u of updatedUsers) {
        const isExisting = newToOld.has(u.name) || (existingNames.has(u.name) && !oldToNew.has(u.name));
        if (isExisting) {
          const originalName = newToOld.get(u.name) ?? u.name;
          const original = users.find(orig => orig.name === originalName);

          // プロフィール画像の変更を先に単独送信（Storage優先、フォールバックでBase64）
          if (original?.profilePicture !== u.profilePicture) {
            await saveProfilePicture(u.name, u.profilePicture ?? null);
          }

          // 画像以外の変更を比較して updateUser
          const withoutPic = (user: User) => { const { profilePicture: _p, ...rest } = user; return rest; };
          const hasOtherChange = !original || JSON.stringify(withoutPic(original)) !== JSON.stringify(withoutPic(u));
          if (hasOtherChange) {
            const { profilePicture: _pic, ...dataWithoutPic } = u;
            await updateUser(u.name, dataWithoutPic);
          }
        } else {
          // 新規ユーザー: 画像ありの場合は2段階で（insert→Storage保存）
          const { profilePicture, ...dataWithoutPic } = u;
          const inserted = await apiInsertUser({ ...dataWithoutPic, profilePicture: null } as User);
          if (profilePicture) {
            await saveProfilePicture(inserted.name, profilePicture);
          }
        }
      }

      // ボットの印を付けたのに、保存する場所がまだ無い(SQL 未実行)ときは知らせる
      if (updatedUsers.some(u => u.isBot) && !isBotColumnAvailable()) {
        alert([
          '「ボット」のチェックは、まだ保存できません。',
          'データベースの更新が必要です(supabase/migrations/20261130_add_user_is_bot.sql を実行してください)。',
          'ほかの変更は保存されました。',
        ].join(String.fromCharCode(10)));
      }

      // コミット取得の印を付けたのに、保存する場所がまだ無い(SQL 未実行)ときは知らせる
      if (updatedUsers.some(u => u.takesCommit) && !isCommitColumnAvailable()) {
        alert([
          '「コミット取得」のチェックは、まだ保存できません。',
          `データベースの更新が必要です(${COMMIT_SQL_FILE} を実行してください)。`,
          'ほかの変更は保存されました。',
        ].join(String.fromCharCode(10)));
      }

      // 最新の全ユーザーをfetchして確実に同期
      // fetchUsers() は profile_picture を取得しないため、既存のプロフィール画像を保持する
      const latestUsers = await fetchUsers();
      setUsers(prev => {
        const picMap = new Map(prev.map(u => [u.name, u.profilePicture ?? null]));
        return latestUsers.map(u => ({
          ...u,
          profilePicture: picMap.get(u.name) ?? picMap.get(newToOld.get(u.name) ?? '') ?? null,
        }));
      });

      if (oldToNew.size > 0) {
        // 画面上の案件・表示中メンバー・ログイン中の自分も新しい名前に合わせる
        const renamed = (name: string) => oldToNew.get(name) ?? name;
        setCalls(prevCalls =>
          prevCalls.map(call => {
            const requester = renamed(call.requester);
            const assignee = renamed(call.assignee);
            const prechecker = call.prechecker ? renamed(call.prechecker) : call.prechecker;
            return requester === call.requester && assignee === call.assignee && prechecker === call.prechecker
              ? call
              : { ...call, requester, assignee, prechecker };
          })
        );
        if (oldToNew.has(selectedMember)) {
          setSelectedMember(renamed(selectedMember));
        }
        if (currentUser && oldToNew.has(currentUser.name)) {
          const selfNewName = renamed(currentUser.name);
          const renamedSelf = latestUsers.find(u => u.name === selfNewName);
          if (renamedSelf) {
            setCurrentUser({
              ...renamedSelf,
              profilePicture: currentUser.profilePicture,
              isLoggedInAsAdmin: currentUser.isLoggedInAsAdmin,
            });
          }
        }
      }

      if (deletedUserNames.length > 0) {
        // 削除されたユーザーが担当の案件を「(削除済み)」に
        const updatePromises = calls
          .filter(call => deletedUserNames.includes(call.requester))
          .map(call =>
            apiUpdateCallRequest(call.id, { requester: `${call.requester} (削除済み)` }, currentUser?.name ?? 'system', call)
          );
        await Promise.all(updatePromises);

        setCalls(prevCalls =>
          prevCalls.map(call =>
            deletedUserNames.includes(call.requester)
              ? { ...call, requester: `${call.requester} (削除済み)` }
              : call
          )
        );

        if (deletedUserNames.includes(selectedMember)) {
          setSelectedMember('新規依頼');
        }

        if (currentUser && deletedUserNames.includes(currentUser.name)) {
          handleLogout();
          return;
        }
      }

      const updatedSelf = latestUsers.find(u => u.name === currentUser?.name);
      if (updatedSelf && currentUser) {
        const { isLoggedInAsAdmin } = currentUser;
        const permissionsChanged =
          updatedSelf.isAdmin !== currentUser.isAdmin ||
          updatedSelf.isSuperAdmin !== currentUser.isSuperAdmin;
        if (permissionsChanged) {
          setCurrentUser({ ...updatedSelf, isLoggedInAsAdmin });
        }
      }
    } catch (err: any) {
      console.error('管理者保存に失敗しました:', err);
      alert(`保存に失敗しました: ${err?.message ?? err}`);
    }
  };

  const handleUpdatePassword = async (newPassword: string) => {
    if (!currentUser) return;
    try {
      await apiUpdateUserPassword(currentUser.name, newPassword);
      setUsers(prevUsers =>
        prevUsers.map(u => (u.name === currentUser.name ? { ...u, password: newPassword } : u))
      );
      setIsPasswordModalOpen(false);
      alert('パスワードが更新されました。');
    } catch (err: any) {
      alert(`パスワードの更新に失敗しました: ${err?.message ?? err}`);
    }
  };

  const handleResetUserPassword = async (userName: string) => {
    const resetPassword = userName === ADMIN_USER_NAME ? NAKAGOMI_INITIAL_PASSWORD : DEFAULT_INITIAL_PASSWORD;
    try {
      await apiUpdateUserPassword(userName, resetPassword);
      setUsers(prevUsers =>
        prevUsers.map(u => (u.name === userName ? { ...u, password: resetPassword } : u))
      );
      alert(`${userName}さんのパスワードが初期化されました。`);
    } catch (err: any) {
      alert(`パスワードの初期化に失敗しました: ${err?.message ?? err}`);
    }
  };
  
  const handleSetAnnouncement = async (text: string) => {
    const trimmed = text.trim();
    try {
      await updateAppSetting('announcement', trimmed);
      setAnnouncement(trimmed);
    } catch (err: any) {
      alert(`お知らせの更新に失敗しました: ${err?.message ?? err}`);
    }
  };

  const handleSetAnnouncementExpiresAt = async (expiresAt: string) => {
    try {
      await updateAppSetting('announcement_expires_at', expiresAt);
      setAnnouncementExpiresAt(expiresAt);
    } catch (err: any) {
      alert(`期限の更新に失敗しました: ${err?.message ?? err}`);
    }
  };

  const handleSetAnnouncementPriority = async (priority: string) => {
    try {
      await updateAppSetting('announcement_priority', priority);
      setAnnouncementPriority(priority);
    } catch (err: any) {
      alert(`重要度の更新に失敗しました: ${err?.message ?? err}`);
    }
  };

  const handleSetWorkRules = async (rules: string) => {
    try {
      await updateAppSetting('work_rules', rules);
      setWorkRules(rules);
    } catch (err: any) {
      alert(`稼働ルールの更新に失敗しました: ${err?.message ?? err}`);
    }
  };

  const handleSetAppVersion = async (version: string) => {
    try {
      await updateAppSetting('app_version', version);
      setAppVersion(version);
    } catch (err: any) {
      alert(`バージョンの更新に失敗しました: ${err?.message ?? err}`);
    }
  };

  const handleUpdateUserStatus = async (name: string, status: AvailabilityStatus) => {
    // 既に同じステータスの場合はDB書き込みをスキップ（不要な書き込み連鎖を防止）
    const currentStatus = users.find(u => u.name === name)?.availabilityStatus;
    if (currentStatus === status) return;
    try {
      await updateUserAvailabilityStatusWithRevert(name, status);
      let revertAt: string | null = null;
      if (status === '一時受付不可') {
        revertAt = new Date(Date.now() + 90 * 60 * 1000).toISOString();
      } else if (status === '当日受付不可') {
        const now = new Date();
        const jstNow = new Date(now.getTime() + 9 * 60 * 60 * 1000);
        const jstMidnight = new Date(
          Date.UTC(jstNow.getUTCFullYear(), jstNow.getUTCMonth(), jstNow.getUTCDate() + 1, 0, 0, 0, 0)
          - 9 * 60 * 60 * 1000
        );
        revertAt = jstMidnight.toISOString();
      }
      setUsers(prevUsers =>
        prevUsers.map(u => (u.name === name ? { ...u, availabilityStatus: status, statusRevertAt: revertAt } : u))
      );
    } catch (err: any) {
      alert(`ステータスの更新に失敗しました: ${err?.message ?? err}`);
    }
  };
  
  const handleSaveWorkHours = async (
    workStart: string,
    workEnd: string,
    autoUnavailableOffset: number | null,
    targetName?: string
  ) => {
    const name = targetName ?? currentUser?.name;
    if (!name) return;
    try {
      await updateUser(name, { workStart, workEnd, autoUnavailableOffset });
      setUsers(prev =>
        prev.map(u => u.name === name ? { ...u, workStart, workEnd, autoUnavailableOffset } : u)
      );
    } catch (err: any) {
      alert(`稼働時間の更新に失敗しました: ${err?.message ?? err}`);
    }
  };

  const handleShowUserSchedule = (userName: string) => {
    const userToShow = users.find(u => u.name === userName);
    if (userToShow) {
      setIsScheduleViewReadOnly(true);
      setScheduleViewingUser(userToShow);
    }
  };

  /**
   * 他メンバーのスケジュールカレンダーで日付をタップ
   * → モーダルを閉じ・新規作成フォームを該当日付・担当者・依頼者プリセットで開く
   */
  const handleScheduleDateSelect = (dateStr: string) => {
    if (!scheduleViewingUser || !currentUser) return;
    setPrefilledRequestDate(dateStr);
    setPrefilledAssignee(scheduleViewingUser.name);
    setPrefilledRequester(currentUser.name);
    setScheduleViewingUser(null); // モーダルを閉じる
    setIsFormVisible(true);       // 新規作成フォームを開く
    // 対象メンバーのタブに切り替え
    if (viewMode !== 'others' || selectedMember !== scheduleViewingUser.name) {
      handleViewModeChange('others', scheduleViewingUser.name);
    }
  };

  const handleUpdateNonWorkingDays = async (userName: string, dates: string[]) => {
    try {
      const today = new Date();
      const localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60000);
      const todayStr = localDate.toISOString().split('T')[0];
      const sortedDates = [...dates].sort();

      // 今日が非稼働日かどうかで availability_status も更新
      const targetUser = users.find(u => u.name === userName);
      let newStatus: AvailabilityStatus | undefined;

      if (targetUser) {
        const isTodayNonWorking = sortedDates.includes(todayStr);
        const wasTodayNonWorking = (targetUser.nonWorkingDays || []).includes(todayStr);

        if (isTodayNonWorking && targetUser.availabilityStatus !== '非稼働') {
          // 今日を非稼働日に追加 → 即時ステータスを非稼働に
          newStatus = '非稼働';
        } else if (!isTodayNonWorking && wasTodayNonWorking && targetUser.availabilityStatus === '非稼働') {
          // 今日の非稼働日指定を解除 → 受付可に戻す
          newStatus = '受付可';
        }
      }

      await updateUserNonWorkingDays(userName, sortedDates);
      if (newStatus) await updateUserAvailabilityStatus(userName, newStatus);

      setUsers(prevUsers =>
        prevUsers.map(user => {
          if (user.name === userName) {
            const updatedUser = { ...user, nonWorkingDays: sortedDates };
            if (newStatus) updatedUser.availabilityStatus = newStatus;
            return updatedUser;
          }
          return user;
        })
      );
    } catch (err: any) {
      alert(`スケジュールの更新に失敗しました: ${err?.message ?? err}`);
    }
  };

  const handleSaveComment = async (comment: string) => {
    if (!currentUser) return;
    try {
      const trimmed = comment.trim();
      await updateUserComment(currentUser.name, trimmed);
      // コメントを保存（更新・削除）するたびに古いリプライ・リアクションを必ず削除する
      // （コメントが更新された場合、以前のコメントへのリプライ・リアクションは無効になるため）
      deleteRepliesByUserName(currentUser.name).catch(() => {});
      deleteReactionsByUserName(currentUser.name).catch(() => {});
      setCommentReplies(prev => prev.filter(r => r.userName !== currentUser.name));
      setCommentReactions(prev => prev.filter(r => r.userName !== currentUser.name));
      setUsers(prevUsers =>
        prevUsers.map(u =>
          u.name === currentUser.name
            ? { ...u, comment: trimmed, commentUpdatedAt: new Date().toISOString() }
            : u
        )
      );
    } catch (err: any) {
      alert(`ポストに失敗しました: ${err?.message ?? err}`);
    }
  };

  // ── ポストアニメーション ──
  const firePostAnimation = (buttonEl: HTMLElement) => {
    const rect = buttonEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    // ボタンバウンス（共通）
    buttonEl.classList.remove('post-pop');
    void buttonEl.offsetWidth;
    buttonEl.classList.add('post-pop');
    setTimeout(() => buttonEl.classList.remove('post-pop'), 650);

    const spawn = (el: HTMLElement, ttl: number) => {
      document.body.appendChild(el);
      setTimeout(() => el.remove(), ttl);
    };
    const mk = () => {
      const el = document.createElement('span');
      el.classList.add('post-particle');
      return el;
    };

    // ランダムでバリエーション選択
    const variant = Math.floor(Math.random() * 4); // 0〜3

    // ━━ Variant A：吹き出し＋紙吹雪＋星（パープル） ━━
    if (variant === 0) {
      // 吹き出し絵文字 3個（ずらして上昇）
      ['💬','🗨️','✨'].forEach((emoji, i) => {
        const b = mk();
        b.classList.add('pp-bubble');
        b.textContent = emoji;
        b.style.fontSize = `${26 - i * 5}px`;
        b.style.left = `${cx + (i - 1) * 22}px`;
        b.style.top = `${cy}px`;
        b.style.animationDelay = `${i * 80}ms`;
        spawn(b, 1000 + i * 80);
      });
      // リング 2重
      ['#a855f7', '#f472b6'].forEach((color, i) => {
        const r = document.createElement('span');
        r.classList.add('pp-ring');
        r.style.left = `${cx}px`;
        r.style.top = `${cy}px`;
        r.style.borderColor = color;
        r.style.animationDelay = `${i * 100}ms`;
        spawn(r, 700 + i * 100);
      });
      // 紙吹雪 16個
      const confettiColors = ['#f472b6','#a855f7','#6366f1','#34d399','#fbbf24','#fb7185','#60a5fa','#c084fc'];
      const confettiChars = ['✦','★','●','▲','◆','✿','❋','✺'];
      Array.from({ length: 16 }).forEach((_, i) => {
        const angle = (i / 16) * Math.PI * 2;
        const dist = 50 + Math.random() * 60;
        const c = mk();
        c.classList.add('pp-confetti');
        c.textContent = confettiChars[i % confettiChars.length];
        c.style.fontSize = `${8 + Math.random() * 9}px`;
        c.style.color = confettiColors[i % confettiColors.length];
        c.style.left = `${cx}px`;
        c.style.top = `${cy}px`;
        c.style.setProperty('--pdx', `${Math.cos(angle) * dist}px`);
        c.style.setProperty('--pdy', `${Math.sin(angle) * dist}px`);
        c.style.setProperty('--pdr', `${(Math.random() - 0.5) * 360}deg`);
        c.style.animationDelay = `${i * 20}ms`;
        spawn(c, 950 + i * 20);
      });
      // 星 8個
      Array.from({ length: 8 }).forEach((_, i) => {
        const angle = (i / 8) * Math.PI * 2;
        const dist = 35 + Math.random() * 30;
        const s = mk();
        s.classList.add('pp-star');
        s.textContent = ['⭐','🌟','✨','💫'][i % 4];
        s.style.fontSize = `${12 + Math.random() * 10}px`;
        s.style.left = `${cx}px`;
        s.style.top = `${cy}px`;
        s.style.setProperty('--sdx', `${Math.cos(angle) * dist}px`);
        s.style.setProperty('--sdy', `${Math.sin(angle) * dist}px`);
        s.style.animationDelay = `${i * 35 + 60}ms`;
        spawn(s, 900 + i * 35);
      });

    // ━━ Variant B：虹アーチ（文字が弧を描いて飛ぶ） ━━
    } else if (variant === 1) {
      // カラーバースト（pb-flash）2重
      ['#f472b6','#a855f7'].forEach((color, i) => {
        const fl = document.createElement('span');
        fl.classList.add('pb-flash');
        fl.style.left = `${cx}px`;
        fl.style.top = `${cy}px`;
        fl.style.background = color;
        fl.style.animationDelay = `${i * 80}ms`;
        spawn(fl, 500 + i * 80);
      });
      // 虹文字 14個（弧を描いて飛ぶ pb-arc）
      const rainbowEmoji = ['🌈','💬','✨','🎉','🌸','⭐','💫','🎊','💜','🌟','✦','🎈','💕','✿'];
      const rainbowColors = ['#f472b6','#fb923c','#facc15','#34d399','#60a5fa','#a855f7','#f472b6'];
      rainbowEmoji.forEach((e, i) => {
        const angle = (i / rainbowEmoji.length) * Math.PI * 2;
        const dist = 55 + Math.random() * 55;
        const br = `${(Math.random() - 0.5) * 300}deg`;
        const b = mk();
        b.classList.add('pb-arc');
        b.textContent = e;
        b.style.fontSize = `${10 + Math.random() * 10}px`;
        b.style.color = rainbowColors[i % rainbowColors.length];
        b.style.left = `${cx}px`;
        b.style.top = `${cy}px`;
        b.style.setProperty('--bx', `${Math.cos(angle) * dist}px`);
        b.style.setProperty('--by', `${Math.sin(angle) * dist}px`);
        b.style.setProperty('--br', br);
        b.style.animationDelay = `${i * 40}ms`;
        spawn(b, 1100 + i * 40);
      });
      // 中央に大きな吹き出し上昇
      const center = mk();
      center.classList.add('pp-bubble');
      center.textContent = '🌈';
      center.style.fontSize = '34px';
      center.style.left = `${cx}px`;
      center.style.top = `${cy}px`;
      spawn(center, 1000);

    // ━━ Variant C：花火爆発（縦長放射＋閃光） ━━
    } else if (variant === 2) {
      // 閃光（pc-flash-el）
      const flash = document.createElement('span');
      flash.classList.add('pc-flash-el');
      flash.style.left = `${cx}px`;
      flash.style.top = `${cy}px`;
      flash.style.background = 'radial-gradient(circle, #fbbf24, #f472b6)';
      spawn(flash, 500);
      // 花火パーティクル 18個（放射状 pc-firework）
      const fireworkEmoji = ['🎇','🎆','✨','⭐','🌟','💫','✦','🎉','🎊','🔥','💥','⚡','🌸','💜','💛','🧡','❤️','💚'];
      fireworkEmoji.forEach((e, i) => {
        const angle = (i / fireworkEmoji.length) * Math.PI * 2;
        const dist = 45 + Math.random() * 65;
        const fw = mk();
        fw.classList.add('pc-firework');
        fw.textContent = e;
        fw.style.fontSize = `${9 + Math.random() * 11}px`;
        fw.style.left = `${cx}px`;
        fw.style.top = `${cy}px`;
        fw.style.setProperty('--fx', `${Math.cos(angle) * dist}px`);
        fw.style.setProperty('--fy', `${Math.sin(angle) * dist}px`);
        fw.style.animationDelay = `${i * 25}ms`;
        spawn(fw, 1000 + i * 25);
      });
      // 軌跡トレイル 8本（pc-tail）
      Array.from({ length: 8 }).forEach((_, i) => {
        const angle = (i / 8) * Math.PI * 2;
        const dist = 30 + Math.random() * 30;
        const tail = mk();
        tail.classList.add('pc-tail');
        tail.textContent = '|';
        tail.style.fontSize = `${6 + Math.random() * 6}px`;
        tail.style.color = `hsl(${40 + i * 20},100%,65%)`;
        tail.style.left = `${cx}px`;
        tail.style.top = `${cy}px`;
        tail.style.setProperty('--fx', `${Math.cos(angle) * dist}px`);
        tail.style.setProperty('--fy', `${Math.sin(angle) * dist}px`);
        tail.style.animationDelay = `${i * 30}ms`;
        spawn(tail, 600 + i * 30);
      });

    // ━━ Variant D：シャボン玉フワフワ ━━
    } else {
      // 中央にポストテキスト上昇（pd-text）
      ['ポスト！','✦','💬'].forEach((txt, i) => {
        const t = mk();
        t.classList.add('pd-text');
        t.textContent = txt;
        t.style.fontSize = i === 0 ? '16px' : '22px';
        t.style.fontWeight = 'bold';
        t.style.color = `hsl(${270 + i * 30},80%,60%)`;
        t.style.left = `${cx + (i - 1) * 28}px`;
        t.style.top = `${cy}px`;
        t.style.animationDelay = `${i * 120}ms`;
        spawn(t, 1200 + i * 120);
      });
      // シャボン玉 14個（pd-bubble-el）
      const bubbleEmoji = ['🫧','⭕','🔵','💜','💙','🟣','🫧','⭕','💜','🔵','🟣','💙','🫧','⭕'];
      Array.from({ length: 14 }).forEach((_, i) => {
        const startAngle = (i / 14) * Math.PI * 2;
        const midDist  = 30 + Math.random() * 40;
        const endDist  = 55 + Math.random() * 60;
        const wobble   = (Math.random() - 0.5) * 25;
        const bsx = Math.cos(startAngle) * midDist + wobble;
        const bsy = Math.sin(startAngle) * midDist - 25;
        const bex = Math.cos(startAngle) * endDist + wobble * 1.5;
        const bey = Math.sin(startAngle) * endDist - 55 - Math.random() * 30;
        const b = mk();
        b.classList.add('pd-bubble-el');
        b.textContent = bubbleEmoji[i % bubbleEmoji.length];
        b.style.fontSize = `${8 + Math.random() * 12}px`;
        b.style.left = `${cx}px`;
        b.style.top = `${cy}px`;
        b.style.setProperty('--bsx', `${bsx}px`);
        b.style.setProperty('--bsy', `${bsy}px`);
        b.style.setProperty('--bex', `${bex}px`);
        b.style.setProperty('--bey', `${bey}px`);
        b.style.animationDelay = `${i * 55}ms`;
        spawn(b, 1300 + i * 55);
      });
    }
  };

  const handleSendReply = async (userName: string, buttonEl?: HTMLElement | null) => {
    if (!currentUser) return;
    const body = (replyInputs[userName] ?? '').trim();
    if (!body) return;
    // 返信でもポストアニメーションを表示（API待ちで遅れないよう送信前に発火）
    if (buttonEl) firePostAnimation(buttonEl);
    try {
      const newReply = await addCommentReply({ userName, author: currentUser.name, body });
      setCommentReplies(prev => [...prev, newReply]);
      setReplyInputs(prev => ({ ...prev, [userName]: '' }));
    } catch (err: any) {
      alert(`リプライの送信に失敗しました: ${err?.message ?? err}`);
    }
  };

  // シンプルな「いいね」ボタン用トグル（絵文字スタンプ機能を廃止し、いいね1種類のみに統一）
  /** プロフィールの「ひとこと」に付いたいいね。タイムラインが使えるときは、その人の一番新しい(本文のある)ポストのいいねを見る */
  const profileLikersOf = (name: string): string[] => {
    if (!mikopos.available) return commentReactions.filter(r => r.userName === name).map(r => r.reactor);
    const post = mikopos.posts.find(p => p.author === name && p.body);
    return post ? mikopos.reactions.filter(r => r.postId === post.id && r.emoji === MIKOPOS_LIKE).map(r => r.userName) : [];
  };

  /**
   * いいねを付ける / 外す。
   * タイムラインが使えるときは、ポストにいいねする(postId を省くと、その人の一番新しい本文つきポスト)。
   * 付けるときのアニメーションは、今までと同じものを出す
   */
  const handleToggleLike = async (userName: string, buttonEl?: HTMLElement | null, postId?: string) => {
    if (!currentUser) return;
    const timelinePost = mikopos.available
      ? (postId ? mikopos.posts.find(p => p.id === postId) : mikopos.posts.find(p => p.author === userName && p.body))
      : undefined;
    if (mikopos.available && !timelinePost) return;

    // 現在のいいね状態を先読み（API前に判定）
    const alreadyLiked = timelinePost
      ? mikopos.reactions.some(r => r.postId === timelinePost.id && r.userName === currentUser.name && r.emoji === MIKOPOS_LIKE)
      : commentReactions.some(
          r => r.userName === userName && r.reactor === currentUser.name
        );

    // ── いいね追加の場合はAPI前に即アニメーション発火 ──
    if (!alreadyLiked && buttonEl) {
      const rect = buttonEl.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;

      // ボタン本体：共通バウンス
      buttonEl.classList.remove('heart-pop');
      void buttonEl.offsetWidth;
      buttonEl.classList.add('heart-pop');
      setTimeout(() => buttonEl.classList.remove('heart-pop'), 700);

      // アニメーション中フラグ
      setLikingUsers(prev => new Set(prev).add(userName));
      setTimeout(() => setLikingUsers(prev => { const n = new Set(prev); n.delete(userName); return n; }), 700);

      // ヘルパー
      const mk = (tag = 'span') => {
        const el = document.createElement(tag) as HTMLSpanElement;
        el.classList.add('like-particle');
        return el;
      };
      const spawn = (el: HTMLElement, ttl: number) => { document.body.appendChild(el); setTimeout(() => el.remove(), ttl); };

      // ランダムでバリエーション選択
      const variant = Math.floor(Math.random() * 4); // 0〜3

      // ━━━━ Variant A：ハート放射 + キラキラ星 ━━━━
      if (variant === 0) {
        // 大きなハート上昇
        const bh = mk(); bh.textContent = '❤️'; bh.style.fontSize = '40px';
        bh.style.left = `${cx}px`; bh.style.top = `${cy}px`;
        bh.classList.add('va-big-burst'); spawn(bh, 1000);
        // リング 3重
        [0, 100, 220].forEach((delay, i) => {
          const r = document.createElement('span');
          r.classList.add('va-ring');
          r.style.left = `${cx}px`; r.style.top = `${cy}px`;
          r.style.borderColor = `hsl(${340 + i * 15},90%,65%)`;
          r.style.animationDelay = `${delay}ms`;
          spawn(r, 750 + delay);
        });
        // 放射ハート 12個
        ['♡','♥','💕','✦','♡','✧','♥','💗','♡','✦','♥','♡'].forEach((e, i) => {
          const angle = (i / 12) * Math.PI * 2;
          const dist = 48 + Math.random() * 52;
          const p = mk(); p.textContent = e;
          p.style.fontSize = `${10 + Math.random() * 10}px`;
          p.style.color = `hsl(${320 + Math.random() * 50},90%,${55 + Math.random() * 20}%)`;
          p.style.left = `${cx}px`; p.style.top = `${cy}px`;
          p.classList.add('va-scatter');
          p.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
          p.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
          p.style.setProperty('--dr', `${(Math.random() - 0.5) * 200}deg`);
          p.style.animationDelay = `${i * 28}ms`;
          spawn(p, 1100);
        });
        // キラキラ星 8個
        ['✨','⭐','✦','✧','★','✩','✦','✧'].forEach((s, i) => {
          const angle = (i / 8) * Math.PI * 2 + 0.3;
          const r1 = 28 + Math.random() * 22; const r2 = 52 + Math.random() * 28;
          const el = mk(); el.textContent = s;
          el.style.fontSize = `${8 + Math.random() * 8}px`;
          el.style.color = `hsl(${38 + Math.random() * 28},100%,65%)`;
          el.style.left = `${cx}px`; el.style.top = `${cy}px`;
          el.classList.add('va-star');
          el.style.setProperty('--sx',  `${Math.cos(angle) * r1}px`);
          el.style.setProperty('--sy',  `${Math.sin(angle) * r1}px`);
          el.style.setProperty('--sx2', `${Math.cos(angle) * r2}px`);
          el.style.setProperty('--sy2', `${Math.sin(angle) * r2}px`);
          el.style.animationDelay = `${45 + i * 22}ms`;
          spawn(el, 980);
        });

      // ━━━━ Variant B：レインボー螺旋上昇 ━━━━
      } else if (variant === 1) {
        // 大きなレインボーハート
        const rainbowColors = ['❤️','🧡','💛','💚','💙','💜','🩷','❤️'];
        const bh = mk(); bh.textContent = rainbowColors[Math.floor(Math.random() * rainbowColors.length)];
        bh.style.fontSize = '44px';
        bh.style.left = `${cx}px`; bh.style.top = `${cy}px`;
        bh.classList.add('vb-rainbow-heart'); spawn(bh, 1200);
        // 螺旋トレイル（16個）
        for (let i = 0; i < 16; i++) {
          const angle = (i / 16) * Math.PI * 4; // 2周
          const radius = 15 + i * 4;
          const dx = Math.cos(angle) * radius;
          const dy = -i * 8 - Math.sin(angle) * 10;
          const dr = `${angle * (180 / Math.PI) + 90}deg`;
          const hearts = ['♡','♥','💕','💗','🩷'];
          const p = mk(); p.textContent = hearts[i % hearts.length];
          p.style.fontSize = `${7 + Math.random() * 9}px`;
          const hue = (i / 16) * 360;
          p.style.color = `hsl(${hue},90%,60%)`;
          p.style.left = `${cx}px`; p.style.top = `${cy}px`;
          p.classList.add('vb-spiral');
          p.style.setProperty('--dx', `${dx}px`);
          p.style.setProperty('--dy', `${dy}px`);
          p.style.setProperty('--dr', dr);
          p.style.animationDelay = `${i * 45}ms`;
          spawn(p, 1200);
        }
        // 後追いトレイル（小さなハートが斜めに上昇）
        for (let i = 0; i < 6; i++) {
          const t = mk(); t.textContent = '✦';
          t.style.fontSize = `${6 + Math.random() * 6}px`;
          t.style.color = `hsl(${Math.random() * 360},90%,65%)`;
          const tx = (Math.random() - 0.5) * 40; const ty = -(20 + Math.random() * 40);
          t.style.left = `${cx + tx}px`; t.style.top = `${cy + ty + 20}px`;
          t.classList.add('vb-trail');
          t.style.setProperty('--tx', `${tx}px`); t.style.setProperty('--ty', `${ty}px`);
          t.style.animationDelay = `${i * 80}ms`;
          spawn(t, 900);
        }

      // ━━━━ Variant C：爆発 → 重力落下 ━━━━
      } else if (variant === 2) {
        // 中央フラッシュ
        const flash = mk(); flash.textContent = '💥';
        flash.style.fontSize = '32px';
        flash.style.left = `${cx}px`; flash.style.top = `${cy}px`;
        flash.classList.add('vc-flash'); spawn(flash, 600);
        // ショックウェーブ 2重
        [0, 150].forEach((delay, i) => {
          const sw = document.createElement('span');
          sw.classList.add('vc-shockwave');
          sw.style.left = `${cx}px`; sw.style.top = `${cy}px`;
          sw.style.borderColor = `hsl(${15 + i * 30},100%,60%)`;
          sw.style.animationDelay = `${delay}ms`;
          spawn(sw, 800 + delay);
        });
        // 爆発パーティクル 14個（上方向重め + 落下）
        const expEmojis = ['💥','❤️','♥','♡','💗','🔥','✦','⭐','💕','♥','♡','🔥','✧','❤️'];
        expEmojis.forEach((e, i) => {
          const angle = (i / expEmojis.length) * Math.PI * 2;
          const speed = 55 + Math.random() * 60;
          const ex = Math.cos(angle) * speed;
          const ey = Math.sin(angle) * speed - 20; // 上寄り
          const er = `${(Math.random() - 0.5) * 360}deg`;
          const p = mk(); p.textContent = e;
          p.style.fontSize = `${10 + Math.random() * 14}px`;
          p.style.color = `hsl(${Math.random() * 40},100%,${55 + Math.random() * 20}%)`;
          p.style.left = `${cx}px`; p.style.top = `${cy}px`;
          p.classList.add('vc-explode');
          p.style.setProperty('--ex', `${ex}px`);
          p.style.setProperty('--ey', `${ey}px`);
          p.style.setProperty('--er', er);
          p.style.animationDelay = `${i * 20}ms`;
          spawn(p, 1050);
        });

      // ━━━━ Variant D：桜・花びら舞い ━━━━
      } else {
        // 中央に花が咲く
        const bloom = mk(); bloom.textContent = '🌸';
        bloom.style.fontSize = '42px';
        bloom.style.left = `${cx}px`; bloom.style.top = `${cy}px`;
        bloom.classList.add('vd-bloom'); spawn(bloom, 1100);
        // 花びらが弧を描いて散る 12個
        const petals = ['🌸','🌺','🌷','💮','🌸','🌼','🌹','🌸','💐','🌸','🌺','🌷'];
        petals.forEach((p, i) => {
          const angle = (i / petals.length) * Math.PI * 2;
          const r = 30 + Math.random() * 40;
          const px  = Math.cos(angle) * r;
          const py1 = Math.sin(angle) * r * 0.5 - 20;
          const py2 = Math.sin(angle) * r + 15;
          const px2 = Math.cos(angle) * (r * 1.5);
          const pr1 = `${(Math.random() - 0.5) * 60}deg`;
          const pr2 = `${(Math.random() - 0.5) * 120}deg`;
          const el = mk(); el.textContent = p;
          el.style.fontSize = `${9 + Math.random() * 10}px`;
          el.style.left = `${cx}px`; el.style.top = `${cy}px`;
          el.classList.add('vd-petal');
          el.style.setProperty('--px',  `${px}px`);
          el.style.setProperty('--py1', `${py1}px`);
          el.style.setProperty('--py2', `${py2}px`);
          el.style.setProperty('--px2', `${px2}px`);
          el.style.setProperty('--pr1', pr1);
          el.style.setProperty('--pr2', pr2);
          el.style.animationDelay = `${i * 35}ms`;
          spawn(el, 1300);
        });
        // ふわふわ舞い上がる小花 8個
        ['🌸','✿','❀','🌸','✦','🌼','✿','🌸'].forEach((f, i) => {
          const fx = (Math.random() - 0.5) * 60;
          const fw = (Math.random() - 0.5) * 30;
          const fr1 = `${(Math.random() - 0.5) * 40}deg`;
          const fr2 = `${(Math.random() - 0.5) * 80}deg`;
          const fr3 = `${(Math.random() - 0.5) * 120}deg`;
          const el = mk(); el.textContent = f;
          el.style.fontSize = `${7 + Math.random() * 7}px`;
          el.style.color = `hsl(${320 + Math.random() * 60},85%,${60 + Math.random() * 20}%)`;
          el.style.left = `${cx}px`; el.style.top = `${cy}px`;
          el.classList.add('vd-float-up');
          el.style.setProperty('--fx',  `${fx}px`);
          el.style.setProperty('--fw',  `${fw}px`);
          el.style.setProperty('--fr1', fr1);
          el.style.setProperty('--fr2', fr2);
          el.style.setProperty('--fr3', fr3);
          el.style.animationDelay = `${50 + i * 60}ms`;
          spawn(el, 1400);
        });
      }
    }

    if (timelinePost) {
      mikopos.toggleReaction(timelinePost.id, MIKOPOS_LIKE).catch(() => {});
      return;
    }

    try {
      const result = await toggleCommentLike({ userName, reactor: currentUser.name });
      if (result.action === 'added' && result.reaction) {
        setCommentReactions(prev => [...prev.filter(r => !(r.userName === userName && r.reactor === currentUser.name)), result.reaction!]);
      } else {
        setCommentReactions(prev => prev.filter(r => !(r.userName === userName && r.reactor === currentUser.name)));
      }
    } catch (err: any) {
      console.error('いいねの更新に失敗しました:', err?.message ?? err);
    }
  };

  const handleCreateBulkTasks = async (
    taskData: Omit<CallRequest, 'id' | 'status' | 'createdAt' | 'assignee'> & { customerId?: string; isBulkTask?: boolean },
    assignees: string[]
  ) => {
    if (!currentUser) return;
    try {
      const { isBulkTask: _omit, ...rest } = taskData as any;
      const callsData = assignees.map(assignee => ({
        ...rest,
        customerId: taskData.customerId?.trim() ?? '',
        assignee,
        prechecker: null,
        imported: false,
      }));

      const newTasks = await createBulkCallRequests(callsData);
      setCalls(prevCalls => [...prevCalls, ...newTasks]);
      alert(`${assignees.length}件の全体タスクを作成しました。`);
    } catch (err: any) {
      alert(`一括タスク作成に失敗しました: ${err?.message ?? err}`);
    }
  };

  /** ブラウザ通知権限をリクエストする（モーダルから呼ばれる） */
  const handleRequestNotificationPermission = async (): Promise<boolean> => {
    if (!('Notification' in window)) {
      alert('このブラウザはデスクトップ通知をサポートしていません。');
      return false;
    }
    if (Notification.permission === 'granted') return true;
    if (Notification.permission === 'denied') {
      alert('通知がブロックされています。ブラウザの設定から通知を許可してください。');
      return false;
    }
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      new Notification('Mykonos', { body: '通知が有効になりました。' });
      return true;
    }
    return false;
  };

  /** 通知設定が変わったとき呼ばれる */
  const handleNotificationSettingsChange = (next: NotificationSettings) => {
    setNotificationSettings(next);
  };

  const memberNames = users.map(u => u.name);
  const assigneesForEditing = [
    ...memberNames,
    ...(currentUser?.isLinePrechecker ? [PRECHECKER_ASSIGNEE_NAME] : []),
    ...(currentUser?.isElecChecker ? [ELEC_ASSIGNEE_NAME] : []),
  ].filter((v, i, a) => a.indexOf(v) === i);

  const statusOrder: Record<CallStatus, number> = {
    '完了': 0,
    '追客中': 1,
  };

  const getTimePriority = (timeStr: string | undefined): number => {
    if (!timeStr) return 99999;
    if (timeStr === '待機中') return -3;
    if (timeStr === '至急') return -2;
    if (timeStr === 'このあとOK' || timeStr === '順次') return -1;
    if (timeStr === '時設なし') return 9999;
    if (timeStr === '入電待ち') return 10000;
    const parts = timeStr.split(':');
    if (parts.length === 2) {
      const [h, m] = parts.map(Number);
      if (!isNaN(h) && !isNaN(m)) {
        return h * 100 + m; // e.g., 11:30 -> 1130
      }
    }
    return 99998; // Fallback for robustness
  };

  // 回線前確コンテキストかどうか（ソートに使用するため早期定義）
  const isPrecheckContextForSort = viewMode === 'precheck' || (viewMode === 'others' && selectedMember === PRECHECKER_ASSIGNEE_NAME);
  const isElecContextForSort = viewMode === 'elec' || (viewMode === 'others' && selectedMember === ELEC_ASSIGNEE_NAME);

  const sortedCalls = [...calls].sort((a, b) => {
    const orderA = statusOrder[a.status] ?? 99;
    const orderB = statusOrder[b.status] ?? 99;

    if (orderA !== orderB) {
      return orderA - orderB;
    }

    const [datePartA, timePartA] = a.dateTime.split('T');
    const [datePartB, timePartB] = b.dateTime.split('T');

    if (datePartA !== datePartB) {
      return datePartA.localeCompare(datePartB);
    }

    const timePriorityDiff = getTimePriority(timePartA) - getTimePriority(timePartB);
    if (timePriorityDiff !== 0) {
      return timePriorityDiff;
    }

    // 日時が同じ場合：回線前確・電気契確は作成日時が古い順、それ以外はランク順
    if (isPrecheckContextForSort || isElecContextForSort) {
      const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return tA - tB;
    }
    const rankIndexA = RANK_OPTIONS.indexOf(a.rank as any);
    const rankIndexB = RANK_OPTIONS.indexOf(b.rank as any);
    const rA = rankIndexA === -1 ? 999 : rankIndexA;
    const rB = rankIndexB === -1 ? 999 : rankIndexB;
    return rA - rB;
  });

  // JST今日の日付文字列 "YYYY-MM-DD"
  const todayJSTStr = (() => {
    const now = new Date();
    const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
    return jst.toISOString().split('T')[0];
  })();

  // 完了案件を翌日0時以降に非表示にするフィルタ
  // completedAt が今日より前（昨日以前）であれば一覧から除外
  const isHiddenCompletedCall = (call: CallRequest): boolean => {
    if (call.status !== '完了') return false;
    if (!call.completedAt) return false;
    const completedDate = call.completedAt.split('T')[0];
    return completedDate < todayJSTStr;
  };

  const filteredCalls = sortedCalls.filter(call => {
    // 翌日以降の完了案件は全タブで非表示
    if (isHiddenCompletedCall(call)) return false;

    if (viewMode === 'mine') {
      return call.assignee === currentUser?.name;
    } else if (viewMode === 'precheck') {
      return call.assignee === PRECHECKER_ASSIGNEE_NAME;
    } else if (viewMode === 'elec') {
      return call.assignee === ELEC_ASSIGNEE_NAME;
    } else { // viewMode === 'others'
      if (call.assignee === currentUser?.name) {
        return false;
      }
      if (selectedMember === PRECHECKER_ASSIGNEE_NAME) {
        return call.assignee === PRECHECKER_ASSIGNEE_NAME;
      }
      if (selectedMember === ELEC_ASSIGNEE_NAME) {
        return call.assignee === ELEC_ASSIGNEE_NAME;
      }
      // 「新規依頼」: previewMember プレビュー用（案件は非表示）
      if (selectedMember === '新規依頼') return false;
      return call.assignee === selectedMember;
    }
  });

  // mine / precheck タブで「未読（新着）」案件の ID セット
  // lastViewedTimestamps より後に作成された案件を強調表示する
  const newCallIds = useMemo((): Set<string> => {
    if (!currentUser) return new Set();
    if (viewMode === 'mine') {
      const lastViewed = lastViewedTimestamps[currentUser.name];
      if (!lastViewed) return new Set(calls.filter(c => c.assignee === currentUser.name).map(c => c.id));
      const lastViewedDate = new Date(lastViewed);
      return new Set(
        calls
          .filter(c => c.assignee === currentUser.name && c.createdAt && new Date(c.createdAt) > lastViewedDate)
          .map(c => c.id)
      );
    }
    if (viewMode === 'precheck') {
      const lastViewed = lastViewedTimestamps[PRECHECKER_ASSIGNEE_NAME];
      if (!lastViewed) return new Set(calls.filter(c => c.assignee === PRECHECKER_ASSIGNEE_NAME).map(c => c.id));
      const lastViewedDate = new Date(lastViewed);
      return new Set(
        calls
          .filter(c => c.assignee === PRECHECKER_ASSIGNEE_NAME && c.createdAt && new Date(c.createdAt) > lastViewedDate)
          .map(c => c.id)
      );
    }
    if (viewMode === 'elec') {
      const lastViewed = lastViewedTimestamps[ELEC_ASSIGNEE_NAME];
      if (!lastViewed) return new Set(calls.filter(c => c.assignee === ELEC_ASSIGNEE_NAME).map(c => c.id));
      const lastViewedDate = new Date(lastViewed);
      return new Set(
        calls
          .filter(c => c.assignee === ELEC_ASSIGNEE_NAME && c.createdAt && new Date(c.createdAt) > lastViewedDate)
          .map(c => c.id)
      );
    }
    return new Set();
  }, [calls, currentUser, viewMode, lastViewedTimestamps]);

  const otherMemberNames = memberNames.filter(m => m !== currentUser?.name);
  const hasPrecheckers = users.some(u => u.isLinePrechecker);
  const hasElecCheckers = users.some(u => u.isElecChecker);
  // タブ順: 新規依頼 → 回線前確 → 電気契確 → 各メンバー
  // 各メンバー部分: その日稼働（非稼働でない）が先、その次にボット、非稼働が後ろ
  // 同グループ内はcommentUpdatedAt が新しい順（未設定は末尾）
  const sortedOtherMemberNames = [...otherMemberNames].sort((a, b) => {
    const ua = users.find(u => u.name === a);
    const ub = users.find(u => u.name === b);
    // ボット(人が使わない、案件を預けておくだけのメンバー)は、いつも稼働として扱い、稼働メンバーの一番右に置く
    const group = (u?: User) => (u?.isBot ? 1 : u?.availabilityStatus !== '非稼働' ? 0 : 2);
    const aIsWorking = group(ua);
    const bIsWorking = group(ub);
    if (aIsWorking !== bIsWorking) return aIsWorking - bIsWorking;
    // 同グループ内はコメント更新日が新しい順
    const aTime = ua?.commentUpdatedAt ? new Date(ua.commentUpdatedAt).getTime() : 0;
    const bTime = ub?.commentUpdatedAt ? new Date(ub.commentUpdatedAt).getTime() : 0;
    return bTime - aTime;
  });
  const otherMembers = ['新規依頼'];
  if (hasPrecheckers) {
    otherMembers.push(PRECHECKER_ASSIGNEE_NAME);
  }
  // 電気契確タブ: 回線前確の右隣・各メンバーの前に固定配置
  if (hasElecCheckers) {
    otherMembers.push(ELEC_ASSIGNEE_NAME);
  }
  otherMembers.push(...sortedOtherMemberNames);

  
  const defaultAssigneeForForm = () => {
    if (viewMode === 'mine') {
      return currentUser?.name;
    }
    if (viewMode === 'precheck') {
      return PRECHECKER_ASSIGNEE_NAME;
    }
    if (viewMode === 'elec') {
      return ELEC_ASSIGNEE_NAME;
    }
    if (viewMode === 'others') {
      if (selectedMember === PRECHECKER_ASSIGNEE_NAME) {
          return PRECHECKER_ASSIGNEE_NAME;
      }
      if (selectedMember === ELEC_ASSIGNEE_NAME) {
          return ELEC_ASSIGNEE_NAME;
      }
      return selectedMember === '新規依頼' ? undefined : selectedMember;
    }
    return undefined;
  };

  const usersForForm = (viewMode === 'others' && selectedMember === PRECHECKER_ASSIGNEE_NAME)
      ? users.filter(u => u.isLinePrechecker)
      : (viewMode === 'elec' || (viewMode === 'others' && selectedMember === ELEC_ASSIGNEE_NAME))
        ? users.filter(u => u.isElecChecker)
        : users;

  const unreadCountForMineTab = useMemo(() => {
    if (!currentUser) return 0;
    const lastViewed = lastViewedTimestamps[currentUser.name];
    if (!lastViewed) {
        return calls.filter(call => call.assignee === currentUser.name).length;
    }

    const lastViewedDate = new Date(lastViewed);

    return calls.filter(call => 
        call.assignee === currentUser.name &&
        call.createdAt &&
        new Date(call.createdAt) > lastViewedDate
    ).length;
  }, [calls, currentUser, lastViewedTimestamps]);

  const unreadCountForPrecheckTab = useMemo(() => {
    if (!currentUser?.isLinePrechecker) return 0;
    const lastViewed = lastViewedTimestamps[PRECHECKER_ASSIGNEE_NAME];
    
    const precheckCalls = calls.filter(call => call.assignee === PRECHECKER_ASSIGNEE_NAME);

    if (!lastViewed) {
        return precheckCalls.length;
    }

    const lastViewedDate = new Date(lastViewed);

    return precheckCalls.filter(call => 
        call.createdAt && new Date(call.createdAt) > lastViewedDate
    ).length;
  }, [calls, currentUser, lastViewedTimestamps]);

  const unreadCountForElecTab = useMemo(() => {
    if (!currentUser?.isElecChecker) return 0;
    const lastViewed = lastViewedTimestamps[ELEC_ASSIGNEE_NAME];
    const elecCalls = calls.filter(call => call.assignee === ELEC_ASSIGNEE_NAME);
    if (!lastViewed) return elecCalls.length;
    const lastViewedDate = new Date(lastViewed);
    return elecCalls.filter(call =>
      call.createdAt && new Date(call.createdAt) > lastViewedDate
    ).length;
  }, [calls, currentUser, lastViewedTimestamps]);

  // 選択中の案件と同じ顧客IDを持つ他の案件（重複表示用）
  const selectedCallDuplicates = useMemo(() => {
    if (!selectedCall) return [];
    const trimmed = selectedCall.customerId.trim().toLowerCase();
    // 完了案件は重複として表示しない
    return calls.filter(c =>
      c.id !== selectedCall.id &&
      c.customerId.trim().toLowerCase() === trimmed &&
      c.status !== '完了'
    );
  }, [selectedCall, calls]);


  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#f2f4f7] dark:bg-[#0f1117]">
        <div className="text-center">
          <h1 className="text-5xl font-bold font-inconsolata text-[#0193be] mb-4">Mykonos</h1>
          <div className="flex justify-center gap-2">
            <div className="w-3 h-3 bg-[#0193be] rounded-full animate-bounce [animation-delay:-0.3s]"></div>
            <div className="w-3 h-3 bg-[#0193be] rounded-full animate-bounce [animation-delay:-0.15s]"></div>
            <div className="w-3 h-3 bg-[#0193be] rounded-full animate-bounce"></div>
          </div>
          <p className="mt-4 text-slate-500 text-sm">データを読み込んでいます...</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#f2f4f7] dark:bg-[#0f1117]">
        <div className="text-center max-w-md px-6">
          <h1 className="text-5xl font-bold font-inconsolata text-[#0193be] mb-4">Mykonos</h1>
          <div className="bg-red-50 border border-red-200 rounded-lg p-4">
            <p className="text-red-700 font-semibold mb-2">接続エラー</p>
            <p className="text-red-600 text-sm">{loadError}</p>
          </div>
          <button
            onClick={() => window.location.reload()}
            className="mt-4 px-6 py-2 bg-[#0193be] text-white rounded-lg hover:bg-[#017a9a] transition-colors"
          >
            再読み込み
          </button>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return <Login onLogin={handleLogin} users={users} appVersion={appVersion} />;
  }
  
  const currentUserWithData = users.find(u => u.name === currentUser.name);

  // ユーザーの対応可能商材ラベルを生成（回線前確・電気契確権限があれば末尾に追加）
  const getProductsLabel = (user: User): string => {
    const products = [...(user.availableProducts ?? [])];
    if (user.isLinePrechecker) products.push('回線前確');
    if (user.isElecChecker) products.push('電気契確');
    return products.join('・');
  };

  // ヘッダー・フッターのテーマは displayViewMode ベース
  // （コンテンツのフェードと同期させるため）
  const isPrecheckModeActive = displayViewMode === 'precheck';
  const isElecModeActive = displayViewMode === 'elec';
  const isMineModeActive = displayViewMode === 'mine';
  const isDarkHeader = isPrecheckModeActive || isMineModeActive || isElecModeActive;

  const isPrecheckContext = viewMode === 'precheck' || (viewMode === 'others' && selectedMember === PRECHECKER_ASSIGNEE_NAME);
  const isPrecheckTheme = viewMode === 'precheck';
  const isElecContext = viewMode === 'elec' || (viewMode === 'others' && selectedMember === ELEC_ASSIGNEE_NAME);
  const isElecTheme = viewMode === 'elec';

  const headerBgClass = isElecModeActive ? 'header-gradient-pink' : isPrecheckModeActive ? 'header-gradient-teal' : isMineModeActive ? 'header-gradient-blue' : (isDarkMode ? 'header-dark-fade border-b border-white/10' : 'header-white-fade border-b border-slate-200/80');
  const headerTextClass = isDarkHeader ? 'text-white' : (isDarkMode ? 'text-[#0193be]' : 'text-[#0193be]');
  
  const searchIconClass = isDarkHeader ? 'text-white/80 hover:text-white' : (isDarkMode ? 'text-[#0193be]/70 hover:text-[#0193be]' : 'text-[#0193be]/60 hover:text-[#0193be]');
  
  const adminButtonClass = isDarkHeader
    ? 'text-white/80 hover:bg-white/15 hover:text-white rounded-lg'
    : (isDarkMode ? 'text-slate-400 hover:bg-slate-700 hover:text-slate-200 rounded-lg' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 rounded-lg');

  const userMenuButtonClass = isDarkHeader
    ? 'text-white hover:bg-white/15 rounded-lg'
    : (isDarkMode ? 'text-[#0193be] hover:bg-slate-700 rounded-lg' : 'text-[#0193be] hover:bg-slate-100 rounded-lg');

  const userMenuAvatarBgClass = isDarkHeader ? 'bg-white/25' : (isDarkMode ? 'bg-slate-700' : 'bg-slate-100');

  const footerClasses = isPrecheckModeActive 
    ? 'header-gradient-teal text-white border-white/20' 
    : isMineModeActive 
    ? 'header-gradient-blue text-white border-white/20'
    : isElecModeActive
    ? 'header-gradient-pink text-white border-white/20'
    : (isDarkMode ? 'header-dark-fade text-[#0193be]/80 border-white/10' : 'header-white-fade text-[#0193be]/80 border-slate-200');
  
  const hasExtraTab = !!(currentUser.isLinePrechecker || currentUser.isElecChecker);
  const contentContainerClasses = hasExtraTab
    ? `transition-colors duration-500 ${isDarkMode ? 'bg-[#1a1f2e] border-[#2c3850]' : 'bg-white/95'} backdrop-blur-sm shadow-md border-x border-b ${isDarkMode ? 'border-[#2c3850]' : 'border-slate-200/80'} rounded-b-xl ${
        viewMode === 'mine' ? 'rounded-tr-xl' : (viewMode === 'others' ? 'rounded-tl-xl' : '')
      }`
    : `transition-colors duration-500 ${isDarkMode ? 'bg-[#1a1f2e]' : 'bg-white/95'} backdrop-blur-sm shadow-md border-x border-b ${isDarkMode ? 'border-[#2c3850]' : 'border-slate-200/80'} rounded-b-xl ${
        viewMode === 'mine' ? 'rounded-tr-xl' : 'rounded-tl-xl'
      }`;


  return (
    <div className={`min-h-screen font-sans page-bg ${isDarkMode ? 'page-bg-dark' : 'page-bg-light'}`}>
      {/* ノートの音声を、ノートを閉じたあとも鳴らし続ける小さなプレーヤー */}
      <NoteAudioMiniPlayer isDarkMode={isDarkMode} onOpenNote={openNoteById} />
      <header className={`sticky top-0 z-20 relative overflow-visible ${isDarkHeader ? 'shadow-lg' : 'shadow-sm'}`}
        style={{ ...(isDarkHeader ? { boxShadow: '0 4px 20px rgba(0,0,0,0.15), 0 1px 4px rgba(0,0,0,0.1)' } : {}), ['--dk-header-ring' as any]: isElecModeActive ? '#183260' : isPrecheckModeActive ? '#094b45' : isMineModeActive ? '#0a4862' : '#161b27' }}
      >
        {/* ── ヘッダー背景レイヤー（opacity で切り替え） ── */}
        <div aria-hidden="true" className="absolute inset-0 pointer-events-none">
          {/* white（others） */}
          <div className="absolute inset-0 header-white-fade transition-opacity duration-500" style={{ opacity: displayViewMode === 'others' && !isDarkMode ? 1 : 0 }} />
          {/* dark（others・ダークモード） */}
          <div className="absolute inset-0 header-dark-fade transition-opacity duration-500" style={{ opacity: displayViewMode === 'others' && isDarkMode ? 1 : 0 }} />
          {/* blue（mine） */}
          <div className="absolute inset-0 header-gradient-blue transition-opacity duration-500" style={{ opacity: displayViewMode === 'mine' ? 1 : 0 }} />
          {/* teal（precheck） */}
          <div className="absolute inset-0 header-gradient-teal transition-opacity duration-500" style={{ opacity: displayViewMode === 'precheck' ? 1 : 0 }} />
          {/* pink（elec） */}
          <div className="absolute inset-0 header-gradient-pink transition-opacity duration-500" style={{ opacity: displayViewMode === 'elec' ? 1 : 0 }} />
          {/* グロー装飾（dark header 時） */}
          <div className="absolute inset-0 transition-opacity duration-500" style={{ opacity: isDarkHeader ? 0.15 : 0, background: 'radial-gradient(ellipse at 50% -20%, rgba(255,255,255,0.5) 0%, transparent 60%)' }} />
        </div>
        {/* スマホ幅では2段にする(1段目=ロゴとアイコン / 2段目=検索) */}
        <div data-app-header className="relative px-4 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-4 max-sm:flex-wrap max-sm:gap-x-1 max-sm:gap-y-2">
          <div className="flex-shrink-0 flex items-end gap-2 max-sm:mr-auto">
            <h1
              className={`text-5xl max-sm:text-3xl font-bold font-inconsolata transition-colors duration-500 cursor-pointer select-none ${headerTextClass}`}
              onClick={() => {
                // 再生中でも押せる(連打できる)。新しく始まったアニメーションが、再生中のものに置き換わる
                // 3連打カウント（0.6秒以内の連続クリック）
                logoClickCountRef.current += 1;
                if (logoClickTimerRef.current) clearTimeout(logoClickTimerRef.current);
                // 営業実績ボードを開く・閉じる（連打の1回目だけ。2回目・3回目では切り替えない）
                if (logoClickCountRef.current === 1) setIsSalesBoardOpen(v => !v);

                if (logoClickCountRef.current >= 3) {
                  // 3連打：フライアニメーション
                  logoClickCountRef.current = 0;
                  startLogoAnimation('fly');
                } else {
                  // リセットタイマー（0.6秒以内に次クリックがなければカウントリセット）
                  logoClickTimerRef.current = setTimeout(() => {
                    logoClickCountRef.current = 0;
                    // たまに(8回に1回くらい)、いつもと違うアニメーションにする
                    // 出ないときは、通常の波打ちアニメーション（1〜2回目のクリックで発火）
                    startLogoAnimation(pickRareLogoAnimation() ?? 'wave');
                  }, 600);
                }
              }}
              title={isSalesBoardOpen ? '営業実績ボードを閉じる' : '営業実績ボードを開く'}
              aria-expanded={isSalesBoardOpen}
              aria-controls="sales-board-accordion"
            >
              {'Mykonos'.split('').map((char, i) => {
                // フライ用：文字ごとにランダムな飛び先を固定シードで生成
                const flyAngles  = [210, 45, 310, 130, 260, 20, 170];
                const flyDists   = [180, 220, 160, 240, 190, 210, 170];
                const flyRots    = ['-180deg', '135deg', '-270deg', '200deg', '-150deg', '240deg', '-200deg'];
                const rad = (flyAngles[i] * Math.PI) / 180;
                const tx = Math.round(Math.cos(rad) * flyDists[i]);
                const ty = Math.round(Math.sin(rad) * flyDists[i]);

                if (isLogoFlying) {
                  return (
                    <span
                      key={`${logoAnimKey}-${i}`}
                      className="logo-char-fly"
                      style={{
                        '--fly-tx': `${tx}px`,
                        '--fly-ty': `${ty}px`,
                        '--fly-rot': flyRots[i],
                        animationDelay: `${i * 80}ms`,
                      } as React.CSSProperties}
                    >
                      {char}
                    </span>
                  );
                }
                if (logoRare) {
                  return (
                    <span key={`${logoAnimKey}-${i}`} data-logo-rare={logoRare} className={rareCharClass(logoRare)} style={rareCharStyle(i, 'Mykonos'.length)}>{char}</span>
                  );
                }
                return (
                  <span
                    key={`${logoAnimKey}-${i}`}
                    className={isLogoWaving ? 'logo-char-wave' : ''}
                    style={isLogoWaving ? { animationDelay: `${i * 60}ms` } : undefined}
                  >
                    {char}
                  </span>
                );
              })}
            </h1>
            <span className={`text-xs font-inconsolata transition-colors duration-500 max-sm:hidden ${isDarkHeader ? 'text-white/60' : 'text-[#0193be]/50'}`}>{appVersion}</span>
          </div>

          <div className="flex items-center gap-4 max-sm:contents">
            <div className="relative w-72 max-sm:order-last max-sm:w-full" ref={searchRef}>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      if (searchSuggestIndex >= 0 && searchResultsList[searchSuggestIndex]) {
                        handleSearchResultClick(searchResultsList[searchSuggestIndex]);
                      } else {
                        handleSearch();
                      }
                    } else if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setSearchSuggestIndex(prev => Math.min(prev + 1, searchResultsList.length - 1));
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setSearchSuggestIndex(prev => Math.max(prev - 1, -1));
                    } else if (e.key === 'Escape') {
                      setIsSearchFocused(false);
                      setSearchSuggestIndex(-1);
                    }
                  }}
                  onFocus={() => setIsSearchFocused(true)}
                  placeholder="顧客ID・申込番号・メンバー名・ノートで検索..."
                  className={`w-full pl-4 pr-10 py-2 border ${isDarkMode && !isDarkHeader ? 'border-slate-600 bg-[#0f1623] text-[#0193be] placeholder-slate-500' : 'border-slate-300 text-[#0193be]'} rounded-lg shadow-sm focus:ring-[#0193be] focus:border-[#0193be] transition`}
                />
                <button 
                  onClick={handleSearch} 
                  className={`absolute inset-y-0 right-0 flex items-center pr-3 transition-colors ${searchIconClass}`}
                  aria-label="Search"
                >
                  <MagnifyingGlassIcon className="w-5 h-5" />
                </button>
                {isSearchFocused && searchResultsList.length > 0 && (
                  <ul className={`absolute z-[200] mt-1 w-full ${isDarkMode ? 'bg-[#1a2035] border-slate-700' : 'bg-white border-slate-200'} rounded-xl shadow-xl border max-h-80 overflow-auto`}>
                    {searchResultsList.map((item, index) => {
                      const extItem = item as SearchResultItem & { _count?: number; _assignee?: string };
                      const isHighlighted = index === searchSuggestIndex;
                      const userData = item.type === 'user' ? (item as any).user as User : null;
                      return (
                        <li key={`${item.type}-${item.value}-${index}`}>
                          <button
                            onMouseEnter={() => setSearchSuggestIndex(index)}
                            onClick={() => handleSearchResultClick(item)}
                            className={`w-full text-left px-4 py-2.5 transition flex items-center gap-3 ${
                              isHighlighted ? 'bg-[#0193be]/10' : (isDarkMode ? 'hover:bg-slate-700/50' : 'hover:bg-slate-50')
                            } ${index === 0 ? 'rounded-t-xl' : ''} ${index === searchResultsList.length - 1 ? 'rounded-b-xl' : `border-b ${isDarkMode ? 'border-slate-700' : 'border-slate-100'}`}`}
                          >
                            {item.type === 'customer' ? (() => {
                              const ext = item as SearchResultItem & { _count?: number; _assignee?: string; _activeCount?: number; _completedCount?: number; _allCompleted?: boolean };
                              return (
                                <>
                                  <div className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${item.isDeleted ? 'bg-slate-100' : 'bg-blue-50'}`}>
                                    <MagnifyingGlassIcon className={`w-4 h-4 ${item.isDeleted ? 'text-slate-400' : 'text-[#0193be]'}`} />
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div data-search-suggest-title className={`font-medium truncate ${item.isDeleted ? 'text-slate-400 line-through' : 'text-[#0193be]'}`}>{item.appNumber && !item.isDeleted ? item.appNumber : item.value}</div>
                                    <div className="text-xs text-slate-400 flex items-center gap-2 flex-wrap">
                                      {item.appNumber && (item.isDeleted ? <span>申込番号: {item.appNumber}</span> : <span>顧客ID: {item.value}</span>)}
                                      {ext._assignee && <span>担当: {ext._assignee}</span>}
                                      {!item.isDeleted && ext._activeCount !== undefined && ext._activeCount > 0 && (
                                        <span className="text-blue-500">追客中 {ext._activeCount}件</span>
                                      )}
                                      {!item.isDeleted && ext._completedCount !== undefined && ext._completedCount > 0 && (
                                        <span className="text-green-500">完了 {ext._completedCount}件</span>
                                      )}
                                      {item.isDeleted && ext._count !== undefined && ext._count > 0 && (
                                        <span className="text-slate-400">{ext._count}件</span>
                                      )}
                                    </div>
                                  </div>
                                  {item.isDeleted ? (
                                    <span data-search-suggest-deleted className="flex-shrink-0 text-xs bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full" title="前の日までに完了した案件、または削除した案件です(見るだけ)">完了・削除済み</span>
                                  ) : item.appNumber ? (
                                    <span data-search-suggest-app className="flex-shrink-0 text-xs bg-amber-50 text-amber-700 px-2 py-0.5 rounded-full">申込番号</span>
                                  ) : ext._allCompleted ? (
                                    <span className="flex-shrink-0 text-xs bg-green-50 text-green-600 px-2 py-0.5 rounded-full">完了済み</span>
                                  ) : (
                                    <span className="flex-shrink-0 text-xs bg-blue-50 text-[#0193be] px-2 py-0.5 rounded-full">顧客ID</span>
                                  )}
                                </>
                              );
                            })() : item.type === 'note' ? (
                              <>
                                <div className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center bg-sky-50">
                                  <NotebookIcon className="w-4 h-4 text-[#0193be]" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div data-search-suggest-title className="font-medium text-[#0193be] truncate">{item.value}</div>
                                  <div className="text-xs text-slate-400 truncate">
                                    {item.noteHit === 'body' && item.noteSnippet
                                      ? item.noteSnippet
                                      : <>{item.note?.owner && <span>作成: {item.note.owner}</span>}</>}
                                  </div>
                                </div>
                                <span data-search-suggest-note className="flex-shrink-0 text-xs bg-sky-50 text-sky-700 px-2 py-0.5 rounded-full" title="ノートです(押すと、Mikonote でこのノートを開きます)">ノート</span>
                              </>
                            ) : (
                              <>
                                <div className="flex-shrink-0 w-8 h-8 rounded-full overflow-hidden ring-2 ring-slate-200">
                                  {userData?.profilePicture ? (
                                    <img src={userData.profilePicture} alt={item.value} className="w-full h-full object-cover" />
                                  ) : (
                                    <div className="w-full h-full bg-slate-100 flex items-center justify-center">
                                      <UserIcon className="w-4 h-4 text-slate-400" />
                                    </div>
                                  )}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="font-medium text-[#0193be] truncate">{item.value}</div>
                                  <div className="text-xs text-slate-400">
                                    {userData && <span>{userData.availabilityStatus}</span>}
                                    {extItem._count !== undefined && <span className="ml-2">追客中 {extItem._count}件</span>}
                                  </div>
                                </div>
                                <span className="flex-shrink-0 text-xs bg-green-50 text-green-600 px-2 py-0.5 rounded-full">メンバー</span>
                              </>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
            </div>

            {/* ノートボタン */}
            <button
              onClick={() => { setNotesInitialId(null); setIsNotesOpen(true); }}
              className={`relative p-2 rounded-full transition-colors duration-500 ${adminButtonClass}`}
              title={notesApi.commonRequestBadge > 0 ? `ノート(共有フォルダへの申請が${notesApi.commonRequestBadge}件あります)` : notesApi.pendingEditRequests.length > 0 ? `ノート(共同編集の申請が${notesApi.pendingEditRequests.length}件あります)` : notesApi.newShareBadgeCount > 0 ? `ノート(まだ開いていない・編集された、またはピン留めした共有ノートが${notesApi.newShareBadgeCount}件あります)` : 'ノート'}
            >
              <NotebookIcon className="w-6 h-6" />
              {/* 数字 = まだ確認していないアナウンス + 自分あてに共有されて、まだ開いていないノート + 自分が承認できる共同編集の申請 */}
              {notesApi.unreadAnnouncements.length + notesApi.newShareBadgeCount + notesApi.pendingEditRequests.length + notesApi.commonRequestBadge > 0 && (
                <span data-notes-badge className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#0193be] px-1 text-xs font-semibold text-white ring-2 ring-white animate-badge-pop">
                  {notesApi.unreadAnnouncements.length + notesApi.newShareBadgeCount + notesApi.pendingEditRequests.length + notesApi.commonRequestBadge > 9 ? '9+' : notesApi.unreadAnnouncements.length + notesApi.newShareBadgeCount + notesApi.pendingEditRequests.length + notesApi.commonRequestBadge}
                </span>
              )}
            </button>

            {/* メンバーコメントボタン */}
            {(() => {
              const commentedUsers = users
                .filter(u => u.comment && u.comment.trim() !== '')
                .sort((a, b) => {
                  const dateA = a.commentUpdatedAt ? new Date(a.commentUpdatedAt) : new Date(0);
                  const dateB = b.commentUpdatedAt ? new Date(b.commentUpdatedAt) : new Date(0);
                  return dateB.getTime() - dateA.getTime();
                });
              return (
                <div className="relative">
                  <button
                    ref={commentButtonRef}
                    onClick={() => {
                      const now = Date.now();
                      setLastReadCommentAt(now);
                      localStorage.setItem('lastReadCommentAt', String(now));
                      setIsCommentPopupOpen(prev => {
                        if (!prev) {
                          // 開くときに自分の現在のポストをセット
                          const me = users.find(u => u.name === currentUser.name);
                          setInlinePostText(me?.comment ?? '');
                        }
                        return !prev;
                      });
                    }}
                    className={`relative p-2 rounded-full transition-colors duration-500 ${adminButtonClass} ${mikoposMentioned ? (isDarkMode ? '!text-[#0f1b3d] hover:brightness-110' : '!text-white hover:brightness-110') : ''} ${mikoposOpenQuestion ? 'mikopos-question-blink' : ''}`}
                    style={mikoposMentioned ? { background: 'linear-gradient(135deg, #f472b6 0%, #a855f7 50%, #6366f1 100%)' } : undefined}
                    title={mikoposOpenQuestion ? 'ミコポス(まだ解決していない質問があります)' : mikoposMentioned ? 'ミコポス(あなたが呼ばれています)' : 'ミコポス'}
                    data-mikopos-question={mikoposOpenQuestion ? '' : undefined}
                    aria-expanded={isCommentPopupOpen}
                    data-mikopos-mentioned={mikoposMentioned ? '' : undefined}
                  >
                    {/* @自分 と呼ばれている未読がある間は、背景を Mikopos の色(ピンク〜紫)にして、アイコンは白(暗い画面ではダークネイビー)にする */}
                    <SpeechBubbleIcon className="w-6 h-6" />
                    {/* 未読バッジ：前回既読後に更新されたコメント＋リプライの件数を表示 */}
                    {(() => {
                      if (mikopos.available) {
                        const myPostIds = new Set(mikopos.posts.filter(p => p.author === currentUser?.name).map(p => p.id));
                        const count =
                          mikopos.posts.filter(p => p.author !== currentUser?.name && new Date(p.createdAt).getTime() > lastReadCommentAt).length +
                          mikopos.replies.filter(r => r.author !== currentUser?.name && myPostIds.has(r.postId) && new Date(r.createdAt).getTime() > lastReadCommentAt).length;
                        return count > 0 ? (
                          <span
                            className={`absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-xs font-semibold ${mikoposMentioned ? (isDarkMode ? 'bg-[#0f1b3d] text-white' : 'bg-white text-[#a855f7] shadow') : 'bg-[#0193be] text-white'}`}
                          >
                            {count > 99 ? '99+' : count}
                          </span>
                        ) : null;
                      }
                      const unreadComments = commentedUsers.filter(u =>
                        u.commentUpdatedAt &&
                        new Date(u.commentUpdatedAt).getTime() > lastReadCommentAt &&
                        u.name !== currentUser?.name  // 自分のポストは未読にカウントしない
                      ).length;
                      const unreadReplies = commentReplies.filter(r => {
                        if (new Date(r.createdAt).getTime() <= lastReadCommentAt) return false;
                        if (r.author === currentUser?.name) return false;  // 自分のリプライは除外
                        // 対象ユーザーのコメント更新日時より前のリプライは除外
                        const targetUser = commentedUsers.find(u => u.name === r.userName);
                        if (targetUser?.commentUpdatedAt && r.createdAt < targetUser.commentUpdatedAt) return false;
                        return true;
                      }).length;
                      const unreadCount = unreadComments + unreadReplies;
                      return unreadCount > 0 ? (
                        <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#0193be] px-1 text-xs font-semibold text-white ring-2 ring-white animate-badge-pop">
                          {unreadCount}
                        </span>
                      ) : null;
                    })()}
                  </button>
                  {isCommentPopupOpen && (() => {
                    const rect = commentButtonRef.current?.getBoundingClientRect();
                    const top = rect ? rect.bottom + 8 : 60;
                    return createPortal(
                      <div
                        ref={commentPopupRef}
                        data-mikopos-panel
                        className="fixed z-[200] flex flex-col animate-fade-in-up"
                        style={{
                          top, right: 16,
                          width: 'min(26rem, calc(100vw - 32px))',
                          maxHeight: '78vh',
                          borderRadius: '24px',
                          overflow: 'hidden',
                          boxShadow: '0 24px 60px -8px rgba(0,0,0,0.28), 0 0 0 1px rgba(255,255,255,0.1)',
                          background: isDarkMode ? '#1e1b2e' : '#fff',
                        }}
                      >
                        {/* ── ヘッダー ── */}
                        <div data-mikopos-header className="flex-shrink-0 relative overflow-hidden" style={{
                          background: 'linear-gradient(135deg, #f472b6 0%, #a855f7 50%, #6366f1 100%)',
                          padding: '16px 18px 14px',
                        }}>
                          <div className="absolute rounded-full" style={{ width: 120, height: 120, top: -45, right: -30, background: 'radial-gradient(circle, rgba(255,255,255,0.22) 0%, transparent 70%)' }} />
                          <div className="absolute rounded-full" style={{ width: 70, height: 70, bottom: -28, left: -16, background: 'radial-gradient(circle, rgba(255,255,255,0.15) 0%, transparent 70%)' }} />
                          <div className="relative flex justify-between items-center">
                            {/* 吹き出しアイコン + ロゴ + 件数。開くたびにアニメーションが流れる(components/MikoposLogo.tsx) */}
                            <MikoposLogo count={mikopos.available ? mikopos.posts.length : commentedUsers.length} />
                            <button
                              onClick={() => setIsCommentPopupOpen(false)}
                              className="flex items-center justify-center rounded-full text-white transition-colors"
                              style={{ width: 32, height: 32, background: 'rgba(255,255,255,0.2)', flexShrink: 0 }}
                            >
                              <XMarkIcon className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {mikopos.available ? (
                          <MikoposTimeline
                            api={mikopos}
                            me={currentUser}
                            users={users}
                            isDarkMode={isDarkMode}
                            onOpenProfile={(name) => {
                              if (name === currentUser.name) handleViewModeChange('mine');
                              else handleViewModeChange('others', name);
                              setIsCommentPopupOpen(false);
                            }}
                            onLatestBodyChange={(body) => { void handleSaveComment(body); }}
                            onPosted={(buttonEl) => { if (buttonEl) firePostAnimation(buttonEl); }}
                            onLike={(post, buttonEl) => { void handleToggleLike(post.author, buttonEl, post.id); }}
                          />
                        ) : (<>
                        {/* ── インライン投稿エリア ── */}
                        {(() => {
                          const myComment = users.find(u => u.name === currentUser.name)?.comment ?? '';
                          const remaining = 120 - inlinePostText.length;
                          const isNear = remaining <= 20;
                          const isOver = remaining < 0;
                          const handleInlinePost = async (buttonEl?: HTMLElement | null) => {
                            if (inlinePostSaving || isOver) return;
                            if (buttonEl) firePostAnimation(buttonEl);
                            setInlinePostSaving(true);
                            await handleSaveComment(inlinePostText);
                            setInlinePostText('');  // ポスト後に入力欄をクリア
                            setInlinePostSaving(false);
                          };
                          return (
                            <div style={{
                              padding: '12px 14px',
                              background: isDarkMode ? '#1a1630' : '#fff',
                              borderBottom: isDarkMode ? '1px solid rgba(168,85,247,0.15)' : '1px solid rgba(168,85,247,0.1)',
                            }}>
                              {/* アバター＋入力欄 横並び */}
                              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                                {/* アバター */}
                                <div style={{ flexShrink: 0, marginTop: 2 }}>
                                  {currentUserWithData?.profilePicture ? (
                                    <img src={currentUserWithData.profilePicture} alt={currentUser.name}
                                      style={{ width: 34, height: 34, borderRadius: '50%', objectFit: 'cover', boxShadow: '0 1px 4px rgba(0,0,0,0.15)' }} />
                                  ) : (
                                    <div style={{ width: 34, height: 34, borderRadius: '50%', background: 'linear-gradient(135deg,#c084fc,#818cf8)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 1px 4px rgba(0,0,0,0.15)' }}>
                                      <UserIcon className="w-4 h-4 text-white" />
                                    </div>
                                  )}
                                </div>
                                {/* テキストエリア＋送信 */}
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{
                                    position: 'relative',
                                    background: isDarkMode ? '#231b3a' : '#f8f6ff',
                                    border: isDarkMode ? '1.5px solid rgba(168,85,247,0.3)' : '1.5px solid rgba(168,85,247,0.2)',
                                    borderRadius: 14,
                                    overflow: 'hidden',
                                  }}>
                                    <textarea
                                      value={inlinePostText}
                                      onChange={e => setInlinePostText(e.target.value)}
                                      onKeyDown={e => {
                                        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); handleInlinePost(document.querySelector<HTMLElement>('[data-inline-post-btn]')); }
                                      }}
                                      maxLength={120}
                                      rows={2}
                                      placeholder={myComment ? myComment : 'ポストする…'}
                                      style={{
                                        width: '100%', display: 'block',
                                        padding: '8px 10px 24px',
                                        fontSize: 13, lineHeight: 1.6,
                                        color: isDarkMode ? '#e2e8f0' : '#1e293b',
                                        background: 'transparent',
                                        outline: 'none', border: 'none', resize: 'none',
                                        fontFamily: 'inherit',
                                      }}
                                    />
                                    {/* 文字カウンター */}
                                    <span style={{
                                      position: 'absolute', bottom: 6, right: 10,
                                      fontSize: 10, fontWeight: 600,
                                      color: isOver ? '#ef4444' : isNear ? '#f59e0b' : (isDarkMode ? '#6b7280' : '#94a3b8'),
                                      pointerEvents: 'none',
                                    }}>{remaining}</span>
                                  </div>
                                  {/* ボタン行 */}
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 7 }}>
                                    {/* クリアボタン（現在のポストがある場合） */}
                                    {myComment && (
                                      <button
                                        onClick={() => handleSaveComment('')}
                                        style={{ fontSize: 11, color: isDarkMode ? '#6b7280' : '#94a3b8', background: 'none' }}
                                      >削除</button>
                                    )}
                                    <div style={{ flex: 1 }} />
                                    {/* ポストボタン */}
                                    <button
                                      data-inline-post-btn=""
                                      onClick={e => handleInlinePost(e.currentTarget)}
                                      disabled={inlinePostSaving || isOver || inlinePostText.trim() === myComment.trim()}
                                      style={{
                                        display: 'flex', alignItems: 'center', gap: 5,
                                        padding: '5px 14px', borderRadius: 20,
                                        fontSize: 12, fontWeight: 700, color: '#fff',
                                        background: (inlinePostSaving || isOver || inlinePostText.trim() === myComment.trim())
                                          ? (isDarkMode ? '#3a3050' : '#d1d5db')
                                          : 'linear-gradient(135deg,#f472b6,#a855f7,#6366f1)',
                                        boxShadow: (inlinePostSaving || isOver || inlinePostText.trim() === myComment.trim())
                                          ? 'none' : '0 2px 8px rgba(168,85,247,0.35)',
                                        transition: 'all 0.15s',
                                      }}
                                    >
                                      {inlinePostSaving ? '投稿中…' : 'ポスト'}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })()}

                        {/* ── カードリスト ── */}
                        <div className="overflow-y-auto flex-1" style={{ background: isDarkMode ? '#16122a' : '#f0f2f8' }}>
                          {commentedUsers.length > 0 ? (
                            <ul style={{ padding: '14px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                              {commentedUsers.map(u => {
                                const userReplies = commentReplies.filter(r => {
                                  if (r.userName !== u.name) return false;
                                  if (u.commentUpdatedAt && r.createdAt < u.commentUpdatedAt) return false;
                                  return true;
                                });
                                const isReplyOpen = expandedReplyUser === u.name;
                                const replyText = replyInputs[u.name] ?? '';
                                const likers = commentReactions
                                  .filter(r => {
                                    if (r.userName !== u.name) return false;
                                    if (u.commentUpdatedAt && r.createdAt < u.commentUpdatedAt) return false;
                                    return true;
                                  })
                                  .map(r => r.reactor);
                                const isLikedByMe = likers.includes(currentUser.name);
                                return (
                                  <li key={u.name} style={{
                                    background: isDarkMode ? '#2a2440' : '#ffffff',
                                    borderRadius: 18,
                                    boxShadow: isDarkMode ? '0 2px 12px rgba(0,0,0,0.3)' : '0 2px 12px rgba(100,80,200,0.08)',
                                    overflow: 'hidden',
                                    border: isDarkMode ? '1px solid rgba(168,85,247,0.18)' : '1px solid rgba(168,85,247,0.08)',
                                  }}>
                                    {/* ── カードヘッダー（クリックでプロフィールへ） ── */}
                                    <button
                                      onClick={() => {
                                        if (u.name === currentUser.name) {
                                          handleViewModeChange('mine');
                                        } else {
                                          handleViewModeChange('others', u.name);
                                        }
                                        setIsCommentPopupOpen(false);
                                      }}
                                      className="w-full text-left transition-colors"
                                      style={{ padding: '13px 14px 10px', display: 'block' }}
                                    >
                                      {/* アバター＋名前＋時刻 */}
                                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                                        <div style={{ position: 'relative', flexShrink: 0 }}>
                                          {u.profilePicture ? (
                                            <img src={u.profilePicture} alt={u.name} style={{ width: 40, height: 40, borderRadius: '50%', objectFit: 'cover', boxShadow: '0 2px 8px rgba(0,0,0,0.12)' }} />
                                          ) : (
                                            <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'linear-gradient(135deg,#c084fc,#818cf8)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 8px rgba(0,0,0,0.12)' }}>
                                              <UserIcon className="w-5 h-5 text-white" />
                                            </div>
                                          )}
                                          <span className={`absolute bottom-0 right-0 block h-3 w-3 rounded-full ring-2 ring-white ${AVAILABILITY_STATUS_STYLES[u.availabilityStatus]?.bg ?? 'bg-slate-400'}`} />
                                        </div>
                                        <div style={{ flex: 1, minWidth: 0 }}>
                                          <span style={{ display: 'block', fontWeight: 700, fontSize: 14, color: isDarkMode ? '#e2e8f0' : '#1e293b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.name}</span>
                                          {u.commentUpdatedAt && (
                                            <span style={{ fontSize: 11, color: '#94a3b8' }}>{formatRelativeTime(u.commentUpdatedAt)}</span>
                                          )}
                                        </div>

                                      </div>
                                      {/* ポスト本文 */}
                                      <div style={{
                                        background: isDarkMode ? 'linear-gradient(135deg, #2d1f4a 0%, #1e2a4a 100%)' : 'linear-gradient(135deg, #fdf4ff 0%, #eff6ff 100%)',
                                        borderRadius: 12,
                                        padding: '10px 13px',
                                        border: isDarkMode ? '1px solid rgba(168,85,247,0.25)' : '1px solid rgba(168,85,247,0.12)',
                                      }}>
                                        <p style={{ fontSize: 13.5, color: isDarkMode ? '#d4c8f0' : '#1e293b', lineHeight: 1.7, wordBreak: 'break-all', margin: 0 }}>{u.comment}</p>
                                      </div>
                                    </button>

                                    {/* ── アクションバー ── */}
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 14px 10px' }} onClick={e => e.stopPropagation()}>
                                      {/* いいねボタン */}
                                      <button
                                        onClick={e => handleToggleLike(u.name, e.currentTarget)}
                                        title={likers.length > 0 ? likers.join(', ') : 'いいね'}
                                        style={{
                                          display: 'flex', alignItems: 'center', gap: 5,
                                          padding: '5px 13px', borderRadius: 20,
                                          fontSize: 12, fontWeight: 600,
                                          background: isLikedByMe || likingUsers.has(u.name) ? '#fff0f3' : (isDarkMode ? '#2a2440' : '#f1f5f9'),
                                          color: isLikedByMe || likingUsers.has(u.name) ? '#f43f5e' : (isDarkMode ? '#94a3b8' : '#64748b'),
                                          border: `1px solid ${isLikedByMe || likingUsers.has(u.name) ? 'rgba(244,63,94,0.25)' : 'transparent'}`,
                                          transition: 'all 0.15s',
                                        }}
                                      >
                                        {isLikedByMe || likingUsers.has(u.name)
                                          ? <HeartSolidIcon className="w-3.5 h-3.5" />
                                          : <HeartIcon className="w-3.5 h-3.5" />
                                        }
                                        {likers.length > 0 && likers.length}
                                      </button>
                                      {/* 返信ボタン */}
                                      {!isReplyOpen && (
                                        <button
                                          onClick={e => { e.stopPropagation(); setExpandedReplyUser(u.name); }}
                                          style={{
                                            display: 'flex', alignItems: 'center', gap: 5,
                                            padding: '5px 13px', borderRadius: 20,
                                            fontSize: 12, fontWeight: 600,
                                            background: isDarkMode ? '#2a2440' : '#f1f5f9', color: isDarkMode ? '#94a3b8' : '#64748b',
                                            transition: 'all 0.15s',
                                          }}
                                        >
                                          <SpeechBubbleIcon className="w-3.5 h-3.5" />
                                          返信{userReplies.length > 0 && <span style={{ fontWeight: 700, marginLeft: 2 }}>{userReplies.length}</span>}
                                        </button>
                                      )}
                                    </div>

                                    {/* ── リプライ一覧 ── */}
                                    {userReplies.length > 0 && (
                                      <div style={{ margin: '0 12px 10px', borderRadius: 12, background: isDarkMode ? '#231b3a' : '#f8f6ff', border: isDarkMode ? '1px solid rgba(168,85,247,0.2)' : '1px solid rgba(168,85,247,0.1)', overflow: 'hidden' }}>
                                        {userReplies.map((reply, idx) => (
                                          <div key={reply.id} style={{
                                            display: 'flex', alignItems: 'flex-start', gap: 10,
                                            padding: '9px 12px',
                                            borderTop: idx > 0 ? '1px solid rgba(168,85,247,0.08)' : 'none',
                                          }}>
                                            <div style={{ width: 3, alignSelf: 'stretch', borderRadius: 4, flexShrink: 0, background: 'linear-gradient(180deg,#c084fc,#818cf8)', marginTop: 1 }} />
                                            <div style={{ flex: 1, minWidth: 0 }}>
                                              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginBottom: 2 }}>
                                                <span style={{ fontSize: 12, fontWeight: 700, color: isDarkMode ? '#c4b5fd' : '#4c1d95' }}>{reply.author}</span>
                                                <span style={{ fontSize: 11, color: '#94a3b8' }}>{formatRelativeTime(reply.createdAt)}</span>
                                              </div>
                                              <p style={{ fontSize: 12.5, color: isDarkMode ? '#a5b4fc' : '#3730a3', lineHeight: 1.6, wordBreak: 'break-all', margin: 0 }}>{reply.body}</p>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    )}

                                    {/* ── リプライ入力 ── */}
                                    {isReplyOpen && (
                                      <div style={{ padding: '2px 12px 12px' }} onClick={e => e.stopPropagation()}>
                                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', background: isDarkMode ? '#1e1a30' : '#f8f6ff', border: isDarkMode ? '1.5px solid rgba(168,85,247,0.35)' : '1.5px solid rgba(168,85,247,0.25)', borderRadius: 14, padding: '6px 8px 6px 12px' }}>
                                          <input
                                            type="text"
                                            value={replyText}
                                            onChange={e => setReplyInputs(prev => ({ ...prev, [u.name]: e.target.value }))}
                                            onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); handleSendReply(u.name, e.currentTarget.parentElement?.querySelector<HTMLElement>('[data-reply-send]')); } }}
                                            maxLength={100}
                                            placeholder="返信する…"
                                            style={{ flex: 1, fontSize: 12.5, color: isDarkMode ? '#e2e8f0' : '#1e293b', background: 'transparent', outline: 'none', border: 'none' }}
                                            autoFocus
                                            onClick={e => e.stopPropagation()}
                                          />
                                          <button
                                            data-reply-send=""
                                            onClick={e => { e.stopPropagation(); handleSendReply(u.name, e.currentTarget); }}
                                            disabled={!replyText.trim()}
                                            style={{
                                              fontSize: 12, fontWeight: 700, color: '#fff',
                                              padding: '5px 12px', borderRadius: 10, flexShrink: 0,
                                              background: replyText.trim() ? 'linear-gradient(135deg,#a855f7,#6366f1)' : '#cbd5e1',
                                              boxShadow: replyText.trim() ? '0 2px 8px rgba(168,85,247,0.3)' : 'none',
                                              transition: 'all 0.15s',
                                            }}
                                          >送信</button>
                                          <button
                                            onClick={e => { e.stopPropagation(); setExpandedReplyUser(null); }}
                                            style={{ width: 26, height: 26, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', flexShrink: 0, background: 'transparent' }}
                                          ><XMarkIcon className="w-3.5 h-3.5" /></button>
                                        </div>
                                      </div>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '52px 0', color: isDarkMode ? '#6b7280' : '#94a3b8' }}>
                              <SpeechBubbleIcon className="w-10 h-10 mb-3 opacity-25" />
                              <p style={{ fontSize: 13, fontWeight: 500, margin: 0 }}>まだポストはありません</p>
                              <p style={{ fontSize: 11, marginTop: 4, color: '#cbd5e1', margin: '4px 0 0' }}>最初のポストをしよう！</p>
                            </div>
                          )}
                        </div>
                        </>)}
                      </div>,
                      document.body
                    );
                  })()}
                </div>
              );
            })()}

            {currentUser.isLoggedInAsAdmin && (
              <div className="relative">
                <button
                    onClick={() => setIsAdminMenuOpen(true)}
                    className={`p-2 rounded-full transition-colors duration-500 ${adminButtonClass}`}
                    title={currentUser.isSuperAdmin ? 'SA用メニュー' : '管理者用メニュー'}
                >
                    {currentUser.isSuperAdmin ? (
                      <StarIcon className="w-6 h-6" />
                    ) : (
                      <ShieldCheckIcon className="w-6 h-6" />
                    )}
                </button>
                {alerts.length > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-xs font-semibold text-white ring-2 ring-white">
                    {alerts.length}
                  </span>
                )}
              </div>
            )}
            <div className="relative" ref={userMenuRef}>
              <button 
                  onClick={() => setIsUserMenuOpen(prev => !prev)}
                  className={`flex items-center gap-2 text-sm p-1 rounded-full transition-colors duration-500 ${userMenuButtonClass}`}
                  aria-expanded={isUserMenuOpen}
                  aria-haspopup="true"
              >
                  <div className="relative flex-shrink-0">
                    {currentUserWithData?.profilePicture ? (
                        <img src={currentUserWithData.profilePicture} alt={currentUser.name} className="w-8 h-8 rounded-full object-cover"/>
                    ) : (
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center ${userMenuAvatarBgClass}`}>
                           <UserIcon className="w-5 h-5" />
                        </div>
                    )}
                    {(() => {
                        const status = currentUserWithData?.availabilityStatus || '非稼働';
                        const statusStyle = AVAILABILITY_STATUS_STYLES[status];
                        const ringColorClass = !isDarkMode ? 'ring-white'
                          : isElecModeActive ? 'ring-[#183260]' : isPrecheckModeActive ? 'ring-[#094b45]' : isMineModeActive ? 'ring-[#0a4862]' : 'ring-[#161b27]';
                        return (
                          <span 
                            className={`absolute top-0 right-0 block h-3 w-3 rounded-full ${statusStyle.bg} ring-[3px] ${ringColorClass}`}
                            title={`稼働ステータス: ${status}`}
                          />
                        )
                    })()}
                  </div>
                  <span
                    className={`text-lg pr-2 max-sm:hidden ${isCommitMissing && !isCommitPromptOpen ? 'commit-name-blink' : ''}`}
                    title={isCommitMissing ? '当日コミットが未入力です（マイメニューの「コミット」から入力できます）' : undefined}
                    data-commit-missing={isCommitMissing && !isCommitPromptOpen ? 'true' : undefined}
                  >{currentUser.name}</span>
                  {/* スマホでは名前を出さないので、代わりに赤い印を点滅させる */}
                  {isCommitMissing && !isCommitPromptOpen && (
                    <span className="sm:hidden commit-name-blink text-xs font-black pr-1" aria-label="当日コミットが未入力です">未入力</span>
                  )}
              </button>
              {isUserMenuOpen && (
                  <div 
                    className="absolute right-0 mt-2 w-56 origin-top-right rounded-md bg-white dark:bg-slate-800 shadow-lg ring-1 ring-black ring-opacity-5 dark:ring-white/10 focus:outline-none z-[200]"
                    role="menu" aria-orientation="vertical"
                  >
                      <div className="py-1" role="none">
                          <div className="px-4 pt-2 pb-1 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">稼働ステータス</div>
                          {AVAILABILITY_STATUS_OPTIONS.map(status => {
                              const statusStyles = AVAILABILITY_STATUS_STYLES[status];
                              const isCurrent = currentUserWithData?.availabilityStatus === status;
                              return (
                                  <button
                                      key={status}
                                      onClick={() => {
                                          handleUpdateUserStatus(currentUser.name, status);
                                          setIsUserMenuOpen(false);
                                      }}
                                      className="flex items-center justify-between w-full px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 transition-colors"
                                      role="menuitem"
                                  >
                                      <div className="flex items-center gap-3">
                                          <span className={`h-2.5 w-2.5 rounded-full ${statusStyles.bg}`}></span>
                                          <span>{status}</span>
                                      </div>
                                      {isCurrent && <CheckIcon className="w-5 h-5 text-[#0193be]" />}
                                  </button>
                              );
                          })}
                      </div>
                      <div className="border-t border-slate-100 dark:border-slate-700 my-1" />
                      <div className="py-1" role="none">
                          <button
                            onClick={() => {
                              setIsScheduleModalOpen(true);
                              setIsUserMenuOpen(false);
                            }}
                            className="flex items-center gap-3 w-full px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 transition-colors"
                            role="menuitem"
                          >
                            <CalendarIcon className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                            <span>スケジュール設定</span>
                          </button>
                          <button
                            onClick={() => {
                              setIsWorkHoursModalOpen(true);
                              setIsUserMenuOpen(false);
                            }}
                            className="flex items-center gap-3 w-full px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 transition-colors"
                            role="menuitem"
                          >
                            <ClockIcon className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                            <span>稼働時間設定</span>
                          </button>
                          <button
                            onClick={() => {
                              setIsPasswordModalOpen(true);
                              setIsUserMenuOpen(false);
                            }}
                            className="flex items-center gap-3 w-full px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 transition-colors"
                            role="menuitem"
                          >
                            <KeyIcon className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                            <span>パスワード設定</span>
                          </button>
                          {/* アイコン変更 */}
                          <button
                            onClick={() => {
                              iconFileInputRef.current?.click();
                              setIsUserMenuOpen(false);
                            }}
                            className="flex items-center gap-3 w-full px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 transition-colors"
                            role="menuitem"
                          >
                            <PhotoIcon className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                            <span>アイコン変更</span>
                          </button>
                          {/* 当日コミット（コミット取得のメンバーだけ）：未設定なら入れられる。設定済みなら見るだけ */}
                          {takesCommit && (
                            <button
                              onClick={() => {
                                setIsCommitModalOpen(true);
                                setIsUserMenuOpen(false);
                              }}
                              className="flex items-center gap-3 w-full px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 transition-colors"
                              role="menuitem"
                              data-menu-commit
                            >
                              <FlagIcon className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                              <span>コミット</span>
                              {myDailyCommit ? (
                                <span className="ml-auto text-xs text-slate-500 dark:text-slate-400 tabular-nums">主 {myDailyCommit.main}／副 {myDailyCommit.sub ?? '–'}</span>
                              ) : isCommitMissing ? (
                                <span className="ml-auto text-xs font-bold text-red-500">未設定</span>
                              ) : null}
                            </button>
                          )}
                      </div>
                      <div className="border-t border-slate-100 dark:border-slate-700 my-1" />
                      <div className="py-1" role="none">
                        <button
                          onClick={() => {
                            setIsCommentModalOpen(true);
                            setIsUserMenuOpen(false);
                          }}
                          className="flex items-center gap-3 w-full px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 transition-colors"
                          role="menuitem"
                        >
                          <PencilIcon className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                          <span>ポストする</span>
                        </button>
                        {/* 稼働ルール（設定されている場合のみ表示） */}
                        {workRules && (
                          <button
                            onClick={() => {
                              setIsWorkRulesModalOpen(true);
                              setIsUserMenuOpen(false);
                            }}
                            className="flex items-center gap-3 w-full px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 transition-colors"
                            role="menuitem"
                          >
                            <ClipboardDocumentListIcon className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                            <span>稼働ルール</span>
                          </button>
                        )}
                        {/* バグ報告・要望 */}
                        <button
                          onClick={() => {
                            setIsFeedbackModalOpen(true);
                            setIsUserMenuOpen(false);
                          }}
                          className="flex items-center gap-3 w-full px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 transition-colors"
                          role="menuitem"
                        >
                          <FlagIcon className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                          <span>バグ報告 / 要望</span>
                        </button>
                        {/* 使い方ガイド */}
                        <button
                          onClick={() => {
                            setIsUsageGuideOpen(true);
                            setIsUserMenuOpen(false);
                          }}
                          className="flex items-center gap-3 w-full px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 transition-colors"
                          role="menuitem"
                        >
                          <QuestionMarkCircleIcon className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                          <span>使い方ガイド</span>
                        </button>
                      </div>
                      <div className="border-t border-slate-100 dark:border-slate-700 my-1" />
                      <div className="py-1" role="none">
                          {/* ダークモードトグル */}
                          <button
                              type="button"
                              onClick={() => setIsDarkMode(prev => !prev)}
                              className="flex items-center justify-between w-full px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 transition-colors"
                              role="menuitem"
                          >
                              <div className="flex items-center gap-3">
                                  {isDarkMode ? (
                                      <svg className="w-5 h-5 text-amber-400" fill="currentColor" viewBox="0 0 20 20">
                                          <path fillRule="evenodd" d="M10 2a1 1 0 011 1v1a1 1 0 11-2 0V3a1 1 0 011-1zm4 8a4 4 0 11-8 0 4 4 0 018 0zm-.464 4.95l.707.707a1 1 0 001.414-1.414l-.707-.707a1 1 0 00-1.414 1.414zm2.12-10.607a1 1 0 010 1.414l-.706.707a1 1 0 11-1.414-1.414l.707-.707a1 1 0 011.414 0zM17 11a1 1 0 100-2h-1a1 1 0 100 2h1zm-7 4a1 1 0 011 1v1a1 1 0 11-2 0v-1a1 1 0 011-1zM5.05 6.464A1 1 0 106.465 5.05l-.708-.707a1 1 0 00-1.414 1.414l.707.707zm1.414 8.486l-.707.707a1 1 0 01-1.414-1.414l.707-.707a1 1 0 011.414 1.414zM4 11a1 1 0 100-2H3a1 1 0 000 2h1z" clipRule="evenodd" />
                                      </svg>
                                  ) : (
                                      <svg className="w-5 h-5 text-slate-500" fill="currentColor" viewBox="0 0 20 20">
                                          <path d="M17.293 13.293A8 8 0 016.707 2.707a8.001 8.001 0 1010.586 10.586z" />
                                      </svg>
                                  )}
                                  <span>{isDarkMode ? 'ライトモード' : 'ダークモード'}</span>
                              </div>
                              {/* トグルスイッチ */}
                              <div className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors duration-500 ${isDarkMode ? 'bg-[#0193be]' : 'bg-slate-300'}`}>
                                  <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform duration-500 ${isDarkMode ? 'translate-x-[18px]' : 'translate-x-[3px]'}`} />
                              </div>
                          </button>
                      </div>
                      <div className="border-t border-slate-100 dark:border-slate-700 my-1" />
                      <div className="py-1" role="none">
                          <button
                              type="button"
                              onClick={() => {
                                setIsNotificationSettingsModalOpen(true);
                                setIsUserMenuOpen(false);
                              }}
                              className="flex items-center gap-3 w-full px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 transition-colors"
                              role="menuitem"
                          >
                              <BellIcon className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                              <span>通知設定</span>
                              {/* 有効中インジケーター */}
                              {(notificationSettings.callNotifyEnabled || notificationSettings.precheckInstantNotify) && (
                                <span className="ml-auto w-2 h-2 rounded-full bg-[#0193be] flex-shrink-0" />
                              )}
                          </button>
                      </div>
                      <div className="border-t border-slate-100 dark:border-slate-700 my-1" />
                      <div className="py-1" role="none">
                          <button
                              onClick={() => {
                                  handleLogout();
                                  setIsUserMenuOpen(false);
                              }}
                              className="flex items-center gap-3 w-full px-4 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 transition-colors"
                              role="menuitem"
                          >
                              <ArrowRightStartOnRectangleIcon className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                              <span>ログアウト</span>
                          </button>
                      </div>
                  </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* 営業実績ボード：ロゴを押すと、ヘッダーとコンテンツの間にアコーディオンで開く */}
      {currentUser && (
        <Suspense fallback={null}>
          <SalesBoardPanel open={isSalesBoardOpen} isDarkMode={isDarkMode} dayCommits={dailyCommits.commits} dayOff={boardDayOff} dayTargets={dailyTargets} dayTargetFirsts={dailyTargetFirsts} />
        </Suspense>
      )}
      
      <main className="px-4 sm:px-6 lg:px-8 py-4">
        {/* 回線後確の対応待ち: 当日の「至急」「順次」の後確(SB光後確・AIR後確)で、まだ対応者が入っていないものがある間、回線前確者にだけ出す帯。
            押すと回線前確の一覧に切り替わる。色は、下の Mikonote のアナウンスの帯(青)に対応した淡い赤 */}
        {currentUser.isLinePrechecker && (() => {
          const now = new Date();
          const todayKey = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().split('T')[0];
          const waiting = calls
            .filter(c => {
              if (c.assignee !== PRECHECKER_ASSIGNEE_NAME || c.status === '完了') return false;
              if (c.prechecker) return false; // 対応者が入ったものは、もう知らせなくてよい
              if (!(LINE_KOUKAKU_RANKS as string[]).includes(c.rank)) return false;
              const [date, timeRaw = ''] = (c.dateTime || '').split('T');
              const time = timeRaw.replace(/\s/g, '');
              return date === todayKey && (time === '至急' || time === '順次');
            })
            .map(c => ({ call: c, time: (c.dateTime || '').split('T')[1].replace(/\s/g, '') }))
            // 至急 → 順次 の順。同じなら、先に入ったものから
            .sort((a, b) => (Number(b.time === '至急') - Number(a.time === '至急')) || String(a.call.createdAt ?? '').localeCompare(String(b.call.createdAt ?? '')));
          if (waiting.length === 0) return null;
          const text = `回線後確の対応待ちがあります(${waiting.length}件)　` +
            waiting.map(w => `【${w.time}】${w.call.rank}　顧客ID: ${w.call.customerId || '(未入力)'}　依頼者: ${w.call.requester || '-'}`).join('　／　');
          return (
            <button
              type="button"
              data-koukaku-banner
              onClick={() => handleViewModeChange('precheck')}
              title="クリックすると、回線前確の一覧を開きます"
              className="mb-4 block w-full overflow-hidden rounded-xl shadow-sm text-left cursor-pointer"
              style={isDarkMode
                ? { background: 'linear-gradient(135deg, #36100f 0%, #421413 100%)', border: '1px solid rgba(239,68,68,0.5)' }
                : { background: 'linear-gradient(135deg, #fde8e8 0%, #fbd5d5 100%)', border: '1px solid rgba(239,68,68,0.45)' }}
            >
              <div className="py-2 overflow-hidden">
                <NoteAnnounceMarquee
                  text={text}
                  className={`font-semibold tracking-wider px-12 flex-shrink-0 ${isDarkMode ? 'text-red-200' : 'text-[#9b1c1c]'}`}
                />
              </div>
            </button>
          );
        })()}
        {/* Mikonote の未確認アナウンス(確認すると消える。押すとそのノートを開く) */}
        {notesApi.readsLoaded && notesApi.unreadAnnouncements.length > 0 && (() => {
          // 重要なもの → 期限の近いもの の順に並べる
          const unread = [...notesApi.unreadAnnouncements].sort((a, b) =>
            (Number(b.announceImportant) - Number(a.announceImportant)) ||
            (a.announceDue ?? '9999').localeCompare(b.announceDue ?? '9999'));
          const text = `Mikonoteに未確認のアナウンスがあります(${unread.length}件)　` +
            unread.map(x =>
              `${x.announceImportant ? '【重要】' : ''}「${x.title || '(無題)'}」${x.owner}` +
              (x.announceDue ? `(${isAnnounceOverdue(x.announceDue) ? '期限切れ' : '期限'} ${formatAnnounceDue(x.announceDue)})` : '')
            ).join('　／　');
          return (
            <button
              type="button"
              onClick={() => { setNotesInitialId(unread[0].id); setIsNotesOpen(true); }}
              title="クリックすると、未確認のアナウンスを開きます"
              className="mb-4 block w-full overflow-hidden rounded-xl shadow-sm text-left cursor-pointer"
              style={isDarkMode
                ? { background: 'linear-gradient(135deg, #0b2a36 0%, #0d3442 100%)', border: '1px solid rgba(1,147,190,0.5)' }
                : { background: 'linear-gradient(135deg, #e0f4fa 0%, #c9ecf6 100%)', border: '1px solid rgba(1,147,190,0.45)' }}
            >
              <div className="py-2 overflow-hidden">
                <NoteAnnounceMarquee
                  text={text}
                  className={`font-semibold tracking-wider px-12 flex-shrink-0 ${isDarkMode ? 'text-sky-200' : 'text-[#01607a]'}`}
                />
              </div>
            </button>
          );
        })()}
        {announcement && (() => {
          // 重要度別スタイル設定
          const priorityStyle = announcementPriority === 'high'
            ? {
                wrapperStyle: { background: '#111', border: '1px solid rgba(255,220,0,0.4)', boxShadow: '0 2px 8px rgba(0,0,0,0.3)' },
                spanClassName: 'font-semibold tracking-wider px-12 flex-shrink-0 announcement-blink',
                spanStyle: { color: '#ffe600' } as React.CSSProperties,
              }
            : announcementPriority === 'low'
            ? {
                wrapperStyle: isDarkMode
                  ? { background: 'linear-gradient(135deg, #0b3547 0%, #0d4259 50%, #0b3547 100%)', border: '1px solid rgba(76,196,234,0.35)', boxShadow: '0 2px 8px rgba(0,0,0,0.4)' }
                  : { background: '#0193be', border: '1px solid rgba(1,147,190,0.5)', boxShadow: '0 2px 8px rgba(1,147,190,0.2)' },
                spanClassName: isDarkMode ? 'font-semibold tracking-wider text-sky-100 px-12 flex-shrink-0' : 'font-semibold tracking-wider text-white px-12 flex-shrink-0',
                spanStyle: {} as React.CSSProperties,
              }
            : {
                // medium（デフォルト）
                wrapperStyle: isDarkMode
                  ? { background: 'linear-gradient(135deg, #2d2500 0%, #3d3000 50%, #4a3800 100%)', border: '1px solid rgba(251,191,36,0.35)', boxShadow: '0 2px 8px rgba(0,0,0,0.4)' }
                  : { background: 'linear-gradient(135deg, #fef9c3 0%, #fef3c7 50%, #fde68a 100%)', border: '1px solid rgba(251,191,36,0.4)', boxShadow: '0 2px 8px rgba(251,191,36,0.15)' },
                spanClassName: isDarkMode ? 'font-semibold tracking-wider text-yellow-300 px-12 flex-shrink-0' : 'font-semibold tracking-wider text-amber-800 px-12 flex-shrink-0',
                spanStyle: {} as React.CSSProperties,
              };

          return (
            <div className="mb-4 overflow-hidden rounded-xl shadow-sm" style={priorityStyle.wrapperStyle}>
              <div className="py-2 overflow-hidden">
                {/*
                  シームレスマーキーの仕組み:
                  - span を marqueeRepeat 個横並びにする（画面幅の3倍以上）
                  - CSS animation で translateX(0) → translateX(-spanWidth) を
                    linear infinite で繰り返す
                  - 移動距離がちょうど span1個分なので、終端が先頭に重なり途切れない
                  - duration = spanWidth / PX_PER_SEC で文字数に関わらず一定速度
                */}
                <div
                  ref={announcementTrackRef}
                  className="flex whitespace-nowrap"
                  style={{ animation: 'marquee-item var(--marquee-duration, 8s) linear infinite' }}
                >
                  {Array.from({ length: marqueeRepeat }).map((_, i) => (
                    <span
                      key={i}
                      data-marquee-item="1"
                      className={priorityStyle.spanClassName}
                      style={priorityStyle.spanStyle}
                    >
                      {announcement}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}
        <div>
          <nav className={`border-b-2 tab-nav ${isDarkMode ? 'border-white/10 tab-nav-dark' : 'border-slate-200/80 tab-nav-light'}`}>
            {(() => {
              const hasPrecheck = !!currentUser.isLinePrechecker;
              const hasElec = !!currentUser.isElecChecker;
              // Tailwindは動的クラス名をPurgeするため、静的クラス名で条件分岐する
              const gridColsClass = hasPrecheck && hasElec
                ? 'grid-cols-4'
                : (hasPrecheck || hasElec)
                  ? 'grid-cols-3'
                  : 'grid-cols-2';
              return (
              <div className={`grid ${gridColsClass}`} role="tablist">
                  {/* 自分タブ */}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'mine'}
                    title="自身の案件一覧"
                    onClick={() => handleViewModeChange('mine')}
                    className={`relative flex justify-center items-center py-3 font-medium transition-all duration-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0193be] rounded-tl-xl ${
                        viewMode === 'mine'
                            ? 'text-[#0193be]'
                            : `text-slate-400 hover:text-[#0193be] ${isDarkMode ? 'hover:bg-white/5' : 'hover:bg-white/60'}`
                    }`}
                  >
                    <div className="relative">
                      <UserIcon className={`w-6 h-6 transition-transform duration-500 ${viewMode === 'mine' ? 'scale-110' : ''}`} />
                      {unreadCountForMineTab > 0 && (
                        <span className="absolute -top-1.5 -right-2.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-500 px-1 text-xs font-semibold text-white ring-2 ring-white animate-badge-pop">
                          {unreadCountForMineTab}
                        </span>
                      )}
                    </div>
                    {/* アンダーバー */}
                    <span className={`absolute bottom-[-2px] left-0 right-0 h-[4px] rounded-t-full transition-all duration-500 ${viewMode === 'mine' ? 'opacity-100' : 'opacity-0'}`}
                      style={{ background: 'linear-gradient(90deg, #0193be, #0277a8)' }} />
                  </button>

                  {/* 回線前確タブ（権限ありのみ） */}
                  {hasPrecheck && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'precheck'}
                    title="回線前確"
                    onClick={() => handleViewModeChange('precheck')}
                    className={`relative flex justify-center items-center py-3 font-medium transition-all duration-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#118f82] ${
                        viewMode === 'precheck'
                            ? 'text-[#118f82]'
                            : `text-slate-400 hover:text-[#118f82] ${isDarkMode ? 'hover:bg-white/5' : 'hover:bg-white/60'}`
                    }`}
                  >
                    <div className="relative">
                      <CircleIcon className={`w-6 h-6 transition-transform duration-500 ${viewMode === 'precheck' ? 'scale-110' : ''}`} />
                      {unreadCountForPrecheckTab > 0 && (
                        <span className="absolute -top-1.5 -right-2.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-500 px-1 text-xs font-semibold text-white ring-2 ring-white animate-badge-pop">
                          {unreadCountForPrecheckTab}
                        </span>
                      )}
                    </div>
                    <span className={`absolute bottom-[-2px] left-0 right-0 h-[4px] rounded-t-full transition-all duration-500 ${viewMode === 'precheck' ? 'opacity-100' : 'opacity-0'}`}
                      style={{ background: 'linear-gradient(90deg, #118f82, #0d7a6f)' }} />
                  </button>
                  )}

                  {/* 電気契確タブ（権限ありのみ） */}
                  {hasElec && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'elec'}
                    title="電気契確"
                    onClick={() => handleViewModeChange('elec')}
                    className={`relative flex justify-center items-center py-3 font-medium transition-all duration-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2d5a9e] ${
                        viewMode === 'elec'
                            ? 'text-[#2d5a9e]'
                            : `text-slate-400 hover:text-[#2d5a9e] ${isDarkMode ? 'hover:bg-white/5' : 'hover:bg-white/60'}`
                    }`}
                  >
                    <div className="relative">
                      {/* ◇ ダイヤモンドアイコン（SVGインライン） */}
                      <svg className={`w-6 h-6 transition-transform duration-500 ${viewMode === 'elec' ? 'scale-110' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 2 L22 12 L12 22 L2 12 Z" />
                      </svg>
                      {unreadCountForElecTab > 0 && (
                        <span className="absolute -top-1.5 -right-2.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-500 px-1 text-xs font-semibold text-white ring-2 ring-white animate-badge-pop">
                          {unreadCountForElecTab}
                        </span>
                      )}
                    </div>
                    <span className={`absolute bottom-[-2px] left-0 right-0 h-[4px] rounded-t-full transition-all duration-500 ${viewMode === 'elec' ? 'opacity-100' : 'opacity-0'}`}
                      style={{ background: 'linear-gradient(90deg, #2d5a9e, #1e4080)' }} />
                  </button>
                  )}

                  {/* 自分以外タブ */}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'others'}
                    title="自分以外の案件一覧"
                    onClick={() => handleViewModeChange('others')}
                    className={`relative flex justify-center items-center py-3 font-medium transition-all duration-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0193be] rounded-tr-xl ${
                        viewMode === 'others'
                            ? 'text-[#0193be]'
                            : `text-slate-400 hover:text-[#0193be] ${isDarkMode ? 'hover:bg-white/5' : 'hover:bg-white/60'}`
                    }`}
                  >
                    <UsersGroupIcon className={`h-6 w-auto transition-transform duration-500 ${viewMode === 'others' ? 'scale-110' : ''}`} />
                    <span className={`absolute bottom-[-2px] left-0 right-0 h-[4px] rounded-t-full transition-all duration-500 ${viewMode === 'others' ? 'opacity-100' : 'opacity-0'}`}
                      style={{ background: 'linear-gradient(90deg, #0193be, #0277a8)' }} />
                  </button>
              </div>
              );
            })()}
          </nav>
          
          <div className={contentContainerClasses}>
            {/* タブ切り替え時フェードトランジション */}
            <div
              className="transition-opacity duration-300 ease-in-out"
              style={{ opacity: isTabTransitioning ? 0 : 1 }}
            >
            <div className="p-4 max-sm:p-2">
                {displayViewMode === 'others' && (
                  <MemberListTabs
                    members={otherMembers}
                    users={users}
                    selectedMember={selectedMember}
                    onSelectMember={handleSelectMember}
                    onListTabClick={handleListTabClick}
                    currentUser={currentUser}
                    onSelectOwnTab={() => handleViewModeChange('mine')}
                    isDarkMode={isDarkMode}
                  />
                )}

                <div className="my-4 max-sm:my-2">
                  {displayViewMode === 'precheck' || (displayViewMode === 'others' && selectedMember === PRECHECKER_ASSIGNEE_NAME)
                     || displayViewMode === 'elec' || (displayViewMode === 'others' && selectedMember === ELEC_ASSIGNEE_NAME) ? (
                      null
                  ) : displayViewMode === 'mine' ? (() => {
                      const mineStatus = currentUserWithData?.availabilityStatus || '受付可';
                      const mineIsAvailable = mineStatus === '受付可';
                      const mineBgHex = { '一時受付不可': '#eab308', '当日受付不可': '#ef4444', '非稼働': '#64748b' }[mineStatus] ?? '#64748b';
                      const mineRingHex = {
                          '受付可': (isDarkMode ? '#252a39' : 'white'),
                          '一時受付不可': '#eab308',
                          '当日受付不可': '#ef4444',
                          '非稼働': '#64748b',
                      }[mineStatus] ?? (isDarkMode ? '#252a39' : 'white');
                      const mineOuterHex = mineIsAvailable ? '#0193be' : 'white';
                      const mineRingBoxShadow = isDarkMode && !mineIsAvailable
                          ? `0 0 0 4px ${statusCardHexFor(mineStatus, true)}, 0 0 0 9px ${mineRingHex}`
                          : `0 0 0 4px ${mineRingHex}, 0 0 0 9px ${mineOuterHex}`;
                      const mineTextColor = mineIsAvailable ? 'text-[#0193be]' : 'text-white';
                      const mineCalendarHover = mineIsAvailable ? 'hover:bg-slate-200/60' : 'hover:bg-white/20';
                      const mineStatusBgColor = {
                          '受付可': 'bg-[#0193be]',
                          '一時受付不可': 'bg-yellow-500',
                          '当日受付不可': 'bg-red-500',
                          '非稼働': 'bg-slate-500',
                      }[mineStatus] ?? 'bg-[#0193be]';
                      const mineBubbleHex = bubbleHexFor(mineStatus, isDarkMode);
                      const mineStatusBgHex = {
                          '受付可': '#0193be',
                          '一時受付不可': '#eab308',
                          '当日受付不可': '#ef4444',
                          '非稼働': '#64748b',
                      }[mineStatus] ?? '#0193be';

                      // --- mine: 保有数カウント ---
                      const mineMikomiBases = ['見込C','見込B','見込A','見込S','LL見込'] as const;
                      const mineMikomiRusuBases = ['見込C留守','見込B留守','見込A留守','見込S留守'] as const;
                      const mineToday8 = new Date(); mineToday8.setDate(mineToday8.getDate() + 4); mineToday8.setHours(0,0,0,0);
                      const mineActiveCalls = calls.filter(c => c.assignee === currentUser.name && c.status !== '完了');
                      const mineMikomiCount = mineActiveCalls.filter(c => (mineMikomiBases as readonly string[]).includes(c.rank)).length;
                      const mineMikomiRusuCount = mineActiveCalls.filter(c => (mineMikomiRusuBases as readonly string[]).includes(c.rank)).length;
                      const mineChokiCount = mineActiveCalls.filter(c => {
                          const isTarget = (mineMikomiBases as readonly string[]).includes(c.rank) || (mineMikomiRusuBases as readonly string[]).includes(c.rank);
                          if (!isTarget) return false;
                          if (!c.dateTime) return false;
                          const dt = new Date(c.dateTime); dt.setHours(0,0,0,0);
                          return dt >= mineToday8;
                      }).length;
                      const mineTotalBase = mineMikomiCount + mineMikomiRusuCount;
                      const mineChokiRatio = mineTotalBase > 0 ? mineChokiCount / mineTotalBase : 0;
                      const mineChokiAccent = mineChokiRatio > 0.25
                          ? { text: 'text-red-500', bg: mineIsAvailable ? (isDarkMode ? 'bg-red-500/15' : 'bg-red-50') : 'bg-white/15', border: 'border-red-400/50', num: 'text-red-500' }
                          : mineChokiRatio > 0.15
                          ? { text: 'text-yellow-500', bg: mineIsAvailable ? (isDarkMode ? 'bg-yellow-500/15' : 'bg-yellow-50') : 'bg-white/15', border: 'border-yellow-400/50', num: 'text-yellow-500' }
                          : null;
                      const mineRusuRatio = mineTotalBase > 0 ? mineMikomiRusuCount / mineTotalBase : 0;
                      const mineRusuAccent = mineRusuRatio > 0.45
                          ? { text: 'text-red-500', bg: mineIsAvailable ? (isDarkMode ? 'bg-red-500/15' : 'bg-red-50') : 'bg-white/15', border: 'border-red-400/50', num: 'text-red-500' }
                          : mineRusuRatio > 0.30
                          ? { text: 'text-yellow-500', bg: mineIsAvailable ? (isDarkMode ? 'bg-yellow-500/15' : 'bg-yellow-50') : 'bg-white/15', border: 'border-yellow-400/50', num: 'text-yellow-500' }
                          : null;

                      // 背景スタイル（受付可：白背景、それ以外：ステータスカラー）
                      const mineGradientStyle: React.CSSProperties = mineIsAvailable ? {} : { backgroundColor: statusCardHexFor(mineStatus, isDarkMode) };

                      // カウンターカード共通スタイル
                      const mineCounterCardBase = mineIsAvailable
                          ? isDarkMode
                              ? 'bg-white/5 border border-[#0193be]/25 hover:bg-white/10'
                              : 'bg-white/70 border border-[#0193be]/20 hover:bg-white/90'
                          : 'bg-white/15 border border-white/30 hover:bg-white/25';
                      const mineCounterLabel = mineIsAvailable ? (isDarkMode ? 'text-[#0193be]/70' : 'text-[#0193be]/70') : 'text-white/70';
                      const mineCounterNum = mineIsAvailable ? (isDarkMode ? 'text-[#0193be]' : 'text-[#0193be]') : 'text-white';
                      const mineDivider = mineIsAvailable ? (isDarkMode ? 'border-[#0193be]/20' : 'border-[#0193be]/15') : 'border-white/25';

                      return (
                      <div
                          className={`rounded-xl overflow-hidden transition-colors duration-500 ${mineIsAvailable ? (isDarkMode ? 'bg-white/5 border border-[#0193be]/25' : 'bg-white/70 border border-[#0193be]/20') : ''}`}
                          style={mineGradientStyle}
                      >
                          {/* 上部：プロフィール + 基本情報 */}
                          <div className="flex items-center gap-4 px-5 pt-5 pb-4 max-sm:gap-3 max-sm:px-3 max-sm:pt-3 max-sm:pb-3">
                              <button
                                  onClick={() => currentUserWithData && setProfilePopupUser(currentUserWithData)}
                                  className="relative flex-shrink-0 w-24 h-24 max-sm:w-16 max-sm:h-16 rounded-full flex items-center justify-center transition-all duration-500 hover:scale-105"
                                  style={{ boxShadow: mineRingBoxShadow }}
                                  title="プロフィールを表示"
                              >
                                  {currentUserWithData?.profilePicture ? (
                                      <img src={currentUserWithData.profilePicture} alt={currentUser.name} className="w-24 h-24 max-sm:w-16 max-sm:h-16 rounded-full object-cover" />
                                  ) : (
                                      <div className="w-24 h-24 max-sm:w-16 max-sm:h-16 rounded-full bg-slate-200 flex items-center justify-center">
                                          <UserIcon className="w-12 h-12 text-[#0193be]/80" />
                                      </div>
                                  )}
                              </button>
                              <div className="flex-1 min-w-0">
                                  {currentUserWithData?.comment ? (
                                      <div className="mb-2">
                                          <div className="relative inline-block">
                                              <button
                                                  onClick={() => setIsCommentModalOpen(true)}
                                                  className={`group hover:opacity-90 px-3 py-1.5 rounded-lg shadow-sm flex items-baseline gap-2 transition-opacity`}
                                                  style={{ backgroundColor: mineBubbleHex }}
                                                  title="ポストを編集"
                                              >
                                                  <p className="text-sm font-bold text-white">
                                                      {currentUserWithData.comment}
                                                  </p>
                                                  {currentUserWithData.commentUpdatedAt && (
                                                      <span className="text-xs text-white/80 whitespace-nowrap">
                                                          {formatRelativeTime(currentUserWithData.commentUpdatedAt)}
                                                      </span>
                                                  )}
                                                  <PencilIcon className="w-3.5 h-3.5 text-white/70 group-hover:text-white transition-colors flex-shrink-0 self-center" />
                                              </button>
                                              <div className="absolute top-full left-6 w-0 h-0 border-r-[12px] border-r-transparent" style={{ borderTopWidth: '6px', borderTopColor: mineBubbleHex }}></div>
                                          </div>
                                          {/* 自分のコメントへのいいね表示 */}
                                          {(() => {
                                            const myLikers = profileLikersOf(currentUser.name);
                                            const isLikedByMe = myLikers.includes(currentUser.name);
                                            return (
                                              <div className="flex flex-wrap gap-1 mt-1">
                                                <button
                                                  onClick={e => handleToggleLike(currentUser.name, e.currentTarget)}
                                                  title={myLikers.length > 0 ? myLikers.join(', ') : 'いいね'}
                                                  className={`relative flex items-center gap-1 px-1.5 py-0.5 rounded-full text-xs transition-all duration-200 ${
                                                    isLikedByMe || likingUsers.has(currentUser.name)
                                                      ? 'bg-red-100 text-red-500 ring-1 ring-red-300'
                                                      : (mineIsAvailable ? 'bg-slate-100 text-slate-500 hover:bg-red-50 hover:text-red-400' : 'bg-white/20 text-white hover:bg-red-500/15 hover:text-red-300')
                                                  }`}
                                                >
                                                  {isLikedByMe || likingUsers.has(currentUser.name) ? (
                                                    <HeartSolidIcon className="w-3.5 h-3.5 text-red-500" />
                                                  ) : (
                                                    <HeartIcon className="w-3.5 h-3.5" />
                                                  )}
                                                  {myLikers.length > 0 && <span className="opacity-80">{myLikers.length}</span>}
                                                </button>
                                              </div>
                                            );
                                          })()}
                                      </div>
                                  ) : (
                                      <button
                                          onClick={() => setIsCommentModalOpen(true)}
                                          className={`mb-2 ${mineTextColor} opacity-50 hover:opacity-100 transition-opacity flex items-center gap-1`}
                                          title="ポストする"
                                          aria-label="ポストする"
                                      >
                                          <SpeechBubbleGradientIcon className="w-5 h-5" />
                                          <span className="text-xs">ポストする</span>
                                      </button>
                                  )}
                                  <div className="flex items-center gap-2 flex-wrap">
                                      <h2 className={`text-4xl max-sm:text-3xl font-black tracking-tight transition-colors duration-500 ${mineTextColor}`}>{currentUser.name}</h2>
                                      <span className="relative inline-flex">
                                        <button
                                            data-my-schedule-button
                                            onClick={() => (scheduleMissing ? setScheduleWarn(scheduleMissing) : handleShowUserSchedule(currentUser.name))}
                                            className={`${mineTextColor} ${scheduleMissing ? 'opacity-100' : 'opacity-60 hover:opacity-100'} p-1 rounded-full ${mineCalendarHover} transition`}
                                            title={scheduleMissing
                                              ? `${[scheduleMissing.current ? '今月' : '', scheduleMissing.next ? '来月' : ''].filter(Boolean).join('と')}の非稼働日が入っていません。押すと、設定できます`
                                              : `${currentUser.name}さんのスケジュールを表示`}
                                        >
                                            <CalendarIcon className="w-5 h-5" />
                                        </button>
                                        {scheduleMissing && (
                                          <span
                                            data-schedule-missing-badge
                                            aria-hidden="true"
                                            className="pointer-events-none absolute -top-1 -right-1 inline-flex items-center justify-center w-4 h-4 rounded-full bg-red-600 text-white text-[11px] leading-none font-black shadow"
                                          >!</span>
                                        )}
                                      </span>
                                      {/* ステータスバッジ */}
                                      <span className={`ml-1 px-2 py-0.5 rounded-full text-xs font-bold ${mineStatusBgColor} text-white`}>
                                          {mineStatus}
                                      </span>
                                  </div>
                                  <div className={`mt-1 flex items-center gap-3 text-sm flex-wrap ${mineTextColor} opacity-75`}>
                                      {(currentUserWithData && ((currentUserWithData.availableProducts && currentUserWithData.availableProducts.length > 0) || currentUserWithData.isLinePrechecker || currentUserWithData.isElecChecker)) && (
                                          <span className="font-semibold">{getProductsLabel(currentUserWithData)}</span>
                                      )}
                                      {(currentUserWithData?.workStart || currentUserWithData?.workEnd) && (
                                          <>
                                              {(currentUserWithData && ((currentUserWithData.availableProducts && currentUserWithData.availableProducts.length > 0) || currentUserWithData.isLinePrechecker || currentUserWithData.isElecChecker)) && (
                                                  <span className="opacity-40">|</span>
                                              )}
                                              <span>{currentUserWithData?.workStart ?? '11:00'} - {currentUserWithData?.workEnd ?? '20:00'}</span>
                                          </>
                                      )}
                                  </div>
                              </div>
                          </div>
                          {/* 区切り線 */}
                          <div className={`mx-5 max-sm:mx-3 border-t ${mineDivider}`} />
                          {/* 下部：カウンターゾーン */}
                          <div className="grid grid-cols-3 gap-2 px-5 py-2 max-sm:px-3">
                              {/* 見込 */}
                              <div className={`flex flex-col items-center rounded-lg px-3 py-1.5 transition-colors ${mineCounterCardBase}`}>
                                  <span className={`text-xl font-black tabular-nums leading-none ${mineCounterNum}`}>{mineMikomiCount}</span>
                                  <span className={`text-xs font-bold tracking-wide ${mineCounterLabel}`}>見込</span>
                              </div>
                              {/* 見込留守（アラート連動） */}
                              <div className={`flex flex-col items-center rounded-lg px-3 py-1.5 transition-colors ${mineRusuAccent ? `${mineRusuAccent.bg} ${mineRusuAccent.border} border` : mineCounterCardBase}`}>
                                  <span className={`text-xl font-black tabular-nums leading-none ${mineRusuAccent ? mineRusuAccent.num : mineCounterNum}`}>{mineMikomiRusuCount}</span>
                                  <span className={`text-xs font-bold tracking-wide ${mineRusuAccent ? mineRusuAccent.text : mineCounterLabel}`}>見込留守</span>
                              </div>
                              {/* 長期見込（アラート連動） */}
                              <div className={`flex flex-col items-center rounded-lg px-3 py-1.5 transition-colors ${mineChokiAccent ? `${mineChokiAccent.bg} ${mineChokiAccent.border} border` : mineCounterCardBase}`}>
                                  <span className={`text-xl font-black tabular-nums leading-none ${mineChokiAccent ? mineChokiAccent.num : mineCounterNum}`}>{mineChokiCount}</span>
                                  <span className={`text-xs font-bold tracking-wide ${mineChokiAccent ? mineChokiAccent.text : mineCounterLabel}`}>長期見込</span>
                              </div>
                          </div>
                      </div>
                      );
                  })()
                  : displayViewMode === 'others' && selectedMember !== '新規依頼' && selectedMember !== '全体' && (() => {
                          const selectedUserDetails = users.find(u => u.name === selectedMember);
                          if (!selectedUserDetails) return null;
                          
                          // ボットは、いつも稼働(受付可)として表示する。稼働時間・カレンダー・見込のカウンターは出さない
                          const isBotMember = !!selectedUserDetails.isBot;
                          const status = isBotMember ? '受付可' : selectedUserDetails.availabilityStatus;
                          const isAvailable = status === '受付可';
                          const ringHex = {
                              '受付可': (isDarkMode ? '#252a39' : 'white'),
                              '一時受付不可': '#eab308',
                              '当日受付不可': '#ef4444',
                              '非稼働': '#64748b',
                          }[status] ?? (isDarkMode ? '#252a39' : 'white');
                          const outerHex = isAvailable ? '#0193be' : 'white';
                          const ringBoxShadow = isDarkMode && !isAvailable
                              ? `0 0 0 4px ${statusCardHexFor(status, true)}, 0 0 0 9px ${ringHex}`
                              : `0 0 0 4px ${ringHex}, 0 0 0 9px ${outerHex}`;
                          const statusTextColor = isAvailable ? 'text-[#0193be]' : 'text-white';
                          const statusBgColor = {
                              '受付可': 'bg-[#0193be]',
                              '一時受付不可': 'bg-yellow-500',
                              '当日受付不可': 'bg-red-500',
                              '非稼働': 'bg-slate-500',
                          }[status] ?? 'bg-[#0193be]';
                          const statusBgHex = {
                              '受付可': '#0193be',
                              '一時受付不可': '#eab308',
                              '当日受付不可': '#ef4444',
                              '非稼働': '#64748b',
                          }[status] ?? '#0193be';
                          const calendarHover = isAvailable ? 'hover:bg-slate-200/60' : 'hover:bg-white/20';

                          // --- 保有数カウント ---
                          const mikomiBases = ['見込C','見込B','見込A','見込S','LL見込'] as const;
                          const mikomirususBases = ['見込C留守','見込B留守','見込A留守','見込S留守'] as const;
                          const today8 = new Date(); today8.setDate(today8.getDate() + 4); today8.setHours(0,0,0,0);
                          const activeCalls = calls.filter(c => c.assignee === selectedMember && c.status !== '完了');
                          const mikomiCount = activeCalls.filter(c => (mikomiBases as readonly string[]).includes(c.rank)).length;
                          const mikomiRusuCount = activeCalls.filter(c => (mikomirususBases as readonly string[]).includes(c.rank)).length;
                          const chokiCount = activeCalls.filter(c => {
                              const isTarget = (mikomiBases as readonly string[]).includes(c.rank) || (mikomirususBases as readonly string[]).includes(c.rank);
                              if (!isTarget) return false;
                              if (!c.dateTime) return false;
                              const dt = new Date(c.dateTime); dt.setHours(0,0,0,0);
                              return dt >= today8;
                          }).length;
                          const totalBase = mikomiCount + mikomiRusuCount;
                          const chokiRatio = totalBase > 0 ? chokiCount / totalBase : 0;
                          const chokiAccentColor = chokiRatio > 0.25
                              ? { text: 'text-red-500', bg: isAvailable ? (isDarkMode ? 'bg-red-500/15' : 'bg-red-50') : 'bg-white/15', border: 'border-red-400/50', num: 'text-red-500' }
                              : chokiRatio > 0.15
                              ? { text: 'text-yellow-500', bg: isAvailable ? (isDarkMode ? 'bg-yellow-500/15' : 'bg-yellow-50') : 'bg-white/15', border: 'border-yellow-400/50', num: 'text-yellow-500' }
                              : null;
                          const rusuRatio = totalBase > 0 ? mikomiRusuCount / totalBase : 0;
                          const rusuAccentColor = rusuRatio > 0.45
                              ? { text: 'text-red-500', bg: isAvailable ? (isDarkMode ? 'bg-red-500/15' : 'bg-red-50') : 'bg-white/15', border: 'border-red-400/50', num: 'text-red-500' }
                              : rusuRatio > 0.30
                              ? { text: 'text-yellow-500', bg: isAvailable ? (isDarkMode ? 'bg-yellow-500/15' : 'bg-yellow-50') : 'bg-white/15', border: 'border-yellow-400/50', num: 'text-yellow-500' }
                              : null;

                          // 背景スタイル（受付可：白背景、それ以外：ステータスカラー）
                          const gradientStyle: React.CSSProperties = isAvailable ? {} : { backgroundColor: statusCardHexFor(status, isDarkMode) };

                          // カウンターカード共通スタイル
                          const counterCardBase = isAvailable
                              ? isDarkMode
                                  ? 'bg-white/5 border border-[#0193be]/25 hover:bg-white/10'
                                  : 'bg-white/70 border border-[#0193be]/20 hover:bg-white/90'
                              : 'bg-white/15 border border-white/30 hover:bg-white/25';
                          const counterLabelColor = isAvailable ? (isDarkMode ? 'text-[#0193be]/70' : 'text-[#0193be]/70') : 'text-white/70';
                          const counterNumColor = isAvailable ? (isDarkMode ? 'text-[#0193be]' : 'text-[#0193be]') : 'text-white';
                          const dividerColor = isAvailable ? (isDarkMode ? 'border-[#0193be]/20' : 'border-[#0193be]/15') : 'border-white/25';

                          return (
                              <div
                                  className={`rounded-xl overflow-hidden transition-colors duration-500 ${isAvailable ? (isDarkMode ? 'bg-white/5 border border-[#0193be]/25' : 'bg-white/70 border border-[#0193be]/20') : ''}`}
                                  style={gradientStyle}
                              >
                                  {/* 上部：プロフィール + 基本情報 */}
                                  <div className="flex items-center gap-4 px-5 pt-5 pb-4 max-sm:gap-3 max-sm:px-3 max-sm:pt-3 max-sm:pb-3">
                                      {/* アイコン：クリックでポップアップ拡大表示 */}
                                      <button
                                          onClick={() => setProfilePopupUser(selectedUserDetails)}
                                          className="relative flex-shrink-0 w-24 h-24 max-sm:w-16 max-sm:h-16 rounded-full transition-all duration-500 hover:scale-105"
                                          style={{ boxShadow: ringBoxShadow }}
                                          title={`${selectedMember}さんのプロフィール画像を拡大`}
                                      >
                                          {selectedUserDetails.profilePicture ? (
                                              <img src={selectedUserDetails.profilePicture} alt={selectedMember} className="w-24 h-24 max-sm:w-16 max-sm:h-16 rounded-full object-cover" />
                                          ) : (
                                              <div className="w-24 h-24 max-sm:w-16 max-sm:h-16 rounded-full bg-slate-200 flex items-center justify-center">
                                                  <UserIcon className={`w-12 h-12 ${isAvailable ? 'text-[#0193be]/80' : 'text-slate-400'}`} />
                                              </div>
                                          )}
                                      </button>
                                      <div className="flex-1 min-w-0">
                                          {selectedUserDetails.comment && (
                                              <div className="mb-2">
                                                  <div className={`relative inline-block px-3 py-1.5 rounded-lg shadow-sm`} style={{ backgroundColor: bubbleHexFor(status, isDarkMode) }}>
                                                      <div className="flex items-baseline gap-2">
                                                          <p className="text-sm font-bold text-white">
                                                              {selectedUserDetails.comment}
                                                          </p>
                                                          {selectedUserDetails.commentUpdatedAt && (
                                                              <span className="text-xs text-white/80 whitespace-nowrap">
                                                                  {formatRelativeTime(selectedUserDetails.commentUpdatedAt)}
                                                              </span>
                                                          )}
                                                      </div>
                                                      <div className="absolute top-full left-6 w-0 h-0 border-r-[12px] border-r-transparent" style={{ borderTopWidth: '6px', borderTopColor: bubbleHexFor(status, isDarkMode) }}></div>
                                                  </div>
                                                  {/* 他者コメントへのいいね表示 */}
                                                  {(() => {
                                                    const theirLikers = profileLikersOf(selectedMember);
                                                    if (!selectedMember) return null;
                                                    const isLikedByMe = theirLikers.includes(currentUser.name);
                                                    return (
                                                      <div className="flex flex-wrap gap-1 mt-1">
                                                        <button
                                                          onClick={e => handleToggleLike(selectedMember, e.currentTarget)}
                                                          title={theirLikers.length > 0 ? theirLikers.join(', ') : 'いいね'}
                                                          className={`relative flex items-center gap-1 px-1.5 py-0.5 rounded-full text-xs transition-all duration-200 ${
                                                            isLikedByMe || likingUsers.has(selectedMember)
                                                              ? 'bg-red-100 text-red-500 ring-1 ring-red-300'
                                                              : (isAvailable ? 'bg-slate-100 text-slate-500 hover:bg-red-50 hover:text-red-400' : 'bg-white/20 text-white hover:bg-red-500/15 hover:text-red-300')
                                                          }`}
                                                        >
                                                          {isLikedByMe || likingUsers.has(selectedMember) ? (
                                                            <HeartSolidIcon className="w-3.5 h-3.5 text-red-500" />
                                                          ) : (
                                                            <HeartIcon className="w-3.5 h-3.5" />
                                                          )}
                                                          {theirLikers.length > 0 && <span className="opacity-80">{theirLikers.length}</span>}
                                                        </button>
                                                      </div>
                                                    );
                                                  })()}
                                              </div>
                                          )}
                                          <div className="flex items-center gap-2 flex-wrap">
                                              <h2 className={`text-4xl max-sm:text-3xl font-black tracking-tight transition-colors duration-500 ${statusTextColor}`}>
                                                  {selectedMember}
                                              </h2>
                                              {!isBotMember && (
                                              <button
                                                  onClick={() => handleShowUserSchedule(selectedMember)}
                                                  className={`${statusTextColor} opacity-60 hover:opacity-100 p-1 rounded-full ${calendarHover} transition`}
                                                  title={`${selectedMember}さんのスケジュールを表示`}
                                              >
                                                  <CalendarIcon className="w-5 h-5" />
                                              </button>
                                              )}
                                              {/* ステータスバッジ */}
                                              <span className={`ml-1 px-2 py-0.5 rounded-full text-xs font-bold ${statusBgColor} text-white`}>
                                                  {status}
                                              </span>
                                          </div>
                                          <div className={`mt-1 flex items-center gap-3 text-sm flex-wrap ${statusTextColor} opacity-75`}>
                                              {((selectedUserDetails.availableProducts && selectedUserDetails.availableProducts.length > 0) || selectedUserDetails.isLinePrechecker || selectedUserDetails.isElecChecker) && (
                                                  <span className="font-semibold">{getProductsLabel(selectedUserDetails)}</span>
                                              )}
                                              {!selectedUserDetails.isBot && (selectedUserDetails.workStart || selectedUserDetails.workEnd) && (
                                                  <>
                                                      {((selectedUserDetails.availableProducts && selectedUserDetails.availableProducts.length > 0) || selectedUserDetails.isLinePrechecker || selectedUserDetails.isElecChecker) && (
                                                          <span className="opacity-40">|</span>
                                                      )}
                                                      <span>{formatWorkTime(selectedUserDetails.workStart ?? '11:00')} - {formatWorkTime(selectedUserDetails.workEnd ?? '20:00')}</span>
                                                  </>
                                              )}
                                          </div>
                                      </div>
                                  </div>
                                  {/* 区切り線 */}
                                  {!isBotMember && <div className={`mx-5 max-sm:mx-3 border-t ${dividerColor}`} />}
                                  {/* 下部：カウンターゾーン(ボットには出さない) */}
                                  <div className={isBotMember ? 'hidden' : 'grid grid-cols-3 gap-2 px-5 py-2 max-sm:px-3'} data-member-counters>
                                      {/* 見込 */}
                                      <div className={`flex flex-col items-center rounded-lg px-3 py-1.5 transition-colors ${counterCardBase}`}>
                                          <span className={`text-xl font-black tabular-nums leading-none ${counterNumColor}`}>{mikomiCount}</span>
                                          <span className={`text-xs font-bold tracking-wide ${counterLabelColor}`}>見込</span>
                                      </div>
                                      {/* 見込留守（アラート連動） */}
                                      <div className={`flex flex-col items-center rounded-lg px-3 py-1.5 transition-colors ${rusuAccentColor ? `${rusuAccentColor.bg} ${rusuAccentColor.border} border` : counterCardBase}`}>
                                          <span className={`text-xl font-black tabular-nums leading-none ${rusuAccentColor ? rusuAccentColor.num : counterNumColor}`}>{mikomiRusuCount}</span>
                                          <span className={`text-xs font-bold tracking-wide ${rusuAccentColor ? rusuAccentColor.text : counterLabelColor}`}>見込留守</span>
                                      </div>
                                      {/* 長期見込（アラート連動） */}
                                      <div className={`flex flex-col items-center rounded-lg px-3 py-1.5 transition-colors ${chokiAccentColor ? `${chokiAccentColor.bg} ${chokiAccentColor.border} border` : counterCardBase}`}>
                                          <span className={`text-xl font-black tabular-nums leading-none ${chokiAccentColor ? chokiAccentColor.num : counterNumColor}`}>{chokiCount}</span>
                                          <span className={`text-xs font-bold tracking-wide ${chokiAccentColor ? chokiAccentColor.text : counterLabelColor}`}>長期見込</span>
                                      </div>
                                  </div>
                              </div>
                          );
                      })()}
                </div>
                
                {(viewMode !== 'others' || selectedMember !== '新規依頼') && (
                  <div className={`mb-4 rounded-lg shadow-sm border ${isDarkMode ? 'bg-[#1e2535] border-white/10' : 'bg-white border-slate-200'}`}>
                    <button
                      onClick={() => {
                        setIsFormVisible(prev => {
                          if (prev) { // If form was visible, it's now closing.
                            setFormResetCounter(c => c + 1);
                          }
                          return !prev;
                        });
                      }}
                      className={`w-full flex items-center justify-between p-4 font-semibold text-left focus:outline-none focus:ring-2 focus:ring-offset-0 ${isElecTheme ? 'focus:ring-[#2d5a9e]' : isPrecheckTheme ? 'focus:ring-[#118f82]' : 'focus:ring-[#0193be]'} transition-colors duration-500 ${
                        isFormVisible
                          ? `${isElecTheme ? 'bg-[#2d5a9e]' : isPrecheckTheme ? 'bg-[#118f82]' : 'bg-[#0193be]'} text-white rounded-t-lg`
                          : `${isElecTheme ? 'text-[#2d5a9e]' : isPrecheckTheme ? 'text-[#118f82]' : 'text-[#0193be]'} rounded-lg ${isDarkMode ? 'hover:bg-white/5' : 'hover:bg-slate-50'}`
                      }`}
                      aria-expanded={isFormVisible}
                      aria-controls="new-request-form"
                    >
                      <div className="flex items-center gap-3">
                        <PlusIcon className="w-5 h-5" />
                        <span>{isFormVisible ? 'フォームを閉じる' : '新規作成'}</span>
                      </div>
                      {isFormVisible ? <ChevronUpIcon className="w-6 h-6" /> : <ChevronDownIcon className="w-6 h-6" />}
                    </button>
                    <div
                      id="new-request-form"
                      className={`grid transition-all duration-500 ease-in-out ${isFormVisible ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
                    >
                      <div className="overflow-hidden">
                        <div className={`p-4 border-t ${isDarkMode ? 'border-white/10' : 'border-slate-200'}`}>
                          <CallRequestForm
                            onAddCall={handleAddCall}
                            defaultAssignee={defaultAssigneeForForm()}
                            currentUser={currentUser.name}
                            users={usersForForm}
                            formResetCounter={formResetCounter}
                            enableProductFiltering={false}
                            isPrecheckMode={isPrecheckContext || isElecContext}
                            isPrecheckTheme={isPrecheckContext}
                            isElecTheme={isElecContext}
                            prefilledDate={prefilledRequestDate}
                            prefilledAssignee={prefilledAssignee}
                            prefilledRequester={prefilledRequester}
                            onPrefillConsumed={handlePrefillConsumed}
                            isDarkMode={isDarkMode}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                
                {displayViewMode === 'others' && selectedMember === '新規依頼' && (
                  <>
                    <div className={`mb-4 rounded-lg shadow-sm border ${isDarkMode ? 'bg-[#1e2535] border-white/10' : 'bg-white border-slate-200'}`}>
                      <button
                        onClick={() => setIsShiftCalendarVisible(prev => !prev)}
                        className={`w-full flex items-center justify-between p-4 font-semibold text-left focus:outline-none focus:ring-2 focus:ring-offset-0 focus:ring-[#0193be] transition-colors duration-500 ${
                          isShiftCalendarVisible
                            ? `bg-[#0193be] text-white rounded-t-lg`
                            : `text-[#0193be] rounded-lg ${isDarkMode ? 'hover:bg-white/5' : 'hover:bg-slate-50'}`
                        }`}
                        aria-expanded={isShiftCalendarVisible}
                        aria-controls="shift-calendar-form"
                      >
                        <div className="flex items-center gap-3">
                          <CalendarIcon className="w-5 h-5" />
                          <span>シフト確認</span>
                        </div>
                        {isShiftCalendarVisible ? <ChevronUpIcon className="w-6 h-6" /> : <ChevronDownIcon className="w-6 h-6" />}
                      </button>
                      <div
                        id="shift-calendar-form"
                        className={`grid transition-all duration-500 ease-in-out ${isShiftCalendarVisible ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
                      >
                        <div className="overflow-hidden">
                          <div className={`p-4 border-t ${isDarkMode ? 'border-white/10' : 'border-slate-200'}`}>
                            <ShiftCalendar 
                              users={users}
                              onSelectMemberWithDate={handleSelectMemberFromCalendar}
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className={`mb-4 rounded-lg shadow-sm border ${isDarkMode ? 'bg-[#1e2535] border-white/10' : 'bg-white border-slate-200'}`}>
                      <button
                        onClick={() => {
                          setIsFormVisible(prev => {
                            if (prev) {
                              setFormResetCounter(c => c + 1);
                            }
                            return !prev;
                          });
                        }}
                        className={`w-full flex items-center justify-between p-4 font-semibold text-left focus:outline-none focus:ring-2 focus:ring-offset-0 focus:ring-[#0193be] transition-colors duration-500 ${
                          isFormVisible
                            ? `bg-[#0193be] text-white rounded-t-lg`
                            : `text-[#0193be] rounded-lg ${isDarkMode ? 'hover:bg-white/5' : 'hover:bg-slate-50'}`
                        }`}
                        aria-expanded={isFormVisible}
                      >
                        <div className="flex items-center gap-3">
                          <PlusIcon className="w-5 h-5" />
                          <span>{isFormVisible ? 'フォームを閉じる' : '新規作成'}</span>
                        </div>
                        {isFormVisible ? <ChevronUpIcon className="w-6 h-6" /> : <ChevronDownIcon className="w-6 h-6" />}
                      </button>
                       <div className={`grid transition-all duration-500 ease-in-out ${isFormVisible ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
                        <div className="overflow-hidden">
                          <div className={`p-4 border-t ${isDarkMode ? 'border-white/10' : 'border-slate-200'}`}>
                             <CallRequestForm
                              onAddCall={handleAddCall}
                              currentUser={currentUser.name}
                              users={users}
                              calls={calls}
                              formResetCounter={formResetCounter}
                              onAssigneeChange={(assignee) => {
                                if (assignee !== previewMember) {
                                  setPreviewMember(assignee || null);
                                }
                              }}
                              enableProductFiltering={true}
                              isPrecheckTheme={isPrecheckTheme || isElecTheme}
                              prefilledDate={prefilledRequestDate}
                              prefilledAssignee={prefilledAssignee}
                              prefilledRequester={prefilledRequester}
                              onPrefillConsumed={handlePrefillConsumed}
                              isDarkMode={isDarkMode}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}


                {displayViewMode === 'others' && selectedMember === '新規依頼' ? (
                  <div>
                    {previewMember ? (
                      (() => {
                        const selectedUserDetails = users.find(u => u.name === previewMember);
                        if (!selectedUserDetails) return null;
                        const pvIsBot = !!selectedUserDetails.isBot;
                        const status = pvIsBot ? '受付可' : selectedUserDetails.availabilityStatus;
                        const pvIsAvailable = status === '受付可';
                        const pvRingHex = { '受付可': (isDarkMode ? '#252a39' : 'white'), '一時受付不可': '#eab308', '当日受付不可': '#ef4444', '非稼働': '#64748b' }[status] ?? (isDarkMode ? '#252a39' : 'white');
                        const pvRingBoxShadow = isDarkMode && !pvIsAvailable
                          ? `0 0 0 4px ${statusCardHexFor(status, true)}, 0 0 0 9px ${pvRingHex}`
                          : `0 0 0 4px ${pvRingHex}, 0 0 0 9px ${pvIsAvailable ? '#0193be' : 'white'}`;
                        const pvStatusBgHex = { '受付可': '#0193be', '一時受付不可': '#eab308', '当日受付不可': '#ef4444', '非稼働': '#64748b' }[status] ?? '#0193be';
                        const pvStatusBgColor = { '受付可': 'bg-[#0193be]', '一時受付不可': 'bg-yellow-500', '当日受付不可': 'bg-red-500', '非稼働': 'bg-slate-500' }[status] ?? 'bg-[#0193be]';
                        const pvTextColor = pvIsAvailable ? 'text-[#0193be]' : 'text-white';

                        // --- preview: 保有数カウント ---
                        const pvMikomiBases = ['見込C','見込B','見込A','見込S','LL見込'] as const;
                        const pvMikomiRusuBases = ['見込C留守','見込B留守','見込A留守','見込S留守'] as const;
                        const pvToday8 = new Date(); pvToday8.setDate(pvToday8.getDate() + 4); pvToday8.setHours(0,0,0,0);
                        const pvActiveCalls = calls.filter(c => c.assignee === previewMember && c.status !== '完了');
                        const pvMikomiCount = pvActiveCalls.filter(c => (pvMikomiBases as readonly string[]).includes(c.rank)).length;
                        const pvMikomiRusuCount = pvActiveCalls.filter(c => (pvMikomiRusuBases as readonly string[]).includes(c.rank)).length;
                        const pvChokiCount = pvActiveCalls.filter(c => {
                            const isTarget = (pvMikomiBases as readonly string[]).includes(c.rank) || (pvMikomiRusuBases as readonly string[]).includes(c.rank);
                            if (!isTarget) return false;
                            if (!c.dateTime) return false;
                            const dt = new Date(c.dateTime); dt.setHours(0,0,0,0);
                            return dt >= pvToday8;
                        }).length;
                        const pvTotalBase = pvMikomiCount + pvMikomiRusuCount;
                        const pvChokiRatio = pvTotalBase > 0 ? pvChokiCount / pvTotalBase : 0;
                        const pvChokiAccent = pvChokiRatio > 0.25
                            ? { text: 'text-red-500', bg: pvIsAvailable ? (isDarkMode ? 'bg-red-500/15' : 'bg-red-50') : 'bg-white/15', border: 'border-red-400/50', num: 'text-red-500' }
                            : pvChokiRatio > 0.15
                            ? { text: 'text-yellow-500', bg: pvIsAvailable ? (isDarkMode ? 'bg-yellow-500/15' : 'bg-yellow-50') : 'bg-white/15', border: 'border-yellow-400/50', num: 'text-yellow-500' }
                            : null;
                        const pvRusuRatio = pvTotalBase > 0 ? pvMikomiRusuCount / pvTotalBase : 0;
                        const pvRusuAccent = pvRusuRatio > 0.45
                            ? { text: 'text-red-500', bg: pvIsAvailable ? (isDarkMode ? 'bg-red-500/15' : 'bg-red-50') : 'bg-white/15', border: 'border-red-400/50', num: 'text-red-500' }
                            : pvRusuRatio > 0.30
                            ? { text: 'text-yellow-500', bg: pvIsAvailable ? (isDarkMode ? 'bg-yellow-500/15' : 'bg-yellow-50') : 'bg-white/15', border: 'border-yellow-400/50', num: 'text-yellow-500' }
                            : null;
                        // 背景スタイル（受付可：白背景、それ以外：ステータスカラー）
                        const pvGradientStyle: React.CSSProperties = pvIsAvailable ? {} : { backgroundColor: statusCardHexFor(status, isDarkMode) };
                        const pvCounterCardBase = pvIsAvailable
                            ? isDarkMode ? 'bg-white/5 border border-[#0193be]/25 hover:bg-white/10' : 'bg-white/70 border border-[#0193be]/20 hover:bg-white/90'
                            : 'bg-white/15 border border-white/30 hover:bg-white/25';
                        const pvCounterLabel = pvIsAvailable ? (isDarkMode ? 'text-[#0193be]/70' : 'text-[#0193be]/70') : 'text-white/70';
                        const pvCounterNum = pvIsAvailable ? 'text-[#0193be]' : 'text-white';
                        const pvDivider = pvIsAvailable ? (isDarkMode ? 'border-[#0193be]/20' : 'border-[#0193be]/15') : 'border-white/25';

                        return (
                          <div key={previewMember} className="animate-wipe-in-down-slow">
                            <div className="mb-4">
                              {/* previewMember ヘッダーカード */}
                              <div
                                  className={`rounded-xl overflow-hidden transition-colors duration-500 ${pvIsAvailable ? (isDarkMode ? 'bg-white/5 border border-[#0193be]/25' : 'bg-white/70 border border-[#0193be]/20') : ''}`}
                                  style={pvGradientStyle}
                              >
                                  {/* 上部：プロフィール + 基本情報 */}
                                  <div className="flex items-center gap-4 px-5 pt-5 pb-4 max-sm:gap-3 max-sm:px-3 max-sm:pt-3 max-sm:pb-3">
                                      <div
                                          className="relative flex-shrink-0 w-24 h-24 max-sm:w-16 max-sm:h-16 rounded-full flex items-center justify-center transition-colors duration-500"
                                          style={{ boxShadow: pvRingBoxShadow }}
                                      >
                                          {selectedUserDetails.profilePicture ? (
                                              <img src={selectedUserDetails.profilePicture} alt={previewMember} className="w-24 h-24 max-sm:w-16 max-sm:h-16 rounded-full object-cover" />
                                          ) : (
                                              <div className="w-24 h-24 max-sm:w-16 max-sm:h-16 rounded-full bg-slate-200 flex items-center justify-center">
                                                  <UserIcon className={`w-12 h-12 ${pvIsAvailable ? 'text-[#0193be]/80' : 'text-slate-400'}`} />
                                              </div>
                                          )}
                                      </div>
                                      <div className="flex-1 min-w-0">
                                          {selectedUserDetails.comment && (
                                              <div className="mb-2">
                                                  <div className={`relative inline-block px-3 py-1.5 rounded-lg shadow-sm`} style={{ backgroundColor: bubbleHexFor(status, isDarkMode) }}>
                                                      <div className="flex items-baseline gap-2">
                                                          <p className="text-sm font-bold text-white">{selectedUserDetails.comment}</p>
                                                          {selectedUserDetails.commentUpdatedAt && (
                                                              <span className="text-xs text-white/80 whitespace-nowrap">{formatRelativeTime(selectedUserDetails.commentUpdatedAt)}</span>
                                                          )}
                                                      </div>
                                                      <div className="absolute top-full left-6 w-0 h-0 border-r-[12px] border-r-transparent" style={{ borderTopWidth: '6px', borderTopColor: bubbleHexFor(status, isDarkMode) }}></div>
                                                  </div>
                                              </div>
                                          )}
                                          <div className="flex items-center gap-2 flex-wrap">
                                              <h2 className={`text-4xl max-sm:text-3xl font-black tracking-tight ${pvTextColor}`}>{previewMember}</h2>
                                              <button
                                                  hidden={pvIsBot}
                                                  onClick={() => handleShowUserSchedule(previewMember)}
                                                  className={`${pvTextColor} opacity-60 hover:opacity-100 p-1 rounded-full ${pvIsAvailable ? 'hover:bg-slate-200/60' : 'hover:bg-white/20'} transition`}
                                                  title={`${previewMember}さんのスケジュールを表示`}
                                              >
                                                  <CalendarIcon className="w-5 h-5" />
                                              </button>
                                              <span className={`ml-1 px-2 py-0.5 rounded-full text-xs font-bold ${pvStatusBgColor} text-white`}>{status}</span>
                                          </div>
                                          <div className={`mt-1 flex items-center gap-3 text-sm flex-wrap ${pvTextColor} opacity-75`}>
                                              {((selectedUserDetails.availableProducts && selectedUserDetails.availableProducts.length > 0) || selectedUserDetails.isLinePrechecker || selectedUserDetails.isElecChecker) && (
                                                  <span className="font-semibold">{getProductsLabel(selectedUserDetails)}</span>
                                              )}
                                              {!selectedUserDetails.isBot && (selectedUserDetails.workStart || selectedUserDetails.workEnd) && (
                                                  <>
                                                      {((selectedUserDetails.availableProducts && selectedUserDetails.availableProducts.length > 0) || selectedUserDetails.isLinePrechecker || selectedUserDetails.isElecChecker) && (
                                                          <span className="opacity-40">|</span>
                                                      )}
                                                      <span>{formatWorkTime(selectedUserDetails.workStart ?? '11:00')} - {formatWorkTime(selectedUserDetails.workEnd ?? '20:00')}</span>
                                                  </>
                                              )}
                                          </div>
                                      </div>
                                  </div>
                                  {/* 区切り線 */}
                                  {!pvIsBot && <div className={`mx-5 max-sm:mx-3 border-t ${pvDivider}`} />}
                                  {/* 下部：カウンターゾーン(ボットには出さない) */}
                                  <div className={pvIsBot ? 'hidden' : 'grid grid-cols-3 gap-2 px-5 py-2 max-sm:px-3'}>
                                      <div className={`flex flex-col items-center rounded-lg px-3 py-1.5 transition-colors ${pvCounterCardBase}`}>
                                          <span className={`text-xl font-black tabular-nums leading-none ${pvCounterNum}`}>{pvMikomiCount}</span>
                                          <span className={`text-xs font-bold tracking-wide ${pvCounterLabel}`}>見込</span>
                                      </div>
                                      <div className={`flex flex-col items-center rounded-lg px-3 py-1.5 transition-colors ${pvRusuAccent ? `${pvRusuAccent.bg} ${pvRusuAccent.border} border` : pvCounterCardBase}`}>
                                          <span className={`text-xl font-black tabular-nums leading-none ${pvRusuAccent ? pvRusuAccent.num : pvCounterNum}`}>{pvMikomiRusuCount}</span>
                                          <span className={`text-xs font-bold tracking-wide ${pvRusuAccent ? pvRusuAccent.text : pvCounterLabel}`}>見込留守</span>
                                      </div>
                                      <div className={`flex flex-col items-center rounded-lg px-3 py-1.5 transition-colors ${pvChokiAccent ? `${pvChokiAccent.bg} ${pvChokiAccent.border} border` : pvCounterCardBase}`}>
                                          <span className={`text-xl font-black tabular-nums leading-none ${pvChokiAccent ? pvChokiAccent.num : pvCounterNum}`}>{pvChokiCount}</span>
                                          <span className={`text-xs font-bold tracking-wide ${pvChokiAccent ? pvChokiAccent.text : pvCounterLabel}`}>長期見込</span>
                                      </div>
                                  </div>
                              </div>
                            </div>
                            <CallList 
                              calls={sortedCalls.filter(c => c.assignee === previewMember)}
                              selectedMember={previewMember}
                              onUpdateCall={handleUpdateCall}
                              onSelectCall={handleSelectCall}
                              highlightedCallId={highlightedCallId}
                              recentlyUpdatedCallId={recentlyUpdatedCallId}
                              recentlyAddedCallId={recentlyAddedCallId}
                              newCallIds={newCallIds}
                              members={assigneesForEditing}
                              users={users}
                              currentUser={currentUser}
                              normalDuplicateIds={normalDuplicateIds}
                              precheckDuplicateIds={precheckDuplicateIds}
                              isDarkMode={isDarkMode}
                              allCallsForPrecheckerCheck={calls}
                            />
                          </div>
                        );
                      })()
                    ) : (
                      <div className="text-center py-20 px-6">
                        <h2 className={`text-8xl max-sm:text-6xl font-bold font-inconsolata select-none transition-colors duration-500 ${isFormVisible || isShiftCalendarVisible ? 'text-[#0193be]' : (isDarkMode ? 'text-slate-600' : 'text-slate-300')}`}>Mykonos</h2>
                      </div>
                    )}
                  </div>
                ) : (
                  <CallList 
                    calls={filteredCalls}
                    selectedMember={
                      displayViewMode === 'mine' ? currentUser.name
                      : displayViewMode === 'precheck' ? PRECHECKER_ASSIGNEE_NAME
                      : displayViewMode === 'elec' ? ELEC_ASSIGNEE_NAME
                      : selectedMember
                    }
                    onUpdateCall={handleUpdateCall}
                    onCreateCall={(data) => {
                      const now = new Date().toISOString();
                      _createCall({
                        customerId: data.customerId ?? '',
                        requester: data.requester ?? currentUser.name,
                        assignee: data.assignee ?? ELEC_ASSIGNEE_NAME,
                        listType: data.listType ?? '回線',
                        rank: data.rank ?? 'ジライフ契確',
                        dateTime: data.dateTime ?? `${now.split('T')[0]}T順次`,
                        notes: data.notes ?? '',
                        emoji: data.emoji ?? '',
                        absenceCount: data.absenceCount ?? 0,
                      });
                    }}
                    onSelectCall={handleSelectCall}
                    highlightedCallId={highlightedCallId}
                    recentlyUpdatedCallId={recentlyUpdatedCallId}
                    recentlyAddedCallId={recentlyAddedCallId}
                    newCallIds={newCallIds}
                    members={assigneesForEditing}
                    users={users}
                    isPrecheckTheme={isPrecheckContext}
                    isElecTheme={isElecContext}
                    currentUser={currentUser}
                    normalDuplicateIds={normalDuplicateIds}
                    precheckDuplicateIds={precheckDuplicateIds}
                    isDarkMode={isDarkMode}
                    allCallsForPrecheckerCheck={calls}
                  />
                )}
            </div>
            </div>{/* /フェードトランジションラッパー */}
          </div>
        </div>
      </main>

      <footer className={`relative px-4 sm:px-6 lg:px-8 py-3 text-center text-sm border-t border-b overflow-hidden ${isDarkHeader ? 'text-white border-white/20' : (isDarkMode ? 'text-[#0193be]/80 border-white/10' : 'text-[#0193be]/80 border-slate-200')}`}>
        {/* フッター背景レイヤー */}
        <div aria-hidden="true" className="absolute inset-0 pointer-events-none">
          <div className="absolute inset-0 header-white-fade transition-opacity duration-500" style={{ opacity: displayViewMode === 'others' && !isDarkMode ? 1 : 0 }} />
          <div className="absolute inset-0 header-dark-fade transition-opacity duration-500" style={{ opacity: displayViewMode === 'others' && isDarkMode ? 1 : 0 }} />
          <div className="absolute inset-0 header-gradient-blue transition-opacity duration-500" style={{ opacity: displayViewMode === 'mine' ? 1 : 0 }} />
          <div className="absolute inset-0 header-gradient-teal transition-opacity duration-500" style={{ opacity: displayViewMode === 'precheck' ? 1 : 0 }} />
          <div className="absolute inset-0 header-gradient-pink transition-opacity duration-500" style={{ opacity: displayViewMode === 'elec' ? 1 : 0 }} />
        </div>
        <p className="relative font-inconsolata">&copy; {new Date().getFullYear()} Mykonos. All rights reserved.</p>
      </footer>

      {/* アイコン変更用の隠しファイル入力 */}
      <input
        ref={iconFileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleIconFileChange}
      />
      
      {/* 新しいバージョンのお知らせ(画面の下。ほかの画面より手前に出す) */}
      {updateAvailable && !updateSnoozedUntil && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[95] w-[calc(100%-2rem)] max-w-xl" role="status">
          <div className={`rounded-xl shadow-2xl border px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2 ${isDarkMode ? 'bg-[#1a2234] border-[#0193be] text-slate-100' : 'bg-white border-[#0193be] text-slate-700'}`}>
            <div className="flex-1 min-w-[220px]">
              <div className="font-bold text-sm text-[#0193be]">Mykonos の新しいバージョンがあります</div>
              <div className="text-xs mt-0.5">入力中の内容があれば先に保存してから、再読み込みしてください。</div>
            </div>
            <button
              type="button"
              onClick={() => setUpdateSnoozedUntil(Date.now() + 30 * 60 * 1000)}
              className={`px-3 py-1.5 rounded-md text-sm border ${isDarkMode ? 'border-slate-600 hover:bg-slate-700' : 'border-slate-300 hover:bg-slate-100'}`}
            >あとで</button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-1.5 rounded-md text-sm font-bold text-white bg-[#0193be] hover:bg-[#017a9c]"
            >再読み込み</button>
          </div>
        </div>
      )}

      {/* 未確認のアナウンス: 画面中央に表示(重要なものがあれば赤、なければ青) */}
      {showAnnounceDialog && (() => {
        const hasImportant = importantUnread.length > 0;
        return (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-[44]">
          <div className={`${isDarkMode ? 'bg-[#1a2234] text-slate-200' : 'bg-white text-slate-700'} rounded-xl shadow-2xl w-full max-w-md max-h-[90vh] flex flex-col`} role="dialog" aria-modal="true" aria-label="未確認のアナウンス">
            <div className={`p-4 border-b text-white rounded-t-xl ${hasImportant ? 'border-red-300 bg-red-500' : 'border-[#0193be] bg-[#0193be]'}`}>
              <h2 className="text-lg font-bold">{hasImportant ? '重要なアナウンスがあります' : '未確認のアナウンスがあります'}</h2>
              <p className="text-xs mt-0.5 opacity-90">
                Mikonote に、まだ確認していないアナウンスが {unreadForDialog.length} 件あります{hasImportant ? `(うち重要 ${importantUnread.length} 件)` : ''}。
              </p>
            </div>
            <div className="p-3 overflow-y-auto space-y-2">
              {unreadForDialog.map(n => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => { closeAnnounceDialog(); setNotesInitialId(n.id); setIsNotesOpen(true); }}
                  className={`w-full text-left rounded-lg border px-3 py-2 transition ${isDarkMode ? 'border-slate-600 hover:bg-slate-700/60' : 'border-slate-200 hover:bg-slate-100'}`}
                >
                  <div className="font-bold text-sm flex items-center gap-1.5">
                    {n.announceImportant && <span className="bg-red-500 text-white text-[10px] font-bold rounded-full px-1.5 whitespace-nowrap">重要</span>}
                    <span className="truncate">{n.title || '(無題)'}</span>
                  </div>
                  <div className={`text-xs mt-0.5 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    {n.owner} さんから
                    {n.announceDue && (
                      <span className={isAnnounceOverdue(n.announceDue) ? 'ml-2 font-bold text-red-500' : 'ml-2 font-bold'}>
                        {isAnnounceOverdue(n.announceDue) ? '期限切れ' : '期限'} {formatAnnounceDue(n.announceDue)}
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
            <div className={`p-3 border-t flex justify-end gap-2 ${isDarkMode ? 'border-slate-700' : 'border-slate-200'}`}>
              <button
                type="button"
                onClick={closeAnnounceDialog}
                className={`px-4 py-2 rounded-md text-sm border ${isDarkMode ? 'border-slate-600 hover:bg-slate-700' : 'border-slate-300 hover:bg-slate-100'}`}
              >あとで</button>
              <button
                type="button"
                onClick={() => { closeAnnounceDialog(); setNotesInitialId(unreadForDialog[0].id); setIsNotesOpen(true); }}
                className="px-5 py-2 rounded-md text-sm font-bold text-white bg-[#0193be] hover:bg-[#017a9c]"
              >開いて確認する</button>
            </div>
          </div>
        </div>
        );
      })()}

      <CallDetailModal 
        calls={selectedCall ? [selectedCall] : searchResults}
        duplicateCalls={pendingDuplicate?.existingCalls}
        selectedCallDuplicates={selectedCallDuplicates}
        onClose={() => {
            setSelectedCall(null);
            setSearchResults(null);
            setIsSearchDeleted(false);
            handleCancelDuplicateCreation();
        }}
        onJump={handleJumpToCall}
        onReactivate={handleReactivateCall}
        showJumpButton={!!searchResults && !isSearchDeleted}
        isDeletedSearch={isSearchDeleted}
        isConfirmingDuplicate={!!pendingDuplicate}
        onConfirmDuplicate={handleConfirmDuplicateCreation}
        isPrecheckTheme={isPrecheckTheme || isElecTheme}
        users={users}
      />

      {isUsageGuideOpen && (
        <Suspense fallback={null}>
          <UsageGuideModal isDarkMode={isDarkMode} onClose={() => setIsUsageGuideOpen(false)} />
        </Suspense>
      )}

      {isNotesOpen && currentUser && (
        <Suspense fallback={null}>
          <NotesPanel
            api={notesApi}
            me={currentUser}
            users={users}
            isDarkMode={isDarkMode}
            initialNoteId={notesInitialId}
            onClose={() => { void notesApi.flushAll(); setIsNotesOpen(false); setNotesInitialId(null); }}
            minimized={isNotesMinimized}
            onMinimize={() => { void notesApi.flushAll(); setIsNotesMinimized(true); }}
            onExpand={() => setIsNotesMinimized(false)}
          />
        </Suspense>
      )}

      {moveToNoteCall && currentUser && (
        <Suspense fallback={null}>
          <MoveToNoteModal
            call={calls.find(c => c.id === moveToNoteCall.id) ?? moveToNoteCall}
            api={notesApi}
            me={currentUser}
            users={users}
            isDarkMode={isDarkMode}
            onUpdateCall={handleUpdateCall}
            onClose={() => setMoveToNoteCall(null)}
            onOpenNote={(id) => {
              setSelectedCall(null);
              setSearchResults(null);
              setNotesInitialId(id);
              setIsNotesOpen(true);
            }}
          />
        </Suspense>
      )}

      <ConfirmationModal
        isOpen={!!pendingNoTime}
        onClose={() => setPendingNoTime(null)}
        onConfirm={() => { void handleConfirmNoTime(); }}
        title={`「${pendingNoTime?.time ?? ''}」の確認`}
        titleClassName="text-red-600"
        confirmLabel="このまま進める"
        cancelLabel={pendingNoTime?.kind === 'update' ? (pendingNoTime.onApplied ? '戻って直す' : 'やめる') : '戻って選び直す'}
      >
        {pendingNoTime && (
          <div data-no-time-confirm>
            <p className="font-bold text-red-600">
              自分以外のメンバーの案件に「時設なし」「待機中」を立てるのは、原則禁止です。
            </p>
            {pendingNoTime.kind === 'update' && pendingNoTime.already ? (
              <p className="mt-2" data-no-time-confirm-already>
                <strong className="text-slate-800">{pendingNoTime.assignee}</strong>さんの
                <strong className="text-slate-800 mx-1">「{pendingNoTime.time}」</strong>
                の案件を、そのまま編集しようとしています。
              </p>
            ) : (
              <p className="mt-2">
                <strong className="text-slate-800">{pendingNoTime.assignee}</strong>さんの案件を
                <strong className="text-slate-800 mx-1">「{pendingNoTime.time}」</strong>
                {pendingNoTime.kind === 'create' ? 'で作成しようとしています。' : 'にしようとしています。'}
              </p>
            )}
            <p className="mt-2">時刻が無いため、{pendingNoTime.assignee}さんに通知が届かず、気づかれないおそれがあります。</p>
            <p className="mt-2">やむを得ない場合だけ、「このまま進める」を押してください。</p>
          </div>
        )}
      </ConfirmationModal>

      <ConfirmationModal
        isOpen={!!pendingNonWorkingDayConfirmation}
        onClose={() => setPendingNonWorkingDayConfirmation(null)}
        onConfirm={handleConfirmNonWorkingDayCreation}
        title="非稼働日の確認"
      >
        {pendingNonWorkingDayConfirmation && (
          <div>
            <p>
              <strong className="text-slate-800">{pendingNonWorkingDayConfirmation.assignee}</strong>さんは、依頼希望日である
              <strong className="text-slate-800 mx-1">{pendingNonWorkingDayConfirmation.dateTime.split('T')[0].replace(/-/g, '/')}</strong>
              を非稼働日として設定しています。
            </p>
            <p className="mt-2">このまま依頼を作成しますか？</p>
          </div>
        )}
      </ConfirmationModal>

      <ConfirmationModal
        isOpen={!!pendingNonWorkingUpdate}
        onClose={() => setPendingNonWorkingUpdate(null)}
        onConfirm={handleConfirmNonWorkingUpdate}
        title="非稼働日の確認"
      >
        {pendingNonWorkingUpdate && (
          <div data-non-working-update>
            <p>
              <strong className="text-slate-800">{pendingNonWorkingUpdate.assignee}</strong>さんは、
              <strong className="text-slate-800 mx-1">{pendingNonWorkingUpdate.date.replace(/-/g, '/')}</strong>
              を非稼働日として設定しています。
            </p>
            <p className="mt-2">このまま変更しますか？</p>
          </div>
        )}
      </ConfirmationModal>

      <ConfirmationModal
        isOpen={!!pendingUnavailableTodayConfirmation}
        onClose={() => setPendingUnavailableTodayConfirmation(null)}
        onConfirm={handleConfirmUnavailableTodayCreation}
        title="当日受付不可の確認"
      >
        {pendingUnavailableTodayConfirmation && (
          <div>
            <p>
              <strong className="text-slate-800">{pendingUnavailableTodayConfirmation.assignee}</strong>さんは現在
              <strong className="text-slate-800 mx-1">「当日受付不可」</strong>
              に設定されています。
            </p>
            <p className="mt-2">このまま本日付で依頼を作成しますか？</p>
          </div>
        )}
      </ConfirmationModal>

      {/* 立て込みの確認: すぐ対応する案件がたまっているので、「一時受付不可」にするかを聞く(非稼働日・アナウンスの画面が出ている間は待つ) */}
      <ConfirmationModal
        isOpen={busyPromptOpen && notificationSettings.busyPromptEnabled !== false && busyCalls.length >= BUSY_THRESHOLD && scheduleWarnChecked && !scheduleWarn && !showAnnounceDialog && !selectedCall}
        onClose={() => { rememberBusyAsked(); setBusyPromptOpen(false); }}
        onConfirm={() => { rememberBusyAsked(); setBusyPromptOpen(false); void handleUpdateUserStatus(currentUser.name, '一時受付不可'); }}
        title="稼働ステータスの確認"
        confirmLabel="一時受付不可にする"
        confirmClassName="bg-yellow-500 text-white hover:bg-yellow-600"
        brandHeader
        cancelLabel="受付可のまま"
      >
        <div data-busy-prompt>
          <p>
            時設が直近の案件が<strong className="text-slate-800 mx-1">{busyCalls.length}件</strong>あります。
            稼働ステータスを<strong className="text-slate-800 mx-1">「一時受付不可」</strong>にしますか？
          </p>
          <p className="mt-3 text-xs text-slate-500">「一時受付不可」は、90分たつと自動で「受付可」に戻ります。</p>
          <p data-busy-prompt-hint className="mt-1 text-xs text-slate-500">この確認は、マイメニューの「通知設定」→「直近の案件が多いときの確認」でオフにできます。</p>
          <ul data-busy-list className="mt-3 max-h-[40vh] overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-200">
            {busyCalls.map(({ call, time, order }) => (
              <li key={call.id} data-busy-item={call.id}>
                <button
                  type="button"
                  // 案件の詳細を開いている間だけ、この確認は隠す(詳細を閉じると、ここに戻る)
                  onClick={() => handleSelectCall(call)}
                  title="この案件を開きます(閉じると、この確認に戻ります)"
                  className="w-full text-left px-3 py-2 flex items-center gap-2 hover:bg-slate-50 transition"
                >
                  <span className="flex-1 min-w-0 truncate text-sm font-semibold text-slate-800">{call.customerId}</span>
                  <span className={`w-[5.5rem] flex-shrink-0 text-sm font-bold tabular-nums ${time === '至急' ? 'text-red-600' : time === 'このあとOK' ? 'text-amber-600' : order < busyNowMin ? 'text-red-600' : 'text-slate-700'}`} title={order >= 0 && order < busyNowMin ? '時刻を過ぎています' : undefined}>{time}</span>
                  <span className="w-[4.75rem] flex-shrink-0 text-center text-xs font-bold rounded px-1.5 py-0.5 whitespace-nowrap" style={RANK_STYLES[call.rank] ?? { backgroundColor: '#64748b', color: '#fff' }}>{call.rank}</span>
                  <span className="w-[5.5rem] flex-shrink-0 text-xs text-slate-500 truncate">{call.requester}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </ConfirmationModal>

      <ConfirmationModal
        isOpen={!!pendingUnavailableConfirmation}
        onClose={() => setPendingUnavailableConfirmation(null)}
        onConfirm={handleConfirmUnavailableCreation}
        title="一時受付不可の確認"
      >
        {pendingUnavailableConfirmation && (
          <div>
            <p>
              <strong className="text-slate-800">{pendingUnavailableConfirmation.assignee}</strong>さんは現在
              <strong className="text-slate-800 mx-1">「一時受付不可」</strong>
              に設定されています。
            </p>
            <p className="mt-2">このまま本日付で緊急の依頼を作成しますか？</p>
          </div>
        )}
      </ConfirmationModal>

      {currentUser.isLoggedInAsAdmin && (
        <AdminMenu
            isOpen={isAdminMenuOpen}
            onClose={() => setIsAdminMenuOpen(false)}
            users={users}
            currentUser={currentUser}
            onSave={handleAdminSave}
            onResetUserPassword={handleResetUserPassword}
            announcement={announcement}
            onSetAnnouncement={handleSetAnnouncement}
            announcementExpiresAt={announcementExpiresAt}
            onSetAnnouncementExpiresAt={handleSetAnnouncementExpiresAt}
            announcementPriority={announcementPriority}
            onSetAnnouncementPriority={handleSetAnnouncementPriority}
            workRules={workRules}
            onSetWorkRules={handleSetWorkRules}
            appVersion={appVersion}
            onSetAppVersion={handleSetAppVersion}
            onCreateTasks={handleCreateBulkTasks}
            alerts={alerts}
            onJumpToMember={handleJumpToMember}
            calls={calls}
            onOpenSchedule={(user) => { setIsAdminMenuOpen(false); setScheduleOpenedFromAdmin(true); setIsScheduleViewReadOnly(false); setScheduleViewingUser(user); }}
            onUpdateWorkHours={(userName, workStart, workEnd, autoUnavailableOffset) =>
              handleSaveWorkHours(workStart, workEnd, autoUnavailableOffset, userName)
            }
            commitAvailable={dailyCommits.available}
            commitDate={dailyCommits.date}
            dailyCommits={dailyCommits.commits}
            onSetDailyCommit={dailyCommits.adminSet}
            dailyTargets={dailyTargets}
            dailyTargetFirsts={dailyTargetFirsts}
            onSetDailyTargets={handleSetDailyTargets}
            feedbackReports={feedbackReports}
            onDeleteFeedback={async (id) => {
              await apiDeleteFeedbackReport(id);
              setFeedbackReports(prev => prev.filter(r => r.id !== id));
            }}
            onMarkFeedbackRead={async (id) => {
              await apiMarkFeedbackRead(id);
              setFeedbackReports(prev => prev.map(r => r.id === id ? { ...r, isRead: true } : r));
            }}
        />
      )}

      {currentUserWithData && (
        <ScheduleModal
          isOpen={isScheduleModalOpen}
          onClose={() => setIsScheduleModalOpen(false)}
          user={currentUserWithData}
          onSave={handleUpdateNonWorkingDays}
        />
      )}

      {/* 非稼働日の入れ忘れ: そのまま設定できる画面(アナウンスの画面より先に出す) */}
      {currentUserWithData && scheduleWarn && (
        <ScheduleModal
          isOpen
          onClose={() => setScheduleWarn(null)}
          user={currentUserWithData}
          onSave={handleUpdateNonWorkingDays}
          warning={scheduleWarn}
        />
      )}

      {/* AdminMenu からメンバーのスケジュールを編集 / 一般ユーザーが閲覧するモーダル */}
      {scheduleViewingUser && (
        <ScheduleModal
          isOpen={!!scheduleViewingUser}
          onClose={() => {
            setScheduleViewingUser(null);
            setIsScheduleViewReadOnly(false);
            if (scheduleOpenedFromAdmin) {
              setIsAdminMenuOpen(true);
              setScheduleOpenedFromAdmin(false);
            }
          }}
          user={scheduleViewingUser}
          onSave={isScheduleViewReadOnly ? undefined : handleUpdateNonWorkingDays}
          readOnly={isScheduleViewReadOnly}
          onDateSelect={
            // 自分以外のメンバーを readOnly 表示している場合のみ新規作成連携を有効にする
            isScheduleViewReadOnly && scheduleViewingUser.name !== currentUser?.name
              ? handleScheduleDateSelect
              : undefined
          }
        />
      )}

      {/* 当日コミット：マイメニューから開く画面(未設定なら入力、設定済みなら確認だけ) */}
      <DailyCommitModal
        isOpen={isCommitModalOpen && takesCommit}
        mode="menu"
        commit={myDailyCommit}
        date={dailyCommits.date}
        onSubmit={async (main, sub) => { await dailyCommits.submitMine(main, sub); setIsCommitModalOpen(false); }}
        onClose={() => setIsCommitModalOpen(false)}
      />
      {/* 当日コミット：その日に初めて開いた時に出す画面(ほかの画面より手前に出す) */}
      <DailyCommitModal
        isOpen={isCommitPromptOpen && isCommitMissing && !isCommitModalOpen}
        mode="prompt"
        commit={null}
        date={dailyCommits.date}
        onSubmit={async (main, sub) => { await dailyCommits.submitMine(main, sub); }}
        onClose={handleCommitLater}
      />

      {currentUserWithData && (
        <PasswordSettingsModal
            isOpen={isPasswordModalOpen}
            onClose={() => setIsPasswordModalOpen(false)}
            onSave={handleUpdatePassword}
            currentUserPassword={currentUserWithData.password}
        />
      )}

      {currentUserWithData && (
        <CommentModal
          isOpen={isCommentModalOpen}
          onClose={() => setIsCommentModalOpen(false)}
          onSave={(comment, buttonEl) => {
            if (buttonEl) firePostAnimation(buttonEl);
            handleSaveComment(comment);
            // プロフィールから「ひとこと」を書き換えたときも、タイムラインにポストとして残す
            const text = comment.trim();
            const before = (currentUserWithData.comment || '').trim();
            if (mikopos.available && text && text !== before) {
              mikopos.post({ body: text.slice(0, 120), mentions: [] }).catch(() => {});
            }
          }}
          initialComment={currentUserWithData.comment || ''}
        />
      )}

      {/* 稼働時間設定モーダル */}
      {currentUserWithData && (
        <WorkHoursModal
          isOpen={isWorkHoursModalOpen}
          onClose={() => setIsWorkHoursModalOpen(false)}
          user={currentUserWithData}
          onSave={(workStart, workEnd, autoUnavailableOffset) =>
            handleSaveWorkHours(workStart, workEnd, autoUnavailableOffset)
          }
        />
      )}

      {/* 稼働ルールポップアップモーダル */}
      {isWorkRulesModalOpen && workRules && (
        <div
          className="fixed inset-0 z-[300] flex items-center justify-center p-4"
          onClick={() => setIsWorkRulesModalOpen(false)}
        >
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
          <div
            className={`relative w-full max-w-lg rounded-2xl shadow-2xl ${isDarkMode ? 'bg-[#1e2535] text-white' : 'bg-white text-slate-800'} overflow-hidden`}
            onClick={e => e.stopPropagation()}
          >
            {/* ヘッダー */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#0193be]/20">
              <div className="flex items-center gap-2">
                <ClipboardDocumentListIcon className="w-5 h-5 text-[#0193be]" />
                <h2 className="text-lg font-bold text-[#0193be]">稼働ルール</h2>
              </div>
              <button
                onClick={() => setIsWorkRulesModalOpen(false)}
                className={`p-1.5 rounded-full transition-colors ${isDarkMode ? 'hover:bg-white/10 text-white/60 hover:text-white' : 'hover:bg-slate-100 text-slate-400 hover:text-slate-600'}`}
                aria-label="閉じる"
              >
                <XMarkIcon className="w-5 h-5" />
              </button>
            </div>
            {/* 本文 */}
            <div className="px-6 py-5 max-h-[60vh] overflow-y-auto">
              <p className={`text-sm leading-relaxed whitespace-pre-wrap ${isDarkMode ? 'text-white/85' : 'text-slate-700'}`}>
                {workRules}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 通知設定モーダル */}
      <NotificationSettingsModal
        isOpen={isNotificationSettingsModalOpen}
        onClose={() => setIsNotificationSettingsModalOpen(false)}
        settings={notificationSettings}
        onChange={handleNotificationSettingsChange}
        isLinePrechecker={!!currentUser?.isLinePrechecker}
        isElecChecker={!!currentUser?.isElecChecker}
        onRequestPermission={handleRequestNotificationPermission}
        notificationPermission={
          !('Notification' in window)
            ? 'unsupported'
            : Notification.permission
        }
      />

      {/* バグ報告・要望モーダル */}
      <FeedbackModal
        isOpen={isFeedbackModalOpen}
        onClose={() => setIsFeedbackModalOpen(false)}
        onSubmit={async (type, title, body) => {
          if (!currentUser) return;
          await submitFeedbackReport({ type, title, body, reporter: currentUser.name });
          // 送信後に手動で再取得（Realtimeが遅延する場合の保険）
          fetchFeedbackReports().then(setFeedbackReports).catch(() => {});
        }}
      />
      
      {/* scheduleViewingUser の readOnly モーダルは AdminMenu 用の編集モーダル（上記）に統合済み */}

      {/* プロフィール画像拡大ポップアップ */}
      {profilePopupUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setProfilePopupUser(null)}
        >
          {/* オーバーレイ */}
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />

          {/* コンテンツ */}
          <div
            className="relative flex flex-col items-center gap-5 animate-fade-in-up"
            onClick={e => e.stopPropagation()}
          >
            {/* 閉じるボタン */}
            <button
              onClick={() => setProfilePopupUser(null)}
              className="absolute -top-3 -right-3 z-10 w-8 h-8 rounded-full bg-white/90 shadow-lg flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-white transition"
              aria-label="閉じる"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>

            {/* 拡大画像 */}
            {(() => {
              const pu = profilePopupUser;
              const isSelf = pu.name === currentUser.name;
              const ringHex: Record<string, string> = {
                '受付可': '#0193be',
                '一時受付不可': '#eab308',
                '当日受付不可': '#ef4444',
                '非稼働': '#64748b',
              };
              const color = ringHex[pu.availabilityStatus] ?? '#0193be';
              return (
                <>
                  <div
                    className="w-[346px] h-[346px] rounded-full shadow-2xl overflow-hidden flex-shrink-0"
                    style={{ outline: `5px solid ${color}`, outlineOffset: '4px' }}
                  >
                    {pu.profilePicture ? (
                      <img src={pu.profilePicture} alt={pu.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-slate-200 flex items-center justify-center">
                        <UserIcon className="w-48 h-48 text-slate-400" />
                      </div>
                    )}
                  </div>

                  {/* 名前 */}
                  <p className="text-2xl font-bold text-white drop-shadow">{pu.name}</p>

                  {/* コメント（設定されている場合のみ） */}
                  {pu.comment && (
                    <div
                      className="relative px-5 py-3 rounded-xl shadow-lg max-w-xs text-center"
                      style={{ backgroundColor: color }}
                    >
                      {/* 吹き出しの三角 */}
                      <div
                        className="absolute -top-2 left-1/2 -translate-x-1/2 w-0 h-0"
                        style={{
                          borderLeft: '8px solid transparent',
                          borderRight: '8px solid transparent',
                          borderBottom: `8px solid ${color}`,
                        }}
                      />
                      <p className="text-white font-semibold text-base leading-snug">{pu.comment}</p>
                      {pu.commentUpdatedAt && (
                        <p className="text-white/70 text-xs mt-1">{formatRelativeTime(pu.commentUpdatedAt)}</p>
                      )}
                    </div>
                  )}

                  {/* 自分の場合：ステータス変更ボタン群 */}
                  {isSelf && (
                    <div className="flex flex-wrap justify-center gap-2 mt-1">
                      {AVAILABILITY_STATUS_OPTIONS.map(status => {
                        const statusStyles = AVAILABILITY_STATUS_STYLES[status];
                        const isActive = pu.availabilityStatus === status;
                        return (
                          <button
                            key={status}
                            onClick={() => {
                              handleUpdateUserStatus(currentUser.name, status);
                              setProfilePopupUser(prev => prev ? { ...prev, availabilityStatus: status as typeof pu.availabilityStatus } : null);
                            }}
                            className={`flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold shadow transition-all ${
                              isActive
                                ? 'ring-2 ring-white ring-offset-2 ring-offset-transparent scale-105 text-white'
                                : 'opacity-70 hover:opacity-100 text-white'
                            }`}
                            style={{ backgroundColor: isActive ? color : '#ffffff30' }}
                          >
                            <span className={`h-2.5 w-2.5 rounded-full ${statusStyles.bg}`} />
                            {status}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 32, fontFamily: 'sans-serif', background: '#f2f4f7', minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <h1 style={{ color: '#0193be', fontSize: 40, fontWeight: 'bold', marginBottom: 16, fontFamily: 'monospace' }}>Mykonos</h1>
          <div style={{ background: '#fff', border: '1px solid #fcc', borderRadius: 8, padding: 24, maxWidth: 400, width: '100%', textAlign: 'center', boxShadow: '0 2px 8px rgba(0,0,0,0.08)' }}>
            <p style={{ color: '#c00', fontWeight: 'bold', fontSize: 16, marginBottom: 8 }}>予期しないエラーが発生しました</p>
            <p style={{ color: '#555', fontSize: 14, marginBottom: 20 }}>再読み込みしても解決しない場合は管理者にご連絡ください。</p>
            {/* 原因を調べるときの手がかり(どのエラーだったか) */}
            <p data-error-detail style={{ color: '#999', fontSize: 11, marginBottom: 16, wordBreak: 'break-all' }}>{String(this.state.error?.message ?? this.state.error).slice(0, 200)}</p>
            <button
              onClick={() => { this.setState({ error: null }); window.location.reload(); }}
              style={{ padding: '10px 28px', background: '#0193be', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 14, fontWeight: 'bold' }}
            >
              再読み込み
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const AppWithBoundary: React.FC = () => (
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);

export default AppWithBoundary;
