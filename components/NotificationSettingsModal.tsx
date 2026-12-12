import React from 'react';
import { BellIcon } from './icons';

// ────────────────────────────────────────────────
// 型定義
// ────────────────────────────────────────────────

/** 架電時間の通知タイミング */
export type NotifyTiming = 'exact' | '5min' | '10min' | '15min' | '30min';

/** 通知設定オブジェクト */
export interface NotificationSettings {
  /** 架電通知を有効にするか */
  callNotifyEnabled: boolean;
  /** 架電の何分前（または ちょうど）に通知するか（複数選択可） */
  callNotifyTimings: NotifyTiming[];
  /** 回線前確案件が追加されたら即時通知するか（isLinePrechecker のみ有効） */
  precheckInstantNotify: boolean;
  /** 回線前確の架電時間通知タイミング（複数選択可） */
  precheckCallNotifyTimings: NotifyTiming[];
  /** 担当案件（自分以外が依頼者）が新規追加されたら即時通知するか */
  assigneeInstantNotify: boolean;
  /** 電気契確案件が追加されたら即時通知するか（isElecChecker のみ有効） */
  elecInstantNotify: boolean;
  /** 電気契確の架電時間通知タイミング（複数選択可） */
  elecCallNotifyTimings: NotifyTiming[];
  /** ミコノート(Mikonote)のアナウンスを通知するか */
  noteAnnounceNotify: boolean;
  /** ミコポス(Mikopos)で、メンションされた・自分のポストに返信やリアクションが付いたときに通知するか */
  mikoposNotify: boolean;
  /** 「受付可」のまま、時設が直近の案件がたまったときに、稼働ステータスの確認(「一時受付不可」にするか)を出すか */
  busyPromptEnabled: boolean;
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  callNotifyEnabled: false,
  callNotifyTimings: ['exact'],
  // 初期値はオン(後確の案件を回線前確者全員に知らせるため)。届くのは、ブラウザの通知を許可している人
  precheckInstantNotify: true,
  precheckCallNotifyTimings: ['exact'],
  assigneeInstantNotify: false,
  elecInstantNotify: false,
  elecCallNotifyTimings: ['exact'],
  noteAnnounceNotify: true,
  mikoposNotify: true,
  busyPromptEnabled: true,
};

const TIMING_LABELS: Record<NotifyTiming, string> = {
  exact: 'ちょうど（時刻通り）',
  '5min': '5分前',
  '10min': '10分前',
  '15min': '15分前',
  '30min': '30分前',
};

const TIMING_OPTIONS: NotifyTiming[] = ['30min', '15min', '10min', '5min', 'exact'];

// ────────────────────────────────────────────────
// コンポーネント
// ────────────────────────────────────────────────

interface Props {
  isOpen: boolean;
  onClose: () => void;
  settings: NotificationSettings;
  onChange: (next: NotificationSettings) => void;
  isLinePrechecker: boolean;
  isElecChecker: boolean;
  /** 通知権限の状態を変更する（OFF→ON 時に requestPermission を呼ぶ） */
  onRequestPermission: () => Promise<boolean>;
  notificationPermission: NotificationPermission | 'unsupported';
}

