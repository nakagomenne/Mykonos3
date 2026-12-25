
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import { CallRequest, User, FeedbackReport } from '../types';
import { TrashIcon, ShieldCheckIcon, StarIcon, CameraIcon, UserIcon, CloudArrowUpIcon, XMarkIcon, BellIcon, ChevronRightIcon, KeyIcon, CalendarIcon, ClockIcon } from './icons';
import WorkHoursModal from './WorkHoursModal';
import BulkTaskModal from './BulkTaskModal';
import ConfirmationModal from './ConfirmationModal';
import { ADMIN_USER_NAME, DEFAULT_INITIAL_PASSWORD, NAKAGOMI_INITIAL_PASSWORD, LIST_TYPE_RETIRED_FROM } from '../constants';
import { processProfileImage } from '../utils/imageUtils';
import { COMMIT_MAIN_MAX, COMMIT_SUB_MAX, COMMIT_SQL_FILE, DailyCommit, commitRevision, DailyTargets, TARGET_KEYS, TargetKey, DAILY_TARGET_MAX } from '../services/commitService';
import { fetchBoardOrder, boardNameKey } from '../services/boardService';

interface Alert {
  type: 'schedule' | 'overdue';
  userName: string;
  message: string;
}

interface AdminMenuProps {
    isOpen: boolean;
    onClose: () => void;
    users: User[];
    currentUser: User;
    onSave: (updatedUsers: User[], deletedUserNames: string[], renames: { from: string; to: string }[]) => void;
    onResetUserPassword: (userName: string) => void;
    announcement: string;
    onSetAnnouncement: (text: string) => void;
    announcementExpiresAt: string;
    onSetAnnouncementExpiresAt: (expiresAt: string) => void;
    announcementPriority: string;
    onSetAnnouncementPriority: (priority: string) => void;
    workRules: string;
    onSetWorkRules: (rules: string) => void;
    appVersion: string;
    onSetAppVersion: (version: string) => void;
    onCreateTasks: (taskData: Omit<CallRequest, 'id' | 'status' | 'createdAt' | 'assignee' | 'customerId'>, assignees: string[]) => void;
    alerts: Alert[];
    onJumpToMember: (userName: string) => void;
    calls?: CallRequest[];
    onOpenSchedule: (user: User) => void;
    onUpdateWorkHours?: (userName: string, workStart: string, workEnd: string, autoUnavailableOffset: number | null) => void;
    feedbackReports?: FeedbackReport[];
    onDeleteFeedback?: (id: string) => Promise<void>;
    onMarkFeedbackRead?: (id: string) => Promise<void>;
    /** 当日コミットを保存する表があるか(SQL 未実行なら false) */
    commitAvailable?: boolean;
    /** 今日の日付 "YYYY-MM-DD" */
    commitDate?: string;
    /** 今日の、全員の当日コミット */
    dailyCommits?: DailyCommit[];
    /** メンバーの今日のコミットを入れる・直す */
    onSetDailyCommit?: (userName: string, main: number, sub: number | null, asFix?: boolean) => Promise<void>;
    /** 今日の、商材ごとの当日目標(未設定の商材は入らない) */
    dailyTargets?: DailyTargets;
    /** 今日の、商材ごとの当日目標を保存する(空にした商材は未設定に戻る) */
    /** その日に最初に入れた当日目標(上方・下方の判定に使う) */
    dailyTargetFirsts?: DailyTargets;
    onSetDailyTargets?: (targets: DailyTargets, asFix?: boolean) => Promise<void>;
}

type AdminTab = 'alerts' | 'users' | 'commits' | 'announcement' | 'work_rules' | 'tasks' | 'version' | 'export' | 'feedback';
type ExportTarget = 'active' | 'completed' | 'all';
/** ユーザー管理で変えられる項目。開いている間にほかの更新が届いても、保存前の変更を残す */
const UNSAVED_KEEP_FIELDS: (keyof User)[] = ['isAdmin', 'isSuperAdmin', 'isLinePrechecker', 'isElecChecker', 'isBot', 'takesCommit', 'availableProducts', 'furigana'];

interface NewUserModalProps {
    onClose: () => void;
    onAddUser: (userData: Omit<User, 'createdAt' | 'isLoggedInAsAdmin' | 'availabilityStatus' | 'nonWorkingDays' | 'comment' | 'password'> & { password?: string }) => void;
    availableProductsOptions: string[];
}