const NotificationSettingsModal: React.FC<Props> = ({
  isOpen,
  onClose,
  settings,
  onChange,
  isLinePrechecker,
  isElecChecker,
  onRequestPermission,
  notificationPermission,
}) => {
  if (!isOpen) return null;

  const ensurePermission = async (): Promise<boolean> => {
    if (notificationPermission === 'granted') return true;
    return await onRequestPermission();
  };

  const handleCallNotifyToggle = async () => {
    if (!settings.callNotifyEnabled) {
      if (!await ensurePermission()) return;
      onChange({ ...settings, callNotifyEnabled: true });
    } else {
      onChange({ ...settings, callNotifyEnabled: false });
    }
  };

  const handleAssigneeInstantNotifyToggle = async () => {
    if (!settings.assigneeInstantNotify) {
      if (!await ensurePermission()) return;
      onChange({ ...settings, assigneeInstantNotify: true });
    } else {
      onChange({ ...settings, assigneeInstantNotify: false });
    }
  };

  const handleMikoposToggle = async () => {
    if (!settings.mikoposNotify) {
      if (!await ensurePermission()) return;
      onChange({ ...settings, mikoposNotify: true });
    } else {
      onChange({ ...settings, mikoposNotify: false });
    }
  };

  const handleNoteAnnounceToggle = async () => {
    if (!settings.noteAnnounceNotify) {
      if (!await ensurePermission()) return;
      onChange({ ...settings, noteAnnounceNotify: true });
    } else {
      onChange({ ...settings, noteAnnounceNotify: false });
    }
  };

  const handlePrecheckToggle = async () => {
    if (!settings.precheckInstantNotify) {
      if (!await ensurePermission()) return;
      onChange({ ...settings, precheckInstantNotify: true });
    } else {
      onChange({ ...settings, precheckInstantNotify: false });
    }
  };

  const handleElecToggle = async () => {
    if (!settings.elecInstantNotify) {
      if (!await ensurePermission()) return;
      onChange({ ...settings, elecInstantNotify: true });
    } else {
      onChange({ ...settings, elecInstantNotify: false });
    }
  };

  const toggleTiming = (timing: NotifyTiming) => {
    const current = settings.callNotifyTimings;
    const next = current.includes(timing)
      ? current.filter(t => t !== timing)
      : [...current, timing];
    if (next.length === 0) return;
    onChange({ ...settings, callNotifyTimings: next });
  };

  const togglePrecheckTiming = (timing: NotifyTiming) => {
    const current = settings.precheckCallNotifyTimings ?? ['exact'];
    const next = current.includes(timing)
      ? current.filter(t => t !== timing)
      : [...current, timing];
    if (next.length === 0) return;
    onChange({ ...settings, precheckCallNotifyTimings: next });
  };

  const toggleElecTiming = (timing: NotifyTiming) => {
    const current = settings.elecCallNotifyTimings ?? ['exact'];
    const next = current.includes(timing)
      ? current.filter(t => t !== timing)
      : [...current, timing];
    if (next.length === 0) return;
    onChange({ ...settings, elecCallNotifyTimings: next });
  };

  const permissionBadge = () => {
    if (notificationPermission === 'unsupported') {
      return <span className="text-xs text-red-500 ml-2">非対応ブラウザ</span>;
    }
    if (notificationPermission === 'denied') {
      return <span className="text-xs text-red-500 ml-2">ブロック中（ブラウザ設定で許可してください）</span>;
    }
    if (notificationPermission === 'granted') {
      return <span className="text-xs text-green-600 ml-2">許可済み</span>;
    }
    return <span className="text-xs text-slate-400 ml-2">未設定</span>;
  };

  // 共通チェックボックスUI
  const TimingCheckboxes = ({
    selectedTimings,
    onToggle,
    accentColor = '#0193be',
  }: {
    selectedTimings: NotifyTiming[];
    onToggle: (t: NotifyTiming) => void;
    accentColor?: string;
  }) => (
    <div className="mt-3 p-3 bg-slate-50 rounded-xl border border-slate-200">
      <p className="text-xs font-semibold text-slate-600 mb-2">架電時間通知タイミング（複数選択可）</p>
      <div className="space-y-2">
        {TIMING_OPTIONS.map(timing => {
          const checked = selectedTimings.includes(timing);
          return (
            <label key={timing} className="flex items-center gap-3 cursor-pointer group">
              <span
                onClick={() => onToggle(timing)}
                className="w-5 h-5 flex-shrink-0 rounded border-2 flex items-center justify-center transition-colors cursor-pointer"
                style={checked
                  ? { backgroundColor: accentColor, borderColor: accentColor }
                  : { borderColor: '#cbd5e1' }
                }
              >
                {checked && (
                  <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24"
                    stroke="currentColor" strokeWidth={3}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                )}
              </span>
              <span onClick={() => onToggle(timing)} className="text-sm text-slate-700">
                {TIMING_LABELS[timing]}
              </span>
            </label>
          );
        })}
      </div>
      <p className="text-xs text-slate-400 mt-2">
        ※ 複数選択した場合はそれぞれのタイミングで通知されます
      </p>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="notif-settings-title"
    >
      {/* オーバーレイ */}
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* モーダル本体 */}
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md mx-auto overflow-hidden max-h-[90vh] flex flex-col">
        {/* ヘッダー */}
        <div className="flex items-center gap-3 px-6 py-4 bg-[#0193be] text-white flex-shrink-0">
          <BellIcon className="w-6 h-6 flex-shrink-0" />
          <h2 id="notif-settings-title" className="text-lg font-bold flex-1">
            通知設定
          </h2>
          <button
            onClick={onClose}
            className="p-1 rounded-full hover:bg-white/20 transition"
            aria-label="閉じる"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none"
              viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* コンテンツ（スクロール可） */}
        <div className="px-6 py-5 space-y-6 overflow-y-auto">

          {/* ブラウザ通知権限の状態 */}
          <div className="flex items-center text-sm text-slate-600">
            <span className="font-medium">ブラウザ通知権限:</span>
            {permissionBadge()}
          </div>

          {/* ── 担当案件 即時通知 ── */}
          <section>
            <div className="flex items-center justify-between">
              <div>
                <p className="font-semibold text-slate-800">担当案件 即時通知</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  自分以外が依頼者の案件が新規追加されたとき即座に通知します
                </p>
              </div>
              <button
                type="button"
                onClick={handleAssigneeInstantNotifyToggle}
                className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#0193be] focus:ring-offset-2 ${
                  settings.assigneeInstantNotify ? 'bg-[#0193be]' : 'bg-slate-200'
                }`}
                role="switch"
                aria-checked={settings.assigneeInstantNotify}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    settings.assigneeInstantNotify ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </section>

          {/* ── ミコノートの通知 ── */}
          <section className="border-t border-slate-100 pt-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-semibold text-slate-800">ミコノートの通知</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Mikonote で自分あてのアナウンスがあったとき(新しいアナウンス・再通知・開いたときの未確認)と、自分が作った・編集した・コメントしたノートにコメントが付いたときに通知します
                </p>
              </div>
              <button
                type="button"
                onClick={handleNoteAnnounceToggle}
                className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#0193be] focus:ring-offset-2 ${
                  settings.noteAnnounceNotify ? 'bg-[#0193be]' : 'bg-slate-200'
                }`}
                role="switch"
                aria-checked={settings.noteAnnounceNotify}
                aria-label="ミコノートの通知"
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    settings.noteAnnounceNotify ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </section>

          {/* ── ミコポスの通知 ── */}
          <section className="border-t border-slate-100 pt-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-semibold text-slate-800">ミコポスの通知</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Mikopos で、自分あての投稿(「@自分の名前」で呼ばれたポスト)があったときに通知します
                </p>
              </div>
              <button
                type="button"
                onClick={handleMikoposToggle}
                className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#0193be] focus:ring-offset-2 ${
                  settings.mikoposNotify ? 'bg-[#0193be]' : 'bg-slate-200'
                }`}
                role="switch"
                aria-checked={settings.mikoposNotify}
                aria-label="ミコポスの通知"
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    settings.mikoposNotify ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </section>

          {/* ── 直近の案件が多いときの確認(画面に出る確認。ブラウザの通知ではないので、通知の許可はいらない) ── */}
          <section className="border-t border-slate-100 pt-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-slate-800">直近の案件が多いときの確認</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  「受付可」のまま、時設が直近の案件が3件以上たまったときに、「一時受付不可」にするかを聞く画面を出します
                </p>
              </div>
              <button
                type="button"
                data-busy-prompt-toggle
                onClick={() => onChange({ ...settings, busyPromptEnabled: settings.busyPromptEnabled === false })}
                className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#0193be] focus:ring-offset-2 ${
                  settings.busyPromptEnabled !== false ? 'bg-[#0193be]' : 'bg-slate-200'
                }`}
                role="switch"
                aria-checked={settings.busyPromptEnabled !== false}
                aria-label="直近の案件が多いときの確認"
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    settings.busyPromptEnabled !== false ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </section>

          {/* ── 架電時間通知セクション ── */}
          <section className="border-t border-slate-100 pt-5">
            <div className="flex items-center justify-between mb-1">
              <div>
                <p className="font-semibold text-slate-800">架電時間通知</p>
                <p className="text-xs text-slate-500 mt-0.5">担当案件の架電予定時間をお知らせします</p>
              </div>
              <button
                type="button"
                onClick={handleCallNotifyToggle}
                className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#0193be] focus:ring-offset-2 ${
                  settings.callNotifyEnabled ? 'bg-[#0193be]' : 'bg-slate-200'
                }`}
                role="switch"
                aria-checked={settings.callNotifyEnabled}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    settings.callNotifyEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* タイミング選択（有効時のみ表示） */}
            {settings.callNotifyEnabled && (
              <TimingCheckboxes
                selectedTimings={settings.callNotifyTimings}
                onToggle={toggleTiming}
                accentColor="#0193be"
              />
            )}
          </section>

          {/* ── 回線前確セクション（isLinePrechecker のみ） ── */}
          {isLinePrechecker && (
            <section className="border-t border-slate-100 pt-5 space-y-4">
              {/* 即時通知トグル */}
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold text-[#118f82]">回線前確 即時通知</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    回線前確案件が新規追加されたとき、または前確から後確(SB光後確・AIR後確)に変わったとき、即座に通知します
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handlePrecheckToggle}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#118f82] focus:ring-offset-2 ${
                    settings.precheckInstantNotify ? 'bg-[#118f82]' : 'bg-slate-200'
                  }`}
                  role="switch"
                  aria-checked={settings.precheckInstantNotify}
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                      settings.precheckInstantNotify ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* 架電時間通知チェックボックス */}
              <div>
                <p className="font-semibold text-[#118f82]">回線前確 架電時間通知</p>
                <p className="text-xs text-slate-500 mt-0.5 mb-1">回線前確案件の架電予定時間をお知らせします</p>
                <TimingCheckboxes
                  selectedTimings={settings.precheckCallNotifyTimings ?? ['exact']}
                  onToggle={togglePrecheckTiming}
                  accentColor="#118f82"
                />
              </div>
            </section>
          )}

          {/* ── 電気契確セクション（isElecChecker のみ） ── */}
          {isElecChecker && (
            <section className="border-t border-slate-100 pt-5 space-y-4">
              {/* 即時通知トグル */}
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold text-[#2d5a9e]">電気契確 即時通知</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    電気契確案件が新規追加されたとき即座に通知します
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleElecToggle}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#2d5a9e] focus:ring-offset-2 ${
                    settings.elecInstantNotify ? 'bg-[#2d5a9e]' : 'bg-slate-200'
                  }`}
                  role="switch"
                  aria-checked={settings.elecInstantNotify}
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                      settings.elecInstantNotify ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* 架電時間通知チェックボックス */}
              <div>
                <p className="font-semibold text-[#2d5a9e]">電気契確 架電時間通知</p>
                <p className="text-xs text-slate-500 mt-0.5 mb-1">電気契確案件の架電予定時間をお知らせします</p>
                <TimingCheckboxes
                  selectedTimings={settings.elecCallNotifyTimings ?? ['exact']}
                  onToggle={toggleElecTiming}
                  accentColor="#2d5a9e"
                />
              </div>
            </section>
          )}
        </div>

        {/* フッター */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex justify-end flex-shrink-0">
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-[#0193be] text-white text-sm font-semibold hover:bg-[#017a9a] transition"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
};

export default NotificationSettingsModal;