const AddUserModal: React.FC<NewUserModalProps & { currentUserIsSuperAdmin: boolean }> = ({ onClose, onAddUser, availableProductsOptions, currentUserIsSuperAdmin }) => {
    const [name, setName] = useState('');
    const [furigana, setFurigana] = useState('');
    const [profilePicture, setProfilePicture] = useState<string | null>(null);
    const [availableProducts, setAvailableProducts] = useState<string[]>(['回線']);
    const [isAdmin, setIsAdmin] = useState(false);
    const [isSuperAdmin, setIsSuperAdmin] = useState(false);
    const [isLinePrechecker, setIsLinePrechecker] = useState(false);
    const [isElecChecker, setIsElecChecker] = useState(false);
    const [isDragging, setIsDragging] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleProductChange = (product: string) => {
        setAvailableProducts(prev =>
            prev.includes(product) ? prev.filter(p => p !== product) : [...prev, product]
        );
    };

    const handleSuperAdminChange = (checked: boolean) => {
        setIsSuperAdmin(checked);
        if (checked) {
            setIsAdmin(true);
        }
    };

    const handleFileSelect = (file: File | null) => {
        if (file && file.type.startsWith('image/')) {
            const reader = new FileReader();
            reader.onloadend = () => {
                setProfilePicture(reader.result as string);
            };
            reader.readAsDataURL(file);
        } else if (file) {
            alert('画像ファイルのみアップロードできます。');
        }
    };
    
    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
        handleFileSelect(e.dataTransfer.files?.[0]);
    };
    
    const handleDragEvent = (e: React.DragEvent<HTMLDivElement>, isEntering: boolean) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(isEntering);
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!name.trim()) {
            alert('ユーザー名を入力してください。');
            return;
        }
        onAddUser({ name: name.trim(), furigana: furigana.trim() || undefined, profilePicture, availableProducts, isAdmin, isSuperAdmin, isLinePrechecker, isElecChecker });
    };

    return createPortal(
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[60]" onClick={onClose}>
            <form onSubmit={handleSubmit} className="bg-white rounded-lg shadow-xl w-full max-w-md flex flex-col max-h-[90vh]" onClick={e => e.stopPropagation()}>
                <div className="p-5 border-b border-slate-200">
                    <h3 className="text-lg font-bold text-[#0193be]">新規ユーザー追加</h3>
                </div>
                <div className="p-6 space-y-6 overflow-y-auto">
                    <div className="flex items-start gap-4">
                        <div 
                            className={`relative w-24 h-24 rounded-full flex-shrink-0 border-2 border-dashed flex items-center justify-center text-slate-400 cursor-pointer hover:border-[#0193be] hover:text-[#0193be] transition ${isDragging ? 'border-[#0193be] bg-sky-50' : 'border-slate-300'}`}
                            onClick={() => fileInputRef.current?.click()}
                            onDrop={handleDrop}
                            onDragOver={(e) => handleDragEvent(e, true)}
                            onDragEnter={(e) => handleDragEvent(e, true)}
                            onDragLeave={(e) => handleDragEvent(e, false)}
                        >
                            <input
                                type="file"
                                ref={fileInputRef}
                                onChange={(e) => handleFileSelect(e.target.files?.[0] || null)}
                                accept="image/*"
                                className="hidden"
                            />
                            {profilePicture ? (
                                <img src={profilePicture} alt="プレビュー" className="w-full h-full object-cover rounded-full" />
                            ) : (
                                <div className="text-center">
                                    <CloudArrowUpIcon className="w-8 h-8 mx-auto" />
                                    <span className="text-xs mt-1 block">画像</span>
                                </div>
                            )}
                        </div>
                        <div className="flex-grow space-y-2">
                            <div>
                                <label htmlFor="newUserName" className="block text-sm font-medium text-[#0193be]/80 mb-1">ユーザー名 <span className="text-red-500">*</span></label>
                                <input
                                    type="text"
                                    id="newUserName"
                                    value={name}
                                    onChange={e => setName(e.target.value)}
                                    placeholder="例: 山田 太郎"
                                    className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:ring-[#0193be] focus:border-[#0193be] transition"
                                    required
                                    autoFocus
                                />
                            </div>
                            <div>
                                <label htmlFor="newUserFurigana" className="block text-sm font-medium text-[#0193be]/80 mb-1">フリガナ（カタカナ）</label>
                                <input
                                    type="text"
                                    id="newUserFurigana"
                                    value={furigana}
                                    onChange={e => setFurigana(e.target.value)}
                                    placeholder="例: ヤマダ タロウ"
                                    className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:ring-[#0193be] focus:border-[#0193be] transition"
                                />
                            </div>
                        </div>
                    </div>

                    <div>
                        <h4 className="text-sm font-medium text-[#0193be]/80 mb-2">案内可能商材</h4>
                        <div className="flex items-center gap-4">
                            {availableProductsOptions.map(product => (
                                <label key={product} className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={availableProducts.includes(product)}
                                        onChange={() => handleProductChange(product)}
                                        className="h-4 w-4 rounded border-slate-300 text-[#0193be] focus:ring-[#0193be]"
                                    />
                                    {product}
                                </label>
                            ))}
                        </div>
                    </div>

                    <div>
                        <h4 className="text-sm font-medium text-[#0193be]/80 mb-2">権限</h4>
                        <div className="flex flex-wrap items-center gap-4">
                            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={isAdmin}
                                    onChange={(e) => setIsAdmin(e.target.checked)}
                                    disabled={isSuperAdmin}
                                    className="h-4 w-4 rounded border-slate-300 text-[#0193be] focus:ring-[#0193be] disabled:opacity-50"
                                />
                                <ShieldCheckIcon className="w-5 h-5" />
                                管理者
                            </label>
                            {currentUserIsSuperAdmin && (
                            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={isSuperAdmin}
                                    onChange={(e) => handleSuperAdminChange(e.target.checked)}
                                    className="h-4 w-4 rounded border-slate-300 text-[#0193be] focus:ring-[#0193be]"
                                />
                                <StarIcon className="w-5 h-5 text-yellow-500" />
                                SA
                            </label>
                            )}
                            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={isLinePrechecker}
                                    onChange={(e) => setIsLinePrechecker(e.target.checked)}
                                    className="h-4 w-4 rounded border-slate-300 text-[#0193be] focus:ring-[#0193be]"
                                />
                                回線前確者
                            </label>
                            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={isElecChecker}
                                    onChange={(e) => setIsElecChecker(e.target.checked)}
                                    className="h-4 w-4 rounded border-slate-300 text-[#d9619e] focus:ring-[#d9619e]"
                                />
                                電気契確者
                            </label>
                        </div>
                         {isSuperAdmin && <p className="text-xs text-slate-500 mt-2">SAは自動的に管理者権限を持ちます。</p>}
                    </div>

                </div>
                <div className="flex justify-end gap-3 p-4 bg-slate-100 border-t border-slate-200">
                    <button type="button" onClick={onClose} className="bg-white text-slate-700 border border-slate-300 font-bold py-2 px-4 rounded-lg hover:bg-slate-50 transition">
                        キャンセル
                    </button>
                    <button type="submit" className="bg-[#0193be] text-white font-bold py-2 px-4 rounded-lg hover:bg-[#017a9a] transition">
                        追加
                    </button>
                </div>
            </form>
        </div>,
        document.body
    );
};


const AdminMenu: React.FC<AdminMenuProps> = ({
    isOpen, 
    onClose, 
    users, 
    currentUser,
    onSave,
    onResetUserPassword,
    announcement, 
    onSetAnnouncement,
    announcementExpiresAt,
    onSetAnnouncementExpiresAt,
    announcementPriority,
    onSetAnnouncementPriority,
    workRules,
    onSetWorkRules,
    appVersion,
    onSetAppVersion,
    onCreateTasks,
    alerts,
    onJumpToMember,
    calls = [],
    onOpenSchedule,
    onUpdateWorkHours,
    feedbackReports = [],
    onDeleteFeedback,
    onMarkFeedbackRead,
    commitAvailable = false,
    commitDate = '',
    dailyCommits = [],
    onSetDailyCommit,
    dailyTargets,
    dailyTargetFirsts,
    onSetDailyTargets,
}) => {    const [workHoursEditUser, setWorkHoursEditUser] = useState<User | null>(null);

    const [activeTab, setActiveTab] = useState<AdminTab>('users');
    const [exportTarget, setExportTarget] = useState<ExportTarget>('all');
    // 名前・フリガナ編集中のユーザー名
    const [editingNameUser, setEditingNameUser] = useState<string | null>(null);
    const [editingNameValue, setEditingNameValue] = useState('');
    const [editingFuriganaUser, setEditingFuriganaUser] = useState<string | null>(null);
    const [editingFuriganaValue, setEditingFuriganaValue] = useState('');

    // isOpen の「前回値」を保持して false→true の瞬間だけ初期化を行うために使う
    const prevIsOpenRef = useRef(false);
    // 未保存の改名: 「いまの表示名 → 保存済みの元の名前」。保存時に元の行を改名するために使う
    const renamesRef = useRef<Map<string, string>>(new Map());
    // 最後に取り込んだ保存済みの内容(元の名前 → ユーザー)。この画面で変えた項目を見分けるために使う
    const baselineRef = useRef<Map<string, User>>(new Map());
    
    const [localUsers, setLocalUsers] = useState<User[]>([]);
    const [usersToDelete, setUsersToDelete] = useState<Set<string>>(new Set());
    const [isAddUserModalOpen, setIsAddUserModalOpen] = useState(false);
    const [selectedUsersForTask, setSelectedUsersForTask] = useState<Set<string>>(new Set());
    const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
    const [resettingUser, setResettingUser] = useState<User | null>(null);

    const [announcementText, setAnnouncementText] = useState(announcement);
    const [announcementExpiresAtText, setAnnouncementExpiresAtText] = useState(announcementExpiresAt);
    const [announcementPriorityText, setAnnouncementPriorityText] = useState(announcementPriority || 'medium');
    const [workRulesText, setWorkRulesText] = useState(workRules);
    const [versionText, setVersionText] = useState(appVersion);
    
    const [userToUpdatePicture, setUserToUpdatePicture] = useState<string | null>(null);
    const [isDraggingOver, setIsDraggingOver] = useState<string | null>(null);

    const fileInputRef = useRef<HTMLInputElement>(null);
    const isSuperAdmin = currentUser.isSuperAdmin;
    const AVAILABLE_PRODUCTS = ['回線', '水', '保険'];

    useEffect(() => {
        setAnnouncementText(announcement);
    }, [announcement]);

    useEffect(() => {
        setAnnouncementExpiresAtText(announcementExpiresAt);
    }, [announcementExpiresAt]);

    useEffect(() => {
        setAnnouncementPriorityText(announcementPriority || 'medium');
    }, [announcementPriority]);
    
    useEffect(() => {
        setWorkRulesText(workRules);
    }, [workRules]);

    useEffect(() => {
        setVersionText(appVersion);
    }, [appVersion]);

    useEffect(() => {
        const wasOpen = prevIsOpenRef.current;
        prevIsOpenRef.current = isOpen;

        if (isOpen && !wasOpen) {
            // false→true になった瞬間（メニューを開いたとき）だけ全初期化
            setLocalUsers(JSON.parse(JSON.stringify(users)));
            baselineRef.current = new Map(users.map(u => [u.name, u]));
            renamesRef.current = new Map();
            setUsersToDelete(new Set());
            setSelectedUsersForTask(new Set());
            setActivePresets(new Set());
            setActiveTab(alerts.length > 0 ? 'alerts' : 'users');
        } else if (isOpen && wasOpen) {
            // すでに開いている状態で users が Realtime 更新された場合(だれかの稼働ステータスが変わった時など)は、
            // この画面で変えてまだ保存していない項目(チェック・商材・フリガナ・画像・改名)を残し、ほかの項目だけ同期する
            // (以前は画像と改名しか残さず、付けたチェックが保存前に外れていた)
            const baseline = baselineRef.current;
            baselineRef.current = new Map(users.map(u => [u.name, u]));
            setLocalUsers(prev => {
                // 改名中のユーザーは「元の名前」で突き合わせる
                const prevMap = new Map(prev.map(u => [renamesRef.current.get(u.name) ?? u.name, u]));
                const savedNames = new Set(users.map(u => u.name));
                const merged = users.map(u => {
                    const editing = prevMap.get(u.name);
                    if (!editing) return { ...u };
                    const next: User = { ...u, name: editing.name, profilePicture: editing.profilePicture };
                    const before = baseline.get(u.name);
                    for (const key of UNSAVED_KEEP_FIELDS) {
                        // 開いた時(前に取り込んだ時)の値から変えてある項目は、この画面の値を残す
                        if (!before || JSON.stringify(editing[key] ?? null) !== JSON.stringify(before[key] ?? null)) {
                            (next as any)[key] = editing[key];
                        }
                    }
                    return next;
                });
                // この画面で追加して、まだ保存していないユーザーも残す
                const added = prev.filter(u => !savedNames.has(renamesRef.current.get(u.name) ?? u.name) && !baseline.has(renamesRef.current.get(u.name) ?? u.name));
                return [...merged, ...added];
            });
        }
    }, [isOpen, users, alerts]);

    const handleAddUser = (userData: Omit<User, 'createdAt' | 'isLoggedInAsAdmin' | 'availabilityStatus' | 'nonWorkingDays' | 'comment' | 'password'> & { password?: string }) => {
        if (userData.name && !localUsers.find(u => u.name === userData.name)) {
            const newUser: User = { 
                ...userData,
                createdAt: new Date().toISOString(),
                availabilityStatus: '受付可',
                nonWorkingDays: [],
                availableProducts: userData.availableProducts,
                comment: '',
                password: 'NNE040121', // Default password for new users
            };
            setLocalUsers(prev => [...prev, newUser]);
            setIsAddUserModalOpen(false);
        } else {
            alert('ユーザー名が空か、すでに存在します。');
        }
    };
    
    const handleDeleteToggle = (userName: string) => {
        setUsersToDelete(prev => {
            const newSet = new Set(prev);
            if (newSet.has(userName)) {
                newSet.delete(userName);
            } else {
                newSet.add(userName);
            }
            return newSet;
        });
    };

    const handleToggleAdmin = (name: string) => {
      setLocalUsers(prev => prev.map(u => u.name === name ? { ...u, isAdmin: !u.isAdmin } : u));
    };

    const handleToggleSuperAdmin = (name: string) => {
      setLocalUsers(prev => prev.map(u => {
          if (u.name === name) {
              const newIsSuperAdmin = !u.isSuperAdmin;
              return {
                  ...u,
                  isSuperAdmin: newIsSuperAdmin,
                  isAdmin: newIsSuperAdmin ? true : u.isAdmin,
              };
          }
          return u;
      }));
    };

    const handleToggleLinePrechecker = (name: string) => {
      setLocalUsers(prev => prev.map(u => u.name === name ? { ...u, isLinePrechecker: !u.isLinePrechecker } : u));
    };

    const handleToggleElecChecker = (name: string) => {
      setLocalUsers(prev => prev.map(u => u.name === name ? { ...u, isElecChecker: !u.isElecChecker } : u));
    };

    /** ボット(人が使わない、案件を預けておくだけのメンバー)の印を切り替える */
    const handleToggleBot = (name: string) => {
      setLocalUsers(prev => prev.map(u => u.name === name ? { ...u, isBot: !u.isBot } : u));
      // ボットにしたメンバーは、全体タスクの選択からも外す
      setSelectedUsersForTask(prev => {
        if (!prev.has(name)) return prev;
        const next = new Set(prev);
        next.delete(name);
        return next;
      });
    };
    /** コミットを取るメンバーの印を切り替える */
    const handleToggleTakesCommit = (name: string) => {
      setLocalUsers(prev => prev.map(u => u.name === name ? { ...u, takesCommit: !u.takesCommit } : u));
    };

    // ── 商材ごとの当日目標(今日の分。実績ボードのカードの「本日 / 目標」に出る) ──
    // 選びかけの数(商材ごと)。保存するか、画面を開き直すと消える
    const [targetDrafts, setTargetDrafts] = useState<Partial<Record<TargetKey, string>>>({});
    const [targetSaving, setTargetSaving] = useState(false);
    /** いま押されているのが「修正」か(ボタンの「保存中…」をどちらに出すか) */
    const [targetSavingFix, setTargetSavingFix] = useState(false);
    const [targetNote, setTargetNote] = useState('');
    const [targetError, setTargetError] = useState('');
    useEffect(() => { if (!isOpen) { setTargetDrafts({}); setTargetNote(''); setTargetError(''); } }, [isOpen, commitDate]);
    const targetSaved = (k: TargetKey) => (dailyTargets?.[k] != null ? String(dailyTargets[k]) : '');
    const targetText = (k: TargetKey) => targetDrafts[k] ?? targetSaved(k);
    /** 保存済みの目標が、最初の目標から上方修正('up')・下方修正('down')されているか */
    const targetRev = (k: TargetKey) => commitRevision(dailyTargetFirsts?.[k] ?? null, dailyTargets?.[k] ?? null);
    const targetDirty = TARGET_KEYS.some(k => targetText(k) !== targetSaved(k));
    const targetHasRev = TARGET_KEYS.some(k => !!targetRev(k));
    /** asFix＝「修正」ボタン。入れ間違いの訂正として保存する(上方にも下方にもならない。すでに付いた上方・下方も外れる) */
    const handleSaveTargets = async (asFix = false) => {
      if (!onSetDailyTargets || !(targetDirty || (asFix && targetHasRev))) return;
      const next: DailyTargets = {};
      TARGET_KEYS.forEach(k => { const v = targetText(k); if (v) next[k] = Number(v); });
      setTargetSaving(true); setTargetSavingFix(asFix); setTargetError(''); setTargetNote('');
      try {
        await onSetDailyTargets(next, asFix);
        setTargetDrafts({});
        setTargetNote(asFix ? '修正しました' : '保存しました');
      } catch (err: any) {
        setTargetError(`当日目標の保存に失敗しました: ${err?.message ?? err}`);
      } finally {
        setTargetSaving(false);
      }
    };

    // ── 当日コミット(今日の分を、管理者が入れる・直す) ──
    // 選びかけの数(メンバーごと)。保存するか、画面を開き直すと消える
    const [commitDrafts, setCommitDrafts] = useState<Record<string, { main?: string; sub?: string }>>({});
    const [commitSaving, setCommitSaving] = useState<string | null>(null);
    /** いま押されているのが「修正」か(ボタンの「保存中…」をどちらに出すか) */
    const [commitSavingFix, setCommitSavingFix] = useState(false);
    const [commitError, setCommitError] = useState('');
    useEffect(() => { if (!isOpen) { setCommitDrafts({}); setCommitError(''); setCommitSavedNote(''); } }, [isOpen, commitDate]);
    /** 保存済みの「コミット取得」のメンバー(ボットは除く) */
    const commitOf = (name: string) => dailyCommits.find(c => c.userName === name && c.date === commitDate);
    /** 今日は非稼働か(全体タスクの「本日非稼働」と同じ決め方：今日が非稼働日、または稼働ステータスが「非稼働」) */
    const isOffToday = (u: User) => (u.nonWorkingDays || []).includes(commitDate) || u.availabilityStatus === '非稼働';
    // 並びは、実績ボードの列と同じ(今月の主商材の件数が多い順)。「当日コミット」を開くたびに、ボードの数字から読み直す
    const [boardOrder, setBoardOrder] = useState<string[] | null>(null);
    useEffect(() => {
      if (!isOpen || activeTab !== 'commits') return;
      let alive = true;
      fetchBoardOrder().then(o => { if (alive) setBoardOrder(o); }).catch(() => { /* 読めない時は、前の並びのまま */ });
      return () => { alive = false; };
    }, [isOpen, activeTab]);
    const boardRank = (name: string) => { const i = boardOrder ? boardOrder.indexOf(boardNameKey(name)) : -1; return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
    // ボードの順が読めるまで・読めない時は、稼働のメンバーを上、非稼働のメンバーを下に並べる(それぞれの中は元の並びのまま)。
    // ボードに名前が無いメンバーは、後ろに回す
    const commitUsers = users
      .filter(u => u.takesCommit && !u.isBot)
      .map((u, i) => ({ u, i, off: isOffToday(u), rank: boardRank(u.name) }))
      .sort((a, b) => boardOrder ? (a.rank - b.rank || a.i - b.i) : (Number(a.off) - Number(b.off) || a.i - b.i))
      .map(x => x.u);
    const commitWorkingCount = commitUsers.filter(u => !isOffToday(u)).length;
    /** そのメンバーの、選んである数(選びかけ → 保存済みの順)。dirty は、保存できる変更があるか */
    const commitValues = (name: string) => {
      const saved = commitOf(name);
      const draft = commitDrafts[name] ?? {};
      const main = draft.main ?? (saved ? String(saved.main) : '');
      const sub = draft.sub ?? (saved?.sub != null ? String(saved.sub) : '');
      // 主商材が選ばれていれば保存できる(副商材は空でもよい)
      const complete = !!main;
      const changed = !saved ? (!!main || !!sub) : (Number(main) !== saved.main || (sub ? Number(sub) : null) !== saved.sub);
      return { main, sub, dirty: complete && changed, half: !complete && changed };
    };
    /** 変更があって保存できるメンバー／片方しか選んでいないメンバー */
    const commitDirtyNames = commitUsers.filter(u => commitValues(u.name).dirty).map(u => u.name);
    const commitHalfNames = commitUsers.filter(u => commitValues(u.name).half).map(u => u.name);
    const [commitSavingAll, setCommitSavingAll] = useState(false);
    const [commitSavedNote, setCommitSavedNote] = useState('');
    /** 変更したコミットを、まとめて保存する(失敗したメンバーは選んだ数を残し、名前を知らせる) */
    const handleSaveAllCommits = async () => {
      if (!onSetDailyCommit || commitDirtyNames.length === 0) return;
      setCommitSavingAll(true);
      setCommitError('');
      setCommitSavedNote('');
      const done: string[] = [];
      const failed: string[] = [];
      for (const name of commitDirtyNames) {
        const v = commitValues(name);
        try {
          await onSetDailyCommit(name, Number(v.main), v.sub ? Number(v.sub) : null);
          done.push(name);
        } catch (err: any) {
          failed.push(`${name}さん（${err?.message ?? '保存に失敗しました。'}）`);
        }
      }
      setCommitDrafts(prev => { const next = { ...prev }; done.forEach(n => { delete next[n]; }); return next; });
      if (done.length > 0) setCommitSavedNote(`${done.length}人分を保存しました。`);
      if (failed.length > 0) setCommitError(`保存できなかったメンバー：${failed.join('、')}`);
      setCommitSavingAll(false);
    };
    /** asFix＝「修正」ボタン。入れ間違いの訂正として保存する(上方にも下方にもならない) */
    const handleSaveCommit = async (name: string, asFix = false) => {
      if (!onSetDailyCommit) return;
      const saved = commitOf(name);
      const draft = commitDrafts[name] ?? {};
      const main = Number(draft.main ?? saved?.main ?? 0);
      const subText = draft.sub ?? (saved?.sub != null ? String(saved.sub) : '');
      const sub = subText ? Number(subText) : null;
      if (!main) { setCommitError(`${name}さん：主商材を選んでください。`); return; }
      setCommitSaving(name);
      setCommitSavingFix(asFix);
      setCommitError('');
      setCommitSavedNote('');
      try {
        await onSetDailyCommit(name, main, sub, asFix);
        setCommitDrafts(prev => { const next = { ...prev }; delete next[name]; return next; });
      } catch (err: any) {
        setCommitError(`${name}さん：${err?.message ?? '保存に失敗しました。'}`);
      } finally {
        setCommitSaving(null);
      }
    };

    /** 全体タスクの対象にできるメンバー(ボットは除く) */
    const taskUsers = localUsers.filter(u => !u.isBot);
    
    const handleSetProfilePicture = (userName: string, imageDataUrl: string | null) => {
        setLocalUsers(prev => prev.map(u => u.name === userName ? {...u, profilePicture: imageDataUrl} : u));
    };

    const handleUpdateAvailableProducts = (userName: string, products: string[]) => {
        setLocalUsers(prevUsers =>
            prevUsers.map(user =>
                user.name === userName ? { ...user, availableProducts: products } : user
            )
        );
    };

    const handleUpdateName = (oldName: string, newName: string) => {
        const trimmed = newName.trim();
        if (!trimmed) { alert('名前を入力してください。'); return; }
        if (trimmed === oldName) { setEditingNameUser(null); return; }
        const renames = renamesRef.current;
        // 保存済みの元の名前（未保存の新規ユーザーには無い）
        const originalName = renames.get(oldName) ?? (users.some(u => u.name === oldName) ? oldName : undefined);
        const takenByOther =
            localUsers.some(u => u.name === trimmed) ||
            // 別のユーザーが改名前に使っていた名前は、保存が済むまで使えない
            (trimmed !== originalName && users.some(u => u.name === trimmed));
        if (takenByOther) {
            alert('同じ名前のユーザーがすでに存在します。'); return;
        }
        renames.delete(oldName);
        if (originalName !== undefined && originalName !== trimmed) renames.set(trimmed, originalName);
        setLocalUsers(prev => prev.map(u => u.name === oldName ? { ...u, name: trimmed } : u));
        setUsersToDelete(prev => {
            if (!prev.has(oldName)) return prev;
            const next = new Set(prev);
            next.delete(oldName);
            next.add(trimmed);
            return next;
        });
        setEditingNameUser(null);
    };

    const handleUpdateFurigana = (userName: string, newFurigana: string) => {
        setLocalUsers(prev => prev.map(u => u.name === userName ? { ...u, furigana: newFurigana.trim() || undefined } : u));
        setEditingFuriganaUser(null);
    };

    const handleSave = () => {
        const finalUsers = localUsers.filter(u => !usersToDelete.has(u.name));
        // 削除は保存済みの元の名前で行う（改名してから削除にした場合に備える）
        const deletedNames = Array.from(usersToDelete)
            .map(name => renamesRef.current.get(name) ?? name)
            .filter(name => users.some(u => u.name === name));
        const renames = Array.from(renamesRef.current.entries())
            .filter(([to]) => !usersToDelete.has(to))
            .map(([to, from]) => ({ from, to }));
        onSave(finalUsers, deletedNames, renames);
        onClose();
    };

    const handleSetAnnouncement = (e: React.FormEvent) => {
        e.preventDefault();
        onSetAnnouncement(announcementText);
        onSetAnnouncementExpiresAt(announcementExpiresAtText);
        onSetAnnouncementPriority(announcementPriorityText);
        alert('周知事項が更新されました。');
    };

    const handleSetWorkRules = (e: React.FormEvent) => {
        e.preventDefault();
        onSetWorkRules(workRulesText);
        alert('稼働ルールが更新されました。');
    };

    const handleSetVersion = (e: React.FormEvent) => {
        e.preventDefault();
        onSetAppVersion(versionText);
        alert('バージョンが更新されました。');
    };

    const handleExport = () => {
        // エクスポート対象を絞り込む
        let targetCalls = calls;
        if (exportTarget === 'active') {
            targetCalls = calls.filter(c => c.status !== '完了');
        } else if (exportTarget === 'completed') {
            targetCalls = calls.filter(c => c.status === '完了');
        }

        if (targetCalls.length === 0) {
            alert('エクスポートする案件がありません。');
            return;
        }

        // Excelシート用データに変換
        const rows = targetCalls.map(c => ({
            '案件ID': c.id,
            '顧客ID': c.customerId,
            '依頼者': c.requester,
            '担当者': c.assignee,
            '回線前確担当': c.prechecker ?? '',
            // リスト種別は画面から無くした。それより後に作った案件には、意味のない決まった値が入っているので、空で出す
            'リスト種別': (c.createdAt ?? '') >= LIST_TYPE_RETIRED_FROM ? '' : c.listType,
            'ランク': c.rank,
            '架電日時': c.dateTime,
            'ステータス': c.status,
            '不在回数': c.absenceCount ?? 0,
            '備考': c.notes,
            '作成日時': c.createdAt,
            '完了日時': c.completedAt ?? '',
        }));

        const ws = XLSX.utils.json_to_sheet(rows);

        // 列幅を自動調整
        const colWidths = Object.keys(rows[0] || {}).map(key => ({
            wch: Math.max(key.length * 2, 12),
        }));
        ws['!cols'] = colWidths;

        const wb = XLSX.utils.book_new();
        const sheetName =
            exportTarget === 'active' ? '追客中案件' :
            exportTarget === 'completed' ? '完了案件' : '全案件';
        XLSX.utils.book_append_sheet(wb, ws, sheetName);

        const now = new Date();
        const dateStr = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}`;
        const fileName = `Mykonos_${sheetName}_${dateStr}.xlsx`;
        XLSX.writeFile(wb, fileName);
    };
    
    const handlePictureUploadClick = (userName: string) => {
        setUserToUpdatePicture(userName);
        fileInputRef.current?.click();
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file && userToUpdatePicture) {
            try {
                const resized = await processProfileImage(file);
                handleSetProfilePicture(userToUpdatePicture, resized);
                setUserToUpdatePicture(null);
            } catch (err: any) {
                alert(err?.message ?? '画像の処理に失敗しました。');
            }
        }
        if(e.target) {
            e.target.value = '';
        }
    };
    
    const handleRemovePicture = (e: React.MouseEvent, userName: string) => {
        e.stopPropagation();
        if (window.confirm(`${userName}さんのプロフィール画像を削除しますか？`)) {
            handleSetProfilePicture(userName, null);
        }
    };

    const handleDragOver = (e: React.DragEvent<HTMLLIElement>) => {
        e.preventDefault();
        e.stopPropagation();
    };

    const handleDragEnter = (e: React.DragEvent<HTMLLIElement>, userName: string) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingOver(userName);
    };

    const handleDragLeave = (e: React.DragEvent<HTMLLIElement>) => {
        e.preventDefault();
        e.stopPropagation();
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setIsDraggingOver(null);
        }
    };

    const handleDrop = async (e: React.DragEvent<HTMLLIElement>, userName: string) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDraggingOver(null);
        
        const file = e.dataTransfer.files?.[0];
        if (file && file.type.startsWith('image/')) {
            try {
                const resized = await processProfileImage(file);
                handleSetProfilePicture(userName, resized);
            } catch (err: any) {
                alert(err?.message ?? '画像の処理に失敗しました。');
            }
        } else {
            alert('画像ファイルのみアップロードできます。');
        }
    };

    const [activePresets, setActivePresets] = useState<Set<string>>(new Set());

    const handleTogglePreset = (preset: string) => {
        setActivePresets(prev => {
            const next = new Set(prev);
            if (next.has(preset)) {
                next.delete(preset);
            } else {
                next.add(preset);
            }
            // プリセットに応じてメンバーを絞り込む
            applyPresets(next);
            return next;
        });
    };

    const applyPresets = (presets: Set<string>) => {
        if (presets.size === 0) {
            setSelectedUsersForTask(new Set());
            return;
        }

        // 今日の日付文字列
        const today = new Date();
        const localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60000);
        const todayStr = localDate.toISOString().split('T')[0];

        const selected = new Set<string>();
        taskUsers.forEach(user => {
            let match = true;

            if (presets.has('回線')) {
                if (!(user.availableProducts || []).includes('回線')) match = false;
            }
            if (presets.has('水')) {
                if (!(user.availableProducts || []).includes('水')) match = false;
            }
            if (presets.has('本日稼働')) {
                const isNonWorking = (user.nonWorkingDays || []).includes(todayStr);
                const isUnavailable = user.availabilityStatus === '非稼働';
                if (isNonWorking || isUnavailable) match = false;
            }
            if (presets.has('本日非稼働')) {
                const isNonWorking = (user.nonWorkingDays || []).includes(todayStr);
                const isUnavailable = user.availabilityStatus === '非稼働';
                if (!isNonWorking && !isUnavailable) match = false;
            }

            if (match) selected.add(user.name);
        });
        setSelectedUsersForTask(selected);
    };

    const handleToggleUserForTask = (name: string) => {
        setSelectedUsersForTask(prev => {
            const newSet = new Set(prev);
            if (newSet.has(name)) newSet.delete(name);
            else newSet.add(name);
            return newSet;
        });
    };

    const handleSelectAllTasks = () => {
        setActivePresets(new Set());
        setSelectedUsersForTask(new Set(taskUsers.map(u => u.name)));
    };

    const handleClearAllTasks = () => {
        setActivePresets(new Set());
        setSelectedUsersForTask(new Set());
    };

    const handleBulkTaskSubmit = (taskData: Omit<CallRequest, 'id' | 'status' | 'createdAt' | 'assignee' | 'customerId' | 'requester' | 'prechecker' | 'imported' | 'history' | 'absenceCount'> & { customerId?: string }) => {
        const fullTaskData = { ...taskData, requester: currentUser.name };
        onCreateTasks(fullTaskData, Array.from(selectedUsersForTask));
        setIsTaskModalOpen(false);
        setSelectedUsersForTask(new Set());
        setActivePresets(new Set());
    };

    const TabButton: React.FC<{tab: AdminTab, label: string, count?: number}> = ({ tab, label, count = 0 }) => (
        <button
            onClick={() => setActiveTab(tab)}
            className={`relative whitespace-nowrap py-3 px-1 border-b-2 font-medium text-sm transition-colors duration-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0193be] rounded-t-md ${
                activeTab === tab ? 'border-[#0193be] text-[#0193be]' : 'border-transparent text-[#0193be]/80 hover:text-[#0193be] hover:border-slate-300'
            }`}
            role="tab"
            aria-selected={activeTab === tab}
        >
            {label}
            {count > 0 && (
                <span className="absolute top-1 right-0 inline-flex items-center justify-center px-1.5 py-0.5 text-xs font-bold leading-none text-red-100 bg-red-600 rounded-full transform translate-x-1/2 -translate-y-1/2">
                    {count}
                </span>
            )}
        </button>
    );

    if (!isOpen) {
        return null;
    }

    return [createPortal(
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center p-4 z-50 transition-opacity duration-300 animate-fade-in" onClick={onClose}>
            <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col transform transition-all duration-600 scale-95 animate-fade-in-up" onClick={e => e.stopPropagation()}>
                <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleFileChange}
                    accept="image/png, image/jpeg, image/gif, image/webp"
                    className="hidden"
                />
                <div className="p-6 border-b border-slate-200 flex justify-between items-center flex-shrink-0">
                    <h2 className="text-xl font-bold text-[#0193be] flex items-center gap-2">
                        <ShieldCheckIcon className="w-6 h-6" />
                        {isSuperAdmin ? 'SA用メニュー' : '管理者用メニュー'}
                        {isSuperAdmin && <span className="text-sm font-normal text-slate-400 ml-2">{appVersion}</span>}
                    </h2>
                    <button onClick={onClose} className="text-[#0193be]/80 hover:text-[#0193be] transition">
                        <XMarkIcon className="w-7 h-7" />
                    </button>
                </div>
                
                <div className="flex-grow overflow-y-auto">
                    <div className="px-6 pb-6 pt-4">
                        <div className="border-b border-slate-200 mb-6 max-sm:overflow-x-auto max-sm:overflow-y-hidden">
                            <nav className="-mb-px flex space-x-6" aria-label="Admin Tabs" role="tablist">
                                <TabButton tab="alerts" label="アラート" count={alerts.length} />
                                <TabButton tab="users" label="ユーザー管理" />
                                <TabButton tab="commits" label="当日コミット" />
                                <TabButton tab="tasks" label="全体タスク" />
                                <TabButton tab="announcement" label="周知事項" />
                                <TabButton tab="work_rules" label="稼働ルール" />
                                {isSuperAdmin && <TabButton tab="export" label="エクスポート" />}
                                {isSuperAdmin && <TabButton tab="feedback" label="報告・要望" count={feedbackReports.filter(r => !r.isRead).length} />}
                                {isSuperAdmin && <TabButton tab="version" label="バージョン" />}
                            </nav>
                        </div>

                        <div>
                            {activeTab === 'alerts' && (
                                <div role="tabpanel" aria-labelledby="tab-alerts">
                                    {alerts.length > 0 ? (
                                        <ul className="space-y-2 max-h-80 overflow-y-auto pr-2">
                                            {alerts.map((alert, index) => (
                                                <li key={index}>
                                                    <button 
                                                        onClick={() => onJumpToMember(alert.userName)}
                                                        className="w-full flex items-center justify-between p-3 rounded-md border border-slate-200 hover:bg-slate-50 transition text-left"
                                                    >
                                                        <div className="flex items-center gap-3">
                                                            <BellIcon className={`w-5 h-5 ${alert.type === 'overdue' ? 'text-red-500' : 'text-yellow-500'}`} />
                                                            <div>
                                                                <span className="font-medium text-[#0193be]">{alert.userName}</span>
                                                                <p className="text-sm text-slate-600">{alert.message}</p>
                                                            </div>
                                                        </div>
                                                        <ChevronRightIcon className="w-5 h-5 text-slate-400" />
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                    ) : (
                                        <div className="text-center py-10">
                                            <p className="text-slate-500">アラートはありません。</p>
                                        </div>
                                    )}
                                </div>
                            )}

                            {activeTab === 'users' && (
                                <div role="tabpanel" aria-labelledby="tab-users">
                                    <div className="flex justify-end mb-4">
                                        <button onClick={() => setIsAddUserModalOpen(true)} className="bg-[#0193be] text-white font-bold py-2 px-4 rounded-lg hover:bg-[#017a9a] transition">
                                            ユーザーを追加
                                        </button>
                                    </div>
                                    
                                    <ul className="space-y-1.5 max-h-72 max-sm:max-h-[55vh] overflow-y-auto pr-2">
                                        {localUsers.map(user => {
                                            const isMarkedForDeletion = usersToDelete.has(user.name);
                                            return (
                                                <li 
                                                    key={user.name} 
                                                    className={`flex items-center justify-between max-sm:flex-col max-sm:items-stretch max-sm:gap-2 p-2 rounded-md border transition-all duration-600 ${
                                                        isMarkedForDeletion
                                                            ? 'bg-red-50 border-red-200 opacity-60'
                                                            : (isDraggingOver === user.name
                                                                ? 'bg-sky-100 border-sky-400 border-dashed ring-2 ring-sky-200'
                                                                : 'bg-slate-50 border-slate-200')
                                                    }`}
                                                    onDragOver={handleDragOver}
                                                    onDragEnter={(e) => handleDragEnter(e, user.name)}
                                                    onDragLeave={handleDragLeave}
                                                    onDrop={(e) => handleDrop(e, user.name)}
                                                >
                                                    <div className="flex items-center gap-3">
                                                        <div className="relative group w-10 h-10 flex-shrink-0">
                                                            {isDraggingOver === user.name ? (
                                                                <div className="w-10 h-10 rounded-full bg-sky-200 flex flex-col items-center justify-center text-sky-600">
                                                                    <CloudArrowUpIcon className="w-6 h-6" />
                                                                </div>
                                                            ) : user.profilePicture ? (
                                                                <>
                                                                    <img src={user.profilePicture} alt={user.name} className="w-10 h-10 rounded-full object-cover"/>
                                                                    <button 
                                                                        onClick={(e) => handleRemovePicture(e, user.name)}
                                                                        className="absolute inset-0 bg-black/60 rounded-full flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-opacity"
                                                                        title="画像を削除"
                                                                    >
                                                                        <TrashIcon className="w-5 h-5" />
                                                                    </button>
                                                                </>
                                                            ) : (
                                                                <div className="w-10 h-10 rounded-full bg-slate-200 flex items-center justify-center text-slate-400">
                                                                    <UserIcon className="w-6 h-6" />
                                                                </div>
                                                            )}
                                                        </div>
                                                        <div className="min-w-0">
                                                            {/* 名前インライン編集 */}
                                                            {editingNameUser === user.name ? (
                                                                <form
                                                                    className="flex items-center gap-1"
                                                                    onSubmit={e => { e.preventDefault(); handleUpdateName(user.name, editingNameValue); }}
                                                                >
                                                                    <input
                                                                        autoFocus
                                                                        value={editingNameValue}
                                                                        onChange={e => setEditingNameValue(e.target.value)}
                                                                        className="w-28 px-1.5 py-0.5 text-sm border border-[#0193be] rounded focus:outline-none"
                                                                        onBlur={() => handleUpdateName(user.name, editingNameValue)}
                                                                    />
                                                                </form>
                                                            ) : (
                                                                <button
                                                                    className={`text-[#0193be] text-sm font-medium hover:underline text-left ${isMarkedForDeletion ? 'line-through' : ''}`}
                                                                    title="クリックで名前を編集"
                                                                    onClick={() => { setEditingNameUser(user.name); setEditingNameValue(user.name); }}
                                                                >
                                                                    {user.name}
                                                                </button>
                                                            )}
                                                            {/* フリガナインライン編集 */}
                                                            {editingFuriganaUser === user.name ? (
                                                                <form
                                                                    className="flex items-center gap-1 mt-0.5"
                                                                    onSubmit={e => { e.preventDefault(); handleUpdateFurigana(user.name, editingFuriganaValue); }}
                                                                >
                                                                    <input
                                                                        autoFocus
                                                                        value={editingFuriganaValue}
                                                                        onChange={e => setEditingFuriganaValue(e.target.value)}
                                                                        placeholder="フリガナ"
                                                                        className="w-28 px-1.5 py-0.5 text-xs border border-slate-400 rounded focus:outline-none"
                                                                        onBlur={() => handleUpdateFurigana(user.name, editingFuriganaValue)}
                                                                    />
                                                                </form>
                                                            ) : (
                                                                <button
                                                                    className="block text-xs text-slate-400 hover:text-[#0193be] hover:underline text-left mt-0.5"
                                                                    title="クリックでフリガナを編集"
                                                                    onClick={() => { setEditingFuriganaUser(user.name); setEditingFuriganaValue(user.furigana || ''); }}
                                                                >
                                                                    {user.furigana || <span className="italic text-slate-300">フリガナ未設定</span>}
                                                                </button>
                                                            )}
                                                            {user.createdAt && (
                                                                <span className="block text-xs text-[#0193be]/50 mt-0.5">
                                                                    登録日: {new Date(user.createdAt).toLocaleDateString('ja-JP')}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-3 max-sm:flex-wrap max-sm:gap-x-1 max-sm:gap-y-2">
                                                        <div className="flex items-center gap-2 text-xs text-slate-600 border-r border-slate-300 pr-2 max-sm:w-full max-sm:flex-wrap max-sm:border-r-0 max-sm:pr-0">
                                                            <span className="font-medium mr-1">商材:</span>
                                                            {AVAILABLE_PRODUCTS.map(product => {
                                                                const currentProducts = user.availableProducts || [];
                                                                const isChecked = currentProducts.includes(product);
                                                                const handleProductChange = () => {
                                                                    const newProducts = isChecked
                                                                        ? currentProducts.filter(p => p !== product)
                                                                        : [...currentProducts, product];
                                                                    handleUpdateAvailableProducts(user.name, newProducts);
                                                                };
                                                                return (
                                                                    <label key={product} className="flex items-center gap-1 cursor-pointer hover:text-[#0193be]">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={isChecked}
                                                                            onChange={handleProductChange}
                                                                            className="h-4 w-4 rounded border-slate-300 text-[#0193be] focus:ring-[#0193be] focus:ring-offset-1"
                                                                        />
                                                                        {product}
                                                                    </label>
                                                                );
                                                            })}
                                                        </div>
                                                        <div className="flex items-center gap-2 text-xs text-slate-600 border-r border-slate-300 pr-3 max-sm:w-full max-sm:flex-wrap max-sm:gap-x-4 max-sm:border-r-0 max-sm:pr-0">
                                                          <label className="flex items-center gap-2 cursor-pointer hover:text-[#0193be]">
                                                              <input
                                                                  type="checkbox"
                                                                  checked={!!user.isLinePrechecker}
                                                                  onChange={() => handleToggleLinePrechecker(user.name)}
                                                                  className="h-4 w-4 rounded border-slate-300 text-[#0193be] focus:ring-[#0193be] focus:ring-offset-1"
                                                              />
                                                              回線前確者
                                                          </label>
                                                          <label className="flex items-center gap-2 cursor-pointer hover:text-[#d9619e]">
                                                              <input
                                                                  type="checkbox"
                                                                  checked={!!user.isElecChecker}
                                                                  onChange={() => handleToggleElecChecker(user.name)}
                                                                  className="h-4 w-4 rounded border-slate-300 text-[#d9619e] focus:ring-[#d9619e] focus:ring-offset-1"
                                                              />
                                                              電気契確者
                                                          </label>
                                                          <label className="flex items-center gap-2 cursor-pointer hover:text-slate-900" title="人が使わない、案件を預けておくだけのメンバーにチェックを入れます。チェックを入れたメンバーは、全体タスクや、ノートの共有・アナウンスのメンバー一覧に出なくなります">
                                                              <input
                                                                  type="checkbox"
                                                                  data-bot-toggle={user.name}
                                                                  checked={!!user.isBot}
                                                                  onChange={() => handleToggleBot(user.name)}
                                                                  className="h-4 w-4 rounded border-slate-300 text-slate-600 focus:ring-slate-500 focus:ring-offset-1"
                                                              />
                                                              ボット
                                                          </label>
                                                          <label className="flex items-center gap-2 cursor-pointer hover:text-[#a8893c]" title="チェックを入れたメンバーは、その日に初めて開いた時に、当日コミット（主商材・副商材）を入れる画面が出ます">
                                                              <input
                                                                  type="checkbox"
                                                                  data-commit-toggle={user.name}
                                                                  checked={!!user.takesCommit}
                                                                  onChange={() => handleToggleTakesCommit(user.name)}
                                                                  className="h-4 w-4 rounded border-slate-300 text-[#a8893c] focus:ring-[#a8893c] focus:ring-offset-1"
                                                              />
                                                              コミット取得
                                                          </label>
                                                        </div>
                                                        <div className="flex items-center gap-1 max-sm:flex-1">
                                                            <button
                                                                onClick={() => setResettingUser(user)}
                                                                disabled={user.name === currentUser.name}
                                                                className="p-1.5 rounded-full text-slate-500 hover:bg-slate-200 hover:text-yellow-600 transition disabled:opacity-50 disabled:cursor-not-allowed"
                                                                title="パスワードを初期化"
                                                            >
                                                                <KeyIcon className="w-5 h-5" />
                                                            </button>
                                                            <button
                                                                onClick={() => handlePictureUploadClick(user.name)}
                                                                className="p-1.5 rounded-full text-slate-500 hover:bg-slate-200 hover:text-[#0193be] transition"
                                                                title="プロフィール画像を変更"
                                                            >
                                                                <CameraIcon className="w-5 h-5" />
                                                            </button>
                                                            <button
                                                                onClick={() => onOpenSchedule(user)}
                                                                className="p-1.5 rounded-full text-slate-500 hover:bg-slate-200 hover:text-[#0193be] transition"
                                                                title="スケジュールを編集"
                                                            >
                                                                <CalendarIcon className="w-5 h-5" />
                                                            </button>
                                                            <button
                                                                onClick={() => setWorkHoursEditUser(user)}
                                                                className="p-1.5 rounded-full text-slate-500 hover:bg-slate-200 hover:text-[#0193be] transition"
                                                                title="稼働時間を編集"
                                                            >
                                                                <ClockIcon className="w-5 h-5" />
                                                            </button>
                                                            {isSuperAdmin && (
                                                                <button
                                                                    onClick={() => handleToggleSuperAdmin(user.name)}
                                                                    disabled={user.name === currentUser.name}
                                                                    className={`p-1.5 rounded-full transition ${user.isSuperAdmin ? 'text-yellow-500 bg-yellow-100' : 'text-slate-500 hover:bg-slate-200'} disabled:opacity-50 disabled:cursor-not-allowed`}
                                                                    title={user.isSuperAdmin ? 'SA権限を剥奪' : 'SA権限を付与'}
                                                                >
                                                                    <StarIcon className="w-5 h-5" />
                                                                </button>
                                                            )}
                                                            <button
                                                                onClick={() => handleToggleAdmin(user.name)}
                                                                disabled={user.name === currentUser.name || user.isSuperAdmin}
                                                                className={`p-1.5 rounded-full transition ${user.isAdmin ? 'text-green-600 bg-green-100' : 'text-slate-500 hover:bg-slate-200'} disabled:opacity-50 disabled:cursor-not-allowed`}
                                                                title={user.isSuperAdmin ? 'SAは管理者である必要があります' : (user.isAdmin ? '管理者権限を剥奪' : '管理者権限を付与')}
                                                            >
                                                                <ShieldCheckIcon className="w-5 h-5" />
                                                            </button>
                                                        </div>
                                                        <div className="pl-2 border-l border-slate-300 max-sm:ml-auto max-sm:pl-1">
                                                            <button
                                                                onClick={() => handleDeleteToggle(user.name)}
                                                                disabled={user.name === currentUser.name || user.isSuperAdmin}
                                                                className={`p-1.5 rounded-full transition disabled:opacity-50 disabled:cursor-not-allowed ${
                                                                    isMarkedForDeletion 
                                                                        ? 'text-yellow-600 hover:bg-yellow-100' 
                                                                        : 'text-slate-500 hover:bg-red-100 hover:text-red-600'
                                                                }`}
                                                                title={user.name === currentUser.name || user.isSuperAdmin ? 'このユーザーは削除できません' : (isMarkedForDeletion ? '削除をキャンセル' : `${user.name}さんを削除`)}
                                                            >
                                                                <TrashIcon className="w-5 h-5" />
                                                            </button>
                                                        </div>
                                                    </div>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </div>
                            )}

                            {activeTab === 'commits' && (
                                <div role="tabpanel" aria-labelledby="tab-commits" data-admin-commits>
                                    {onSetDailyTargets && (
                                        <section className="mb-4 p-3 border border-slate-200 rounded-lg bg-slate-50" data-daily-targets>
                                            <div className="flex items-center justify-between gap-3 mb-2">
                                                <h3 className="text-sm font-bold text-slate-700">商材ごとの当日目標（{commitDate}）</h3>
                                                <div className="flex items-center gap-3">
                                                    {targetNote && !targetDirty && <span className="text-xs text-emerald-600" role="status" data-target-note>{targetNote}</span>}
                                                    <button
                                                        onClick={() => handleSaveTargets()}
                                                        disabled={!targetDirty || targetSaving}
                                                        data-target-save
                                                        className="bg-[#0193be] text-white text-sm font-bold py-1.5 px-4 rounded-lg hover:bg-[#017a9a] transition disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                                                    >
                                                        {targetSaving && !targetSavingFix ? '保存中…' : '目標を保存'}
                                                    </button>
                                                    <button
                                                        onClick={() => handleSaveTargets(true)}
                                                        disabled={!(targetDirty || targetHasRev) || targetSaving}
                                                        data-target-fix
                                                        title="入れ間違いの訂正として保存します（上方にも下方にもなりません）"
                                                        className="bg-white text-slate-600 border border-slate-300 text-sm font-bold py-1.5 px-4 rounded-lg hover:bg-slate-50 transition disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                                                    >
                                                        {targetSaving && targetSavingFix ? '保存中…' : '修正'}
                                                    </button>
                                                </div>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-700">
                                                {TARGET_KEYS.map(k => {
                                                    const text = targetText(k), saved = dailyTargets?.[k], first = dailyTargetFirsts?.[k];
                                                    const rev = targetDrafts[k] === undefined ? targetRev(k) : '';
                                                    const inList = (n: number) => Number.isInteger(n) && n >= 1 && n <= DAILY_TARGET_MAX;
                                                    return (
                                                        <label key={k} className="flex items-center gap-1.5">
                                                            <span className="font-bold">{k}</span>
                                                            <select
                                                                value={text}
                                                                onChange={e => { setTargetDrafts(prev => ({ ...prev, [k]: e.target.value })); setTargetNote(''); }}
                                                                data-target-input={k}
                                                                aria-label={`${k}の当日目標`}
                                                                className={`px-2 py-1 border rounded-md text-sm font-bold bg-white focus:ring-[#0193be] focus:border-[#0193be] ${rev === 'up' ? 'text-[#a8893c] border-[#c2a45a]' : rev === 'down' ? 'text-[#e60012] border-[#e60012]' : 'text-slate-800 border-slate-300'}`}
                                                            >
                                                                <option value="">–</option>
                                                                {Array.from({ length: DAILY_TARGET_MAX }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}
                                                                {/* 一覧に無い数(前の作りで入れた小数など)が入っていたら、そのまま見えるように残す */}
                                                                {saved != null && !inList(saved) && <option value={saved}>{saved}</option>}
                                                            </select>
                                                            <span className="text-xs text-slate-500">件</span>
                                                            {rev && <span className={`text-xs font-bold ${rev === 'up' ? 'text-[#a8893c]' : 'text-[#e60012]'}`} data-target-rev={k}>{rev === 'up' ? '上方' : '下方'}（最初 {first}）</span>}
                                                        </label>
                                                    );
                                                })}
                                            </div>
                                            {targetError && <p className="text-xs text-[#e60012] mt-1" role="alert">{targetError}</p>}
                                        </section>
                                    )}
                                    {!commitAvailable ? (
                                        <div className="text-center py-10 text-sm text-slate-500">
                                            <p>当日コミットは、まだ使えません。</p>
                                            <p className="mt-1">データベースの更新が必要です（{COMMIT_SQL_FILE} を実行してください）。</p>
                                        </div>
                                    ) : commitUsers.length === 0 ? (
                                        <div className="text-center py-10 text-sm text-slate-500">
                                            <p>コミットを取るメンバーがいません。</p>
                                            <p className="mt-1">「ユーザー管理」でメンバーの「コミット取得」にチェックを入れて、保存してください。</p>
                                        </div>
                                    ) : (
                                        <>
                                            <p className="text-xs text-slate-500 mb-3">
                                                今日（{commitDate}）の当日コミットです。数を選んで「保存」を押すと変わります。
                                                最初のコミットより多くすると<span className="font-bold text-[#a8893c]">上方修正</span>、少なくすると<span className="font-bold text-[#e60012]">下方修正</span>の扱いになります。
                                                入れ間違いを直すだけの時は「修正」を押してください（上方にも下方にもなりません。すでに付いた上方・下方も外れます）。
                                            </p>
                                            <div className="flex items-center justify-between gap-3 mb-2">
                                                <p className="text-xs text-slate-600" data-commit-counts>
                                                    本日 稼働 <span className="font-bold text-emerald-600">{commitWorkingCount}</span> 人／非稼働 <span className="font-bold text-slate-500">{commitUsers.length - commitWorkingCount}</span> 人
                                                </p>
                                                <div className="flex items-center gap-3">
                                                    {commitSavedNote && commitDirtyNames.length === 0 && <span className="text-xs text-emerald-600" role="status" data-commit-saved-note>{commitSavedNote}</span>}
                                                    {commitHalfNames.length > 0 && <span className="text-xs text-amber-600" data-commit-half-note>主商材が未選択の {commitHalfNames.length}人は保存されません</span>}
                                                    <button
                                                        onClick={handleSaveAllCommits}
                                                        disabled={commitDirtyNames.length === 0 || commitSavingAll || commitSaving !== null}
                                                        data-commit-save-all
                                                        className="bg-[#0193be] text-white text-sm font-bold py-1.5 px-4 rounded-lg hover:bg-[#017a9a] transition disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                                                    >
                                                        {commitSavingAll ? '保存中…' : commitDirtyNames.length > 0 ? `一括保存（${commitDirtyNames.length}人）` : '一括保存'}
                                                    </button>
                                                </div>
                                            </div>
                                            {commitError && <p className="text-sm text-red-600 mb-2" role="alert">{commitError}</p>}
                                            <ul className="space-y-1.5 max-h-[55vh] overflow-y-auto pr-2">
                                                {commitUsers.map(user => {
                                                    const saved = commitOf(user.name);
                                                    const off = isOffToday(user);
                                                    const draft = commitDrafts[user.name] ?? {};
                                                    const mainValue = draft.main ?? (saved ? String(saved.main) : '');
                                                    const subValue = draft.sub ?? (saved?.sub != null ? String(saved.sub) : '');
                                                    const dirty = commitValues(user.name).dirty;
                                                    const revMain = saved ? commitRevision(saved.firstMain, saved.main) : '';
                                                    const revSub = saved ? commitRevision(saved.firstSub, saved.sub) : '';
                                                    const revClass = (rev: string) => rev === 'up' ? 'text-[#a8893c] border-[#c2a45a]' : rev === 'down' ? 'text-[#e60012] border-[#e60012]' : 'text-slate-800 border-slate-300';
                                                    const setDraft = (key: 'main' | 'sub', value: string) =>
                                                        setCommitDrafts(prev => ({ ...prev, [user.name]: { ...prev[user.name], [key]: value } }));
                                                    const revNote = (label: string, rev: string, first: number) => rev
                                                        ? <span className={rev === 'up' ? 'text-[#a8893c] font-bold' : 'text-[#e60012] font-bold'}>{label}{rev === 'up' ? '上方' : '下方'}（最初 {first}）</span>
                                                        : null;
                                                    return (
                                                        <li key={user.name} data-commit-row={user.name} data-commit-off={off ? 'true' : 'false'} data-commit-dirty={dirty ? 'true' : 'false'} className={`flex items-center justify-between gap-3 max-sm:flex-col max-sm:items-stretch p-2 rounded-md border ${dirty ? 'bg-sky-50 border-sky-300' : off ? 'bg-slate-100 border-slate-200' : 'bg-slate-50 border-slate-200'}`}>
                                                            <div className="min-w-0">
                                                                <span
                                                                    className={`inline-block align-middle mr-2 px-1.5 py-0.5 rounded text-[11px] font-bold ${off ? 'bg-slate-300 text-slate-600' : 'bg-emerald-100 text-emerald-700'}`}
                                                                    title={off ? '今日は非稼働（非稼働日、または稼働ステータスが「非稼働」）' : '今日は稼働'}
                                                                >{off ? '非稼働' : '稼働'}</span>
                                                                <span className={`text-sm font-medium align-middle ${off ? 'text-slate-500' : 'text-[#0193be]'}`}>{user.name}</span>
                                                                <span className="block text-xs text-slate-500 mt-0.5">
                                                                    {!saved ? <span className={off ? 'text-slate-400' : 'font-bold text-red-500'}>未設定</span> : (
                                                                        <>
                                                                            {revNote('主 ', revMain, saved.firstMain)}
                                                                            {revMain && revSub ? '・' : ''}
                                                                            {revNote('副 ', revSub, saved.firstSub)}
                                                                            {!revMain && !revSub && '設定済み'}
                                                                            {saved.sub == null && <span className="text-slate-400">（副商材は未設定）</span>}
                                                                        </>
                                                                    )}
                                                                </span>
                                                            </div>
                                                            <div className="flex items-center gap-2 text-xs text-slate-600">
                                                                <label className="flex items-center gap-1">
                                                                    主商材
                                                                    <select
                                                                        value={mainValue}
                                                                        onChange={e => setDraft('main', e.target.value)}
                                                                        data-commit-main={user.name}
                                                                        className={`px-2 py-1 border rounded-md text-sm font-bold bg-white focus:ring-[#0193be] focus:border-[#0193be] ${draft.main === undefined ? revClass(revMain) : 'text-slate-800 border-slate-300'}`}
                                                                    >
                                                                        <option value="">–</option>
                                                                        {Array.from({ length: COMMIT_MAIN_MAX }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}
                                                                        {/* 上限を下げる前に入った数は、そのまま見えるように残す */}
                                                                        {saved && saved.main > COMMIT_MAIN_MAX && <option value={saved.main}>{saved.main}</option>}
                                                                    </select>
                                                                </label>
                                                                <label className="flex items-center gap-1">
                                                                    副商材
                                                                    <select
                                                                        value={subValue}
                                                                        onChange={e => setDraft('sub', e.target.value)}
                                                                        data-commit-sub={user.name}
                                                                        className={`px-2 py-1 border rounded-md text-sm font-bold bg-white focus:ring-[#0193be] focus:border-[#0193be] ${draft.sub === undefined ? revClass(revSub) : 'text-slate-800 border-slate-300'}`}
                                                                    >
                                                                        <option value="">–</option>
                                                                        {Array.from({ length: COMMIT_SUB_MAX }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}
                                                                        {saved && saved.sub != null && saved.sub > COMMIT_SUB_MAX && <option value={saved.sub}>{saved.sub}</option>}
                                                                    </select>
                                                                </label>
                                                                <button
                                                                    onClick={() => handleSaveCommit(user.name)}
                                                                    disabled={!dirty || commitSaving === user.name || commitSavingAll}
                                                                    data-commit-save={user.name}
                                                                    className="bg-[#0193be] text-white font-bold py-1 px-3 rounded-lg hover:bg-[#017a9a] transition disabled:opacity-40 disabled:cursor-not-allowed"
                                                                >
                                                                    {commitSaving === user.name && !commitSavingFix ? '保存中…' : '保存'}
                                                                </button>
                                                                <button
                                                                    onClick={() => handleSaveCommit(user.name, true)}
                                                                    disabled={!(dirty || revMain || revSub) || commitSaving === user.name || commitSavingAll}
                                                                    data-commit-fix={user.name}
                                                                    title="入れ間違いの訂正として保存します（上方にも下方にもなりません）"
                                                                    className="bg-white text-slate-600 border border-slate-300 font-bold py-1 px-3 rounded-lg hover:bg-slate-50 transition disabled:opacity-40 disabled:cursor-not-allowed"
                                                                >
                                                                    {commitSaving === user.name && commitSavingFix ? '保存中…' : '修正'}
                                                                </button>
                                                            </div>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        </>
                                    )}
                                </div>
                            )}

                            {activeTab === 'tasks' && (
                                <div role="tabpanel" aria-labelledby="tab-tasks">
                                    <div className="flex flex-wrap justify-between items-start gap-2 mb-4">
                                        <div className="flex flex-wrap items-center gap-2">
                                            {/* プリセットボタン（複数選択可） */}
                                            {(['回線', '水', '本日稼働', '本日非稼働'] as const).map(preset => (
                                                <button
                                                    key={preset}
                                                    onClick={() => handleTogglePreset(preset)}
                                                    className={`px-3 py-1 text-sm border rounded-md transition font-medium ${
                                                        activePresets.has(preset)
                                                            ? 'bg-[#0193be] text-white border-[#0193be]'
                                                            : 'border-slate-300 text-slate-600 hover:bg-slate-100'
                                                    }`}
                                                >
                                                    {preset}
                                                </button>
                                            ))}
                                            <button onClick={handleSelectAllTasks} className="px-3 py-1 text-sm border border-slate-300 rounded-md hover:bg-slate-100 transition text-slate-600">すべて</button>
                                            <button onClick={handleClearAllTasks} className="px-3 py-1 text-sm border border-slate-300 rounded-md hover:bg-slate-100 transition text-slate-600">クリア</button>
                                        </div>
                                        <button 
                                            onClick={() => setIsTaskModalOpen(true)} 
                                            disabled={selectedUsersForTask.size === 0}
                                            className="bg-[#0193be] text-white font-bold py-2 px-4 rounded-lg hover:bg-[#017a9a] transition disabled:bg-slate-400 disabled:cursor-not-allowed flex-shrink-0"
                                        >
                                            作成 ({selectedUsersForTask.size})
                                        </button>
                                    </div>
                                    <ul className="space-y-1.5 max-h-72 overflow-y-auto pr-2 border border-slate-200 rounded-md p-2">
                                        {/* チェック済みが上、未チェックが下(ボットは出さない) */}
                                        {[...taskUsers]
                                            .sort((a, b) => {
                                                const aChecked = selectedUsersForTask.has(a.name) ? 0 : 1;
                                                const bChecked = selectedUsersForTask.has(b.name) ? 0 : 1;
                                                return aChecked - bChecked;
                                            })
                                            .map(user => (
                                            <li key={user.name}>
                                                <label className="flex items-center gap-3 p-2 rounded-md hover:bg-slate-100 cursor-pointer transition">
                                                    <input
                                                        type="checkbox"
                                                        checked={selectedUsersForTask.has(user.name)}
                                                        onChange={() => handleToggleUserForTask(user.name)}
                                                        className="h-4 w-4 rounded border-slate-300 text-[#0193be] focus:ring-[#0193be]"
                                                    />
                                                     <div className="relative group w-8 h-8 flex-shrink-0">
                                                        {user.profilePicture ? (
                                                            <img src={user.profilePicture} alt={user.name} className="w-8 h-8 rounded-full object-cover"/>
                                                        ) : (
                                                            <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center text-slate-400">
                                                                <UserIcon className="w-5 h-5" />
                                                            </div>
                                                        )}
                                                    </div>
                                                    <span className="text-[#0193be] text-sm font-medium">{user.name}</span>
                                                    {/* 稼働ステータス表示 */}
                                                    {user.availabilityStatus !== '受付可' && (
                                                        <span className="text-xs text-slate-400 ml-auto">{user.availabilityStatus}</span>
                                                    )}
                                                </label>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}

                             {activeTab === 'announcement' && (
                                <div role="tabpanel" aria-labelledby="tab-announcement">
                                    <h3 className="sr-only">周知事項</h3>
                                    <form onSubmit={handleSetAnnouncement} className="space-y-4 max-w-lg">
                                        {/* メッセージ本文 */}
                                        <div>
                                            <label className="block text-sm font-medium text-[#0193be]/80 mb-1">表示するメッセージ <span className="text-slate-400 font-normal">(空にすると非表示)</span></label>
                                            <textarea
                                                value={announcementText}
                                                onChange={(e) => setAnnouncementText(e.target.value)}
                                                rows={4}
                                                className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:ring-[#0193be] focus:border-[#0193be] transition"
                                                placeholder="全スタッフへの周知事項を入力..."
                                            />
                                        </div>

                                        {/* 重要度 */}
                                        <div>
                                            <label className="block text-sm font-medium text-[#0193be]/80 mb-1">重要度</label>
                                            <select
                                                value={announcementPriorityText}
                                                onChange={(e) => setAnnouncementPriorityText(e.target.value)}
                                                className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:ring-[#0193be] focus:border-[#0193be] transition bg-white"
                                            >
                                                <option value="high">🔴 高（黒背景・黄色文字・点滅）</option>
                                                <option value="medium">🟡 中（従来通り・黄色背景）</option>
                                                <option value="low">🔵 低（青背景・白文字）</option>
                                            </select>
                                            {/* プレビュー */}
                                            <div className="mt-2 rounded-lg overflow-hidden">
                                                {announcementPriorityText === 'high' && (
                                                    <div className="px-4 py-2 text-sm font-semibold text-yellow-300" style={{ background: '#111' }}>
                                                        ⚠️ 重要度「高」: 黒背景・黄色文字・点滅でスクロール
                                                    </div>
                                                )}
                                                {announcementPriorityText === 'medium' && (
                                                    <div className="px-4 py-2 text-sm font-semibold text-amber-800" style={{ background: 'linear-gradient(135deg, #fef9c3, #fde68a)' }}>
                                                        ℹ️ 重要度「中」: 従来通りの黄色バナー
                                                    </div>
                                                )}
                                                {announcementPriorityText === 'low' && (
                                                    <div className="px-4 py-2 text-sm font-semibold text-white" style={{ background: '#0193be' }}>
                                                        📢 重要度「低」: 青背景・白文字でスクロール
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* 期限 */}
                                        <div>
                                            <label className="block text-sm font-medium text-[#0193be]/80 mb-1">
                                                期限 <span className="text-slate-400 font-normal">(任意 — 設定した日時に自動で非表示)</span>
                                            </label>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="datetime-local"
                                                    value={announcementExpiresAtText}
                                                    onChange={(e) => setAnnouncementExpiresAtText(e.target.value)}
                                                    className="flex-1 px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:ring-[#0193be] focus:border-[#0193be] transition"
                                                />
                                                {announcementExpiresAtText && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setAnnouncementExpiresAtText('')}
                                                        className="px-3 py-2 text-sm text-slate-500 border border-slate-300 rounded-md hover:bg-slate-100 transition"
                                                        title="期限をクリア"
                                                    >
                                                        クリア
                                                    </button>
                                                )}
                                            </div>
                                            {announcementExpiresAtText && (
                                                <p className="mt-1 text-xs text-slate-500">
                                                    {new Date(announcementExpiresAtText).toLocaleString('ja-JP')} に自動で周知事項がリセットされます
                                                </p>
                                            )}
                                        </div>

                                        <div className="text-right pt-1">
                                            <button type="submit" className="bg-slate-600 text-white font-bold py-2 px-5 rounded-lg hover:bg-slate-700 transition">更新</button>
                                        </div>
                                    </form>
                                </div>
                            )}

                            {activeTab === 'work_rules' && (
                                <div role="tabpanel" aria-labelledby="tab-work_rules">
                                    <h3 className="sr-only">稼働ルール</h3>
                                    <form onSubmit={handleSetWorkRules} className="space-y-4 max-w-lg">
                                        <div>
                                            <label className="block text-sm font-medium text-[#0193be]/80 mb-1">
                                                稼働ルール <span className="text-slate-400 font-normal">(空にすると非表示)</span>
                                            </label>
                                            <textarea
                                                value={workRulesText}
                                                onChange={(e) => setWorkRulesText(e.target.value)}
                                                rows={10}
                                                className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:ring-[#0193be] focus:border-[#0193be] transition font-mono text-sm"
                                                placeholder={`例:\n・受電後は30分以内に折り返し\n・見込Aは週1回以上コンタクト\n・完了報告は当日中に記録`}
                                            />
                                            <p className="mt-1 text-xs text-slate-400">設定した内容はメンバーのマイメニュー「稼働ルール」から閲覧できます。</p>
                                        </div>
                                        <div className="text-right pt-1">
                                            <button type="submit" className="bg-slate-600 text-white font-bold py-2 px-5 rounded-lg hover:bg-slate-700 transition">更新</button>
                                        </div>
                                    </form>
                                </div>
                            )}

                            {isSuperAdmin && activeTab === 'export' && (
                                <div role="tabpanel" aria-labelledby="tab-export">
                                    <h3 className="text-base font-semibold text-slate-700 mb-4">案件エクスポート</h3>
                                    <div className="space-y-5 max-w-sm">
                                        {/* エクスポート対象選択 */}
                                        <div>
                                            <label className="block text-sm font-medium text-slate-600 mb-2">エクスポート対象</label>
                                            <div className="flex flex-col gap-2">
                                                {([
                                                    { value: 'active',    label: '追客中案件のみ' },
                                                    { value: 'completed', label: '完了案件のみ' },
                                                    { value: 'all',       label: '全案件' },
                                                ] as { value: ExportTarget; label: string }[]).map(opt => (
                                                    <label key={opt.value} className="flex items-center gap-3 cursor-pointer group">
                                                        <input
                                                            type="radio"
                                                            name="exportTarget"
                                                            value={opt.value}
                                                            checked={exportTarget === opt.value}
                                                            onChange={() => setExportTarget(opt.value)}
                                                            className="accent-[#0193be] w-4 h-4"
                                                        />
                                                        <span className="text-sm text-slate-700 group-hover:text-[#0193be] transition-colors">
                                                            {opt.label}
                                                            <span className="ml-2 text-xs text-slate-400">
                                                                ({opt.value === 'active'
                                                                    ? calls.filter(c => c.status !== '完了').length
                                                                    : opt.value === 'completed'
                                                                    ? calls.filter(c => c.status === '完了').length
                                                                    : calls.length} 件)
                                                            </span>
                                                        </span>
                                                    </label>
                                                ))}
                                            </div>
                                        </div>
                                        {/* エクスポートボタン */}
                                        <div className="pt-2">
                                            <button
                                                onClick={handleExport}
                                                className="flex items-center gap-2 bg-[#0193be] hover:bg-[#017a9a] text-white font-bold py-2.5 px-6 rounded-lg transition shadow"
                                            >
                                                <CloudArrowUpIcon className="w-5 h-5" />
                                                Excelにエクスポート
                                            </button>
                                            <p className="mt-2 text-xs text-slate-400">※ .xlsx 形式でダウンロードされます</p>
                                        </div>
                                    </div>
                                </div>
                            )}
                            {isSuperAdmin && activeTab === 'feedback' && (
                                <div role="tabpanel" aria-labelledby="tab-feedback">
                                    <h3 className="text-base font-semibold text-slate-700 mb-4">バグ報告 / 要望一覧</h3>
                                    {feedbackReports.length === 0 ? (
                                        <p className="text-slate-400 text-sm py-8 text-center">報告・要望はありません</p>
                                    ) : (
                                        <div className="space-y-3">
                                            {feedbackReports.map(report => {
                                                const typeLabel = report.type === 'bug' ? 'バグ報告' : report.type === 'request' ? '機能要望' : 'その他';
                                                const typeBadge = report.type === 'bug'
                                                    ? 'bg-red-100 text-red-700'
                                                    : report.type === 'request'
                                                    ? 'bg-yellow-100 text-yellow-700'
                                                    : 'bg-slate-100 text-slate-600';
                                                return (
                                                    <div key={report.id} className={`rounded-xl border p-4 transition ${report.isRead ? 'border-slate-200 bg-white' : 'border-[#0193be]/40 bg-blue-50'}`}>
                                                        <div className="flex items-start justify-between gap-2">
                                                            <div className="flex-1 min-w-0">
                                                                <div className="flex items-center gap-2 mb-1">
                                                                    <span className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-full ${typeBadge}`}>{typeLabel}</span>
                                                                    {!report.isRead && <span className="inline-block text-xs font-semibold px-2 py-0.5 rounded-full bg-[#0193be] text-white">未読</span>}
                                                                </div>
                                                                <p className="font-semibold text-slate-800 text-sm truncate">{report.title}</p>
                                                                {report.body && <p className="text-slate-500 text-xs mt-1 whitespace-pre-wrap line-clamp-3">{report.body}</p>}
                                                                <p className="text-slate-400 text-xs mt-2">{report.reporter} · {new Date(report.createdAt).toLocaleString('ja-JP')}</p>
                                                            </div>
                                                            <div className="flex flex-col gap-1 flex-shrink-0">
                                                                {!report.isRead && onMarkFeedbackRead && (
                                                                    <button
                                                                        onClick={() => onMarkFeedbackRead(report.id)}
                                                                        className="text-xs px-2 py-1 rounded-lg bg-[#0193be] text-white hover:bg-[#017a9a] transition"
                                                                        title="既読にする"
                                                                    >
                                                                        既読
                                                                    </button>
                                                                )}
                                                                {onDeleteFeedback && (
                                                                    <button
                                                                        onClick={() => onDeleteFeedback(report.id)}
                                                                        className="text-xs px-2 py-1 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition"
                                                                        title="削除"
                                                                    >
                                                                        削除
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            )}
                            {isSuperAdmin && activeTab === 'version' && (
                                <div role="tabpanel" aria-labelledby="tab-version">
                                    <h3 className="sr-only">バージョン</h3>
                                    <form onSubmit={handleSetVersion} className="space-y-3 max-w-sm">
                                        <div>
                                            <label htmlFor="app-version-input" className="block text-sm font-medium text-[#0193be]/80 mb-1">バージョン名</label>
                                            <input
                                                id="app-version-input"
                                                type="text"
                                                value={versionText}
                                                onChange={(e) => setVersionText(e.target.value)}
                                                className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:ring-[#0193be] focus:border-[#0193be] transition"
                                                placeholder="例: ver 3.0.0"
                                            />
                                        </div>
                                        <div className="text-right pt-2">
                                            <button type="submit" className="bg-slate-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-slate-700 transition">更新</button>
                                        </div>
                                    </form>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
                
                {activeTab === 'users' && (
                    <div className="p-4 bg-slate-100 border-t border-slate-200 flex justify-end items-center gap-3 flex-shrink-0">
                        <button onClick={onClose} className="bg-white text-slate-700 border border-slate-300 font-bold py-2 px-6 rounded-lg hover:bg-slate-50 transition">
                            キャンセル
                        </button>
                        <button onClick={handleSave} className="bg-[#0193be] text-white font-bold py-2 px-6 rounded-lg hover:bg-[#017a9a] transition">
                            保存
                        </button>
                    </div>
                )}
            </div>
            
            {isAddUserModalOpen && (
                <AddUserModal
                    onClose={() => setIsAddUserModalOpen(false)}
                    onAddUser={handleAddUser}
                    availableProductsOptions={AVAILABLE_PRODUCTS}
                    currentUserIsSuperAdmin={isSuperAdmin}
                />
            )}

            {isTaskModalOpen && (
                <BulkTaskModal
                    isOpen={isTaskModalOpen}
                    onClose={() => setIsTaskModalOpen(false)}
                    onSubmit={handleBulkTaskSubmit}
                    selectedMemberCount={selectedUsersForTask.size}
                />
            )}

            <ConfirmationModal
                isOpen={!!resettingUser}
                onClose={() => setResettingUser(null)}
                onConfirm={() => {
                    if (resettingUser) {
                    onResetUserPassword(resettingUser.name);
                    setResettingUser(null);
                    }
                }}
                title="パスワードリセットの確認"
            >
                {resettingUser && (
                    <div>
                    <p>
                        <strong className="text-slate-800">{resettingUser.name}</strong> さんのパスワードを初期化しますか？
                    </p>
                    <p className="mt-2 text-sm">
                        リセット後のパスワードは
                        <strong className="text-red-600 mx-1">
                        {resettingUser.name === ADMIN_USER_NAME ? NAKAGOMI_INITIAL_PASSWORD : DEFAULT_INITIAL_PASSWORD}
                        </strong>
                        になります。
                    </p>
                    </div>
                )}
            </ConfirmationModal>

            <style>{`
                @keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }
                .animate-fade-in { animation: fade-in 0.2s ease-out forwards; }
                @keyframes fade-in-up {
                  from { opacity: 0; transform: translateY(20px) scale(0.95); }
                  to { opacity: 1; transform: translateY(0) scale(1); }
                }
                .animate-fade-in-up {
                  animation: fade-in-up 0.3s ease-out forwards;
                }
            `}</style>
        </div>,
        document.body
    ),
    workHoursEditUser && (
      <WorkHoursModal
        key={workHoursEditUser.name}
        isOpen={true}
        onClose={() => setWorkHoursEditUser(null)}
        user={workHoursEditUser}
        onSave={(workStart, workEnd, autoUnavailableOffset) => {
          if (onUpdateWorkHours) {
            onUpdateWorkHours(workHoursEditUser.name, workStart, workEnd, autoUnavailableOffset);
          }
          setWorkHoursEditUser(null);
        }}
      />
    ),
  ];
};

export default AdminMenu;