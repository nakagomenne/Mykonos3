import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import NotesMiniChip from './NotesMiniChip';
import { Note, NoteFolder, NoteTemplate, NoteVisibility, User } from '../types';
import type { NotesApi } from '../hooks/useNotes';
import {
  VISIBILITY_LABELS, canView, canContribute, COMMON_NOTE_SHARE, sharedLabel, fetchTemplates, getRecipients, isAnnounceOverdue, formatAnnounceDue, todayJst, uploadNoteImage, uploadNoteFile,
} from '../services/notesService';
import type { NotePatch } from '../services/notesService';
import NoteEditor, { htmlToPlainText } from './NoteEditor';
import NoteVisibilityPicker from './NoteVisibilityPicker';
import NoteFolderDialog from './NoteFolderDialog';
import { NoteAccordion, AccordionArrow } from './NoteAccordion';
import { pickRareLogoAnimation, rareCharClass, rareCharStyle, rareLogoDurationMs, RARE_LOGO_ANIMATIONS, NOTE_RARE_LOGO_CHANCE, type RareLogoAnimation } from './logoRare';
import NoteSharedFolderPicker from './NoteSharedFolderPicker';
import NoteReadStatus from './NoteReadStatus';
import NoteComments from './NoteComments';
import { noteLinkUrl } from './noteLinks';
import NotesHelpModal from './NotesHelpModal';
import NoteHistoryModal from './NoteHistoryModal';
import NoteCommonRequests from './NoteCommonRequests';
import { NoteIcon, VisibilityIcon } from './NoteIcons';
import ConfirmationModal from './ConfirmationModal';
import { XMarkIcon, PlusIcon, TrashIcon, ChevronLeftIcon, MagnifyingGlassIcon } from './icons';

/** 共有されたノートに付く印の種類: まだ開いていない / 開いたあとに編集された / まだ見ていないコメントがある */
type ShareKind = 'new' | 'edited' | 'comment';
const SHARE_KIND_STYLE: Record<ShareKind, { label: string; cls: string; what: string }> = {
  new:     { label: 'NEW',  cls: 'bg-[#0193be] text-white',  what: 'まだ開いていないノート' },
  edited:  { label: '更新', cls: 'bg-emerald-600 text-white', what: '前に開いたあとで、内容が編集されたノート' },
  comment: { label: '💬',   cls: 'bg-sky-500 text-white',     what: 'まだ見ていないコメントがあるノート' },
};

/** フォルダの深さの上限: 一番上(0) → サブフォルダ(1) → その中のサブフォルダ(2) まで作れる */
const MAX_FOLDER_DEPTH = 2;
/** あるフォルダの下にある全部のフォルダ(サブフォルダの、そのまたサブフォルダも)の ID */
const descendantFolderIds = (list: NoteFolder[], id: string): string[] => {
  const out: string[] = [];
  const walk = (pid: string) => list.forEach(f => { if (f.parentId === pid && !out.includes(f.id) && f.id !== id) { out.push(f.id); walk(f.id); } });
  walk(id);
  return out;
};
/** プルダウンに出すときの字下げ(深さ1: └ 、深さ2: 　└ ) */
const folderIndent = (depth: number) => (depth > 0 ? `${'　'.repeat(depth)}└ ` : '');

type View =
  | { kind: 'recent' }
  | { kind: 'pinned' }
  /** 振り分け待ち: 自分のノートのうち、フォルダにも入っておらず、共有もしていない物(あるときだけ出す) */
  | { kind: 'waiting' }
  /** チームノートの「自分が共有したノート」 */
  | { kind: 'myShared' }
  | { kind: 'announce' }
  | { kind: 'shared' }
  /** チームノートの「ピン留め」: ほかの人のノートのうち、自分でピン留めした物(あとで読む物) */
  | { kind: 'teamPinned' }
  | { kind: 'folder'; folderId: string };

/** 「最近開いたノート」に並べる数 */
const RECENT_MAX = 10;

type MobileStep = 'folders' | 'list' | 'note';

/** 左の欄の1行(「最近開いたノート」・フォルダなど)に渡す値 */
type SideItemProps = { v: View; icon: React.ReactNode; label: React.ReactNode; count?: number; badge?: number; badgeAmber?: number; newCount?: number; kinds?: ShareKind[]; depth?: number; gearSpace?: number; onAgain?: () => void };
/**
 * 左の欄の1行。中身の描き方(impl)は NotesPanel から受け取る。
 * 部品そのものを画面の外に置いておくことで、描き直しのたびにボタンが作り直されるのを防ぐ
 * (作り直されると、押している最中のクリックが消える・押したときの色の変化が途切れる)
 */
const SideItem: React.FC<SideItemProps & { impl: (p: SideItemProps) => React.ReactElement }> = ({ impl, ...p }) => impl(p);

type FolderDlg =
  | { mode: 'create'; parent: NoteFolder | null; common?: boolean; forDraft?: boolean }
  | { mode: 'edit'; folder: NoteFolder };

/** 「新規ノート」で開く未保存の下書き(「保存」を押すまでDBには作られない) */
interface NoteDraft {
  title: string;
  body: string;
  folderId: string | null;
  visibility: NoteVisibility;
  sharedWith: string[];
  tags: string[];
  pinned: boolean;
  /** 保存と同時にアナウンスするか */
  announce?: boolean;
  /** アナウンスを「重要」にするか */
  announceImportant?: boolean;
  /** アナウンスの確認期限(YYYY-MM-DD。なしは空文字) */
  announceDue?: string;
  /** 自動で削除する日(YYYY-MM-DD。なしは空文字) */
  expiresOn?: string;
  /** 作るときから共同編集をオンにするか(公開範囲が「自分だけ」のときは効かない) */
  allowEdit?: boolean;
}

/** 既存ノートの「編集中」の内容(「保存」を押すまでDBには反映しない) */
interface NoteEditDraft {
  id: string;
  title: string;
  body: string;
  /** 編集を始めたときのタイトル・本文(その後に他の人が更新したかを見分けるため) */
  baseTitle?: string;
  baseBody?: string;
  folderId: string | null;
  visibility: NoteVisibility;
  sharedWith: string[];
  tags: string[];
}

interface NotesPanelProps {
  api: NotesApi;
  me: User;
  users: User[];
  isDarkMode?: boolean;
  /** 開いたときに最初に選択するノート(通知・バッジから) */
  initialNoteId?: string | null;
  onClose: () => void;
  /** 小さくたたんでいるか(たたんでいる間は、画面を隠して、小さな窓だけを出す。中身はそのまま持っておく) */
  minimized?: boolean;
  onMinimize?: () => void;
  onExpand?: () => void;
}

/** 一覧の並び順(ピン留めは常に先頭) */
type SortKey = 'updated' | 'created' | 'title' | 'manual';
const SORT_LABELS: Record<SortKey, string> = { updated: '更新が新しい順', created: '作成が新しい順', title: 'タイトル順', manual: 'ユーザー設定順' };

/** 並べ替え: ids の中で dragId を、targetId の前(after=false)か後ろ(after=true)へ動かす */
function moveInList(ids: string[], dragId: string, targetId: string, after: boolean): string[] {
  if (dragId === targetId || !ids.includes(dragId) || !ids.includes(targetId)) return ids;
  const rest = ids.filter(id => id !== dragId);
  const at = rest.indexOf(targetId) + (after ? 1 : 0);
  return [...rest.slice(0, at), dragId, ...rest.slice(at)];
}
/**
 * 全体の並び(all)のうち、いま見えている一部(subset)だけを並べ替えた結果を、全体の並びに戻す。
 * 見えていない物の位置は動かさない(見えている物が入っていた場所に、新しい順で入れ直す)
 */
function mergeOrder(all: string[], subset: string[]): string[] {
  const inSubset = new Set(subset);
  let i = 0;
  return all.map(id => (inSubset.has(id) ? subset[i++] : id));
}
const SORT_STORAGE_KEY = 'mikonote_sort';
const SHOW_MINE_STORAGE_KEY = 'mikonote_show_mine_in_shared';
const loadSortKey = (): SortKey => {
  try {
    const v = localStorage.getItem(SORT_STORAGE_KEY);
    return v === 'created' || v === 'title' || v === 'manual' ? v : 'updated';
  } catch { return 'updated'; }
};

/**
 * 書きかけの控え(この端末のブラウザ内だけに置く)。
 * 「保存」を押す前に画面が閉じたり固まったりしても、次に開いたときに戻せるようにする。
 */
type NoteBackup =
  | { kind: 'new'; draft: NoteDraft; tagInput: string; savedAt: string }
  | { kind: 'edit'; draft: NoteEditDraft; tagInput: string; baseUpdatedAt: string; savedAt: string };
const backupKey = (userName: string) => `mikonote_backup_${userName}`;
const loadBackup = (userName: string): NoteBackup | null => {
  try {
    const raw = localStorage.getItem(backupKey(userName));
    if (!raw) return null;
    const b = JSON.parse(raw);
    return b && (b.kind === 'new' || b.kind === 'edit') && b.draft ? b as NoteBackup : null;
  } catch { return null; }
};
const storeBackup = (userName: string, b: NoteBackup | null) => {
  try {
    if (b) localStorage.setItem(backupKey(userName), JSON.stringify(b));
    else localStorage.removeItem(backupKey(userName));
  } catch { /* 容量不足などで控えを残せなくても、編集は続けられるようにする */ }
};

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};
const fmtDateTime = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** アナウンスのオプション(重要 / 確認の期限)を選ぶ欄。新規ノートと「アナウンスしますか?」の両方で使う */
/** 今週の終わり(日曜)の日付(YYYY-MM-DD)。日本時間の今日から数える */
const weekEndJst = (): string => {
  const [y, m, dd] = todayJst().split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, dd));
  t.setUTCDate(t.getUTCDate() + ((7 - t.getUTCDay()) % 7));
  return t.toISOString().slice(0, 10);
};
/** 自動で削除する日の短い言い方(今日で削除 / 12/26で削除) */
const expiryLabel = (expiresOn: string): string => (expiresOn === todayJst() ? '今日で削除' : `${formatAnnounceDue(expiresOn)}で削除`);

const AnnounceOptionFields: React.FC<{
  important: boolean; due: string; dark: boolean;
  onChange: (next: { important: boolean; due: string }) => void;
  /** 自動で削除する日(YYYY-MM-DD。しないときは空)。onExpires を渡したときだけ、選ぶ欄を出す */
  expires?: string;
  onExpires?: (next: string) => void;
}> = ({ important, due, dark, onChange, expires = '', onExpires }) => {
  const sub = dark ? 'text-slate-400' : 'text-slate-500';
  const today = todayJst();
  const weekEnd = weekEndJst();
  /** 日付を自分で選ぶ欄を開いているか(「今日だけ」「今週まで」に当たらない日付が入っているときも開く) */
  const [pickOpen, setPickOpen] = useState(false);
  const custom = !!expires && expires !== today && expires !== weekEnd;
  const chip = (on: boolean) => `px-2.5 py-1 rounded-md border text-xs font-semibold ${on
    ? 'border-rose-400 bg-rose-500 text-white'
    : dark ? 'border-slate-600 hover:bg-slate-700/60' : 'border-slate-300 hover:bg-slate-100'}`;
  return (
    <div className={`rounded-lg border px-3 py-2 space-y-2 ${dark ? 'border-slate-600' : 'border-slate-200'}`}>
      <label className="flex flex-wrap items-center gap-x-2 gap-y-1 cursor-pointer">
        <input type="checkbox" checked={important} onChange={e => onChange({ important: e.target.checked, due })} className="w-4 h-4 accent-red-500" />
        <span className="text-sm font-bold text-red-500">重要</span>
        <span className={`text-xs ${sub}`}>まだ確認していない人には、Mykonos を開いたときに画面の中央に表示します</span>
      </label>
      {onExpires && (
        <div data-announce-expiry className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-bold mr-1"><NoteIcon name="clock" /> 自動削除</span>
            <button type="button" data-expiry-none onClick={() => { setPickOpen(false); onExpires(''); }} className={chip(!expires && !pickOpen)}>しない</button>
            <button type="button" data-expiry-today onClick={() => { setPickOpen(false); onExpires(today); }} className={chip(!pickOpen && expires === today)}>今日が終わったら</button>
            {weekEnd !== today && (
              <button type="button" data-expiry-week onClick={() => { setPickOpen(false); onExpires(weekEnd); }} className={chip(!pickOpen && expires === weekEnd)}>今週が終わったら</button>
            )}
            <button type="button" data-expiry-pick onClick={() => setPickOpen(true)} className={chip(pickOpen || custom)}>日付を選ぶ</button>
            {(pickOpen || custom) && (
              <input
                type="date"
                data-expiry-date
                value={expires}
                min={today}
                onChange={e => onExpires(e.target.value)}
                className={`rounded-md border px-2 py-1 text-xs ${dark ? 'bg-slate-800 border-slate-600' : 'bg-white border-slate-300'}`}
              />
            )}
          </div>
          <div data-expiry-note className={`text-xs ${expires ? 'text-rose-500 font-semibold' : sub}`}>
            {expires
              ? `${formatAnnounceDue(expires)} が終わると(次の日になると)、このノートは自動で削除されます。削除されたノートは元に戻せません`
              : '「今日は◯時まで」のような一時的な連絡は、選んだ日が終わると自動で削除できます'}
          </div>
        </div>
      )}
    </div>
  );
};

/** アナウンスの「重要」「期限」の札(一覧や本文の上で使う) */
const AnnounceBadges: React.FC<{ note: Note; done?: boolean }> = ({ note, done = false }) => {
  const overdue = !done && isAnnounceOverdue(note.announceDue);
  return (
    <>
      {note.announceImportant && <span className="bg-red-500 text-white text-[10px] font-bold rounded-full px-1.5 whitespace-nowrap">重要</span>}
      {note.announceDue && (
        <span className={`text-[10px] font-bold rounded-full px-1.5 whitespace-nowrap border ${overdue ? 'border-red-500 text-red-500' : 'border-current opacity-80'}`}>
          {overdue ? '期限切れ' : '期限'} {formatAnnounceDue(note.announceDue)}
        </span>
      )}
    </>
  );
};

/**
 * たたむ(◀)/開く(▶)の三角。表示されるたびに、反対向きから180度まわって今の向きになる
 * (たたむ→開く、開く→たたむ で、ボタンがくるっと逆向きになったように見せる)
 */
const FoldArrow: React.FC<{ dir: 'left' | 'right'; className?: string }> = ({ dir, className = '' }) => (
  // 外側の枠は、ロゴを押したときの1回転に使う(三角そのものの半回転とは別に動かすため)
  <span className="note-fold-spin360">
    <svg viewBox="0 0 10 10" width="22" height="22" aria-hidden="true" className={`note-fold-arrow ${dir === 'left' ? 'note-fold-arrow-cw' : ''} ${className}`}>
      <path d={dir === 'left' ? 'M8 1 L2 5 L8 9 Z' : 'M2 1 L8 5 L2 9 Z'} fill="currentColor" />
    </svg>
  </span>
);

/** ボタンの中に小さく出す、キーボードの操作(「Ctrl+S」など)。キーボードのある PC の幅のときだけ出す */
const KeyHint: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd data-key-hint aria-hidden="true" className="hidden md:inline-block ml-1.5 px-1 rounded border border-current text-[10px] leading-4 font-sans font-normal align-middle opacity-70 whitespace-nowrap">{children}</kbd>
);

/** 目次の1行(本文の「大見出し」「小見出し」) */
interface OutlineItem { index: number; level: 2 | 3; text: string }

/** 本文(HTML)から、見出し(大見出し=h2 / 小見出し=h3)を上から順に拾う。index は本文の中で何番目の見出しか */
function outlineOf(html: string): OutlineItem[] {
  if (!html || !/<h[23][\s>]/i.test(html)) return [];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: OutlineItem[] = [];
  Array.from(doc.body.querySelectorAll('h2, h3')).forEach((h, index) => {
    const text = (h.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text) out.push({ index, level: h.tagName === 'H2' ? 2 : 3, text });   // 文字のない見出しは目次に出さない
  });
  return out;
}

const outlineCache = new Map<string, { body: string; items: OutlineItem[] }>();
/** ノートの見出し(本文が前と同じなら、前に拾ったものを返す) */
function outlineOfNote(id: string, body: string): OutlineItem[] {
  const hit = outlineCache.get(id);
  if (hit && hit.body === body) return hit.items;
  const items = outlineOf(body);
  outlineCache.set(id, { body, items });
  return items;
}
/** 目次の開閉の動き: ▼が回る時間 / 目次が伸び縮みする時間(ミリ秒) */
const OUTLINE_SPIN_MS = 300;
const OUTLINE_SLIDE_MS = 220;

/** 開いているノートの本文を、index 番目の見出しのところまで動かし、見出しを一瞬光らせる */
function jumpToHeading(index: number): boolean {
  const body = document.querySelector('[data-note-body]');
  const el = body?.querySelectorAll('h2, h3')[index] as HTMLElement | undefined;
  if (!el) return false;
  // たてにスクロールする枠をさがす
  let scroller: HTMLElement | null = el.parentElement;
  while (scroller) {
    const oy = getComputedStyle(scroller).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && scroller.scrollHeight > scroller.clientHeight + 1) break;
    scroller = scroller.parentElement;
  }
  if (!scroller) { el.scrollIntoView({ block: 'start' }); }
  else {
    // 上に張り付く帯(編集中の道具の列など)に隠れないよう、その高さぶん下げる
    let offset = 0;
    scroller.querySelectorAll<HTMLElement>('*').forEach(s => {
      if (s.contains(el)) return;
      const cs = getComputedStyle(s);
      if (cs.position !== 'sticky' || cs.top === 'auto') return;
      const r = s.getBoundingClientRect();
      if (r.height > 0 && r.height < 240) offset = Math.max(offset, (parseFloat(cs.top) || 0) + r.height);
    });
    const top = scroller.scrollTop + el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - offset - 10;
    scroller.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }
  try {
    el.animate(
      [{ backgroundColor: 'rgba(253,186,116,0.95)', boxShadow: '0 0 0 4px rgba(253,186,116,0.95)' }, { backgroundColor: 'transparent', boxShadow: '0 0 0 4px transparent' }],
      { duration: 1600, easing: 'ease-out' },
    );
  } catch { /* 光らせられなくても、場所へは動いている */ }
  return true;
}

/**
 * たてにスクロールする枠。上や下に隠れている部分があるときだけ、その側にうすい影(グラデーション)を出して、
 * 「まだ続きがある」ことが分かるようにする
 */
const ScrollFade: React.FC<{ dark: boolean; children: React.ReactNode }> = ({ dark, children }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState({ top: false, bottom: false });
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const top = el.scrollTop > 2;
      const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
      setFade(f => (f.top === top && f.bottom === bottom ? f : { top, bottom }));
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    // 画像の読み込みや、画面の大きさ・本文の変化でも見直す
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (innerRef.current) ro.observe(innerRef.current);
    return () => { el.removeEventListener('scroll', update); ro.disconnect(); };
  }, []);
  const shade = dark ? 'rgba(0,0,0,0.55)' : 'rgba(15,23,42,0.16)';
  const edge = 'pointer-events-none absolute inset-x-0 h-6 z-[15] transition-opacity duration-200';
  return (
    <div className="relative flex-1 min-h-0 flex flex-col">
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto">
        <div ref={innerRef}>{children}</div>
      </div>
      <div aria-hidden="true" className={`${edge} top-0 ${fade.top ? 'opacity-100' : 'opacity-0'}`} style={{ background: `linear-gradient(to bottom, ${shade}, transparent)` }} />
      <div aria-hidden="true" className={`${edge} bottom-0 ${fade.bottom ? 'opacity-100' : 'opacity-0'}`} style={{ background: `linear-gradient(to top, ${shade}, transparent)` }} />
    </div>
  );
};

const MIKONOTE_LOGO = 'Mikonote';
/** 文字が白に戻りはじめる時刻(秒)と、1文字ごとの間隔(秒) */
const LOGO_SHOW_START = 0.55;
const LOGO_SHOW_STEP = 0.13;
/** きらりと光るとき、となりの文字へ光が移るまでの間隔(秒) */
const LOGO_GLINT_STEP = 0.07;
/**
 * Mikonote を開いたときのアニメーションを、押したときより早める時間(秒)。
 * 開いたときは、文字が消える動きが無いので、待たずに、開くと同時に最初の文字が白になりはじめる
 */
const LOGO_INTRO_SHIFT = LOGO_SHOW_START;
/** きらりと光りはじめる時刻(秒) = 最後の文字(文字8つ + ▶)が白に戻りきった少しあと */
const LOGO_SHINE_AT = LOGO_SHOW_START + MIKONOTE_LOGO.length * LOGO_SHOW_STEP + 0.3 + 0.12;
/** 最後に星がまたたいて、▶ が1回転しはじめる時刻(秒) = 光が右端まで流れきった少しあと */
const LOGO_SPARKLE_AT = Number((LOGO_SHINE_AT + MIKONOTE_LOGO.length * LOGO_GLINT_STEP + 0.12).toFixed(2));

/**
 * Mikonote のロゴ。押すと、全部の文字が背景と同じ色になって消え、
 * 1文字ずつばらばらの順で白に戻り、全部そろったらきらりと光る。
 * 最後の ▶ も文字と同じに動き、きらっと光るときに1回転する。
 * turns: たたんでいる欄の数(フォルダ欄・ノート一覧)。どちらかをたたむ・開くたびに、▶ が半回転する
 *   (1つたたむと ◀、2つともたたむと1回転して ▶ に戻る)
 * Mikonote を開いたときも、同じ流れを再生する(このときは、文字が背景と同じ色のところから始める)。
 * onPlay: ロゴを押して、アニメーションを始めたときに呼ばれる。
 *   spinAt: フォルダ欄・一覧の三角をまわしはじめる時刻(秒)。big: 3回転(1080度)させるか
 *   (何も渡さないときは、いつものアニメーション = 最後に1回転)
 */
/** 開いたときのアニメーションを、最後に再生した日(この端末のブラウザに覚えておく) */
const LOGO_INTRO_DATE_KEY = 'mikonoteLogoIntroDate';
const todayKey = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** 今日、開いたときのアニメーションをまだ再生していないか(覚えておく場所が使えないときは、再生する) */
function isLogoIntroDueToday(): boolean {
  try { return window.localStorage.getItem(LOGO_INTRO_DATE_KEY) !== todayKey(); } catch { return true; }
}
/** 今日は再生した、と覚えておく */
function markLogoIntroPlayedToday(): void {
  try { window.localStorage.setItem(LOGO_INTRO_DATE_KEY, todayKey()); } catch { /* 覚えられなくても、動きは続ける */ }
}

/** ロゴを押したときの、いつもの軽い動きで ▶ が回る長さ(秒)。フォルダ欄・一覧のたたむ/開くの三角(.note-fold-arrow)と同じ */
const LOGO_QUICK_SPIN = 0.35;
/** いつもの軽い動きで、光がとなりの文字へ移るまでの間隔(秒) */
const LOGO_QUICK_STEP = 0.025;

const MikonoteLogo: React.FC<{ turns?: number; playIntro?: boolean; onPlay?: (spinAt?: number, big?: boolean, quick?: boolean) => void }> = ({ turns = 0, playIntro = true, onPlay }) => {
  /** 押すたびに変わる番号(0 は、まだ押していない)。変わると、アニメーションを最初からやり直す */
  const [run, setRun] = useState(0);
  /** 今回が、たまに出す「いつもと違うアニメーション」なら、その種類(いつものアニメーションなら null) */
  const [rare, setRare] = useState<RareLogoAnimation | null>(null);
  /**
   * 今回が「じっくり版」(文字が消えて、1文字ずつ戻り、きらりと光ってから ▶ が回る。前は、これがいつもの動きだった)か。
   * 今は、たまに出す「いつもと違うアニメーション」の1つとして出す。いつもは、すぐ終わる軽い動き
   */
  const [classic, setClassic] = useState(false);
  /** 押した時点の、たたんでいる欄の数(軽い動きで ▶ をどこから回しはじめるかを決める) */
  const turnsAtPlay = useRef(turns);
  /** 文字ごとの、白に戻る順番(押すたびに、ばらばらに決め直す) */
  const order = useMemo(() => {
    // 文字(8つ)と、最後の ▶ をあわせた数
    const idx = [...MIKONOTE_LOGO.split(''), '▶'].map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    return idx;
  }, [run]);
  // きらりと光りはじめる時刻(秒) = 最後の文字が白に戻りきった少しあと
  const count = MIKONOTE_LOGO.length + 1;
  const arrowIndex = MIKONOTE_LOGO.length;
  /** まだ押していない(= 開いたときのアニメーション)か */
  /** まだ押していないか(= 開いた直後) */
  const fresh = run === 0;
  /** 開いたときのアニメーションを再生するか(その日の最初の1回だけ。playIntro が false なら、最初から白い文字で出す) */
  const intro = fresh && playIntro;
  const shift = intro ? LOGO_INTRO_SHIFT : 0;
  const shineAt = LOGO_SHINE_AT - shift;
  const showStart = LOGO_SHOW_START - shift;
  const play = () => {
    // たまに(8回に1回くらい)、いつもと違うアニメーションにする。
    // このときは、文字の動きが終わったあとに、ロゴの ▶ と、フォルダ欄・一覧の三角が3回転(1080度)する
    // 「じっくり版」も、その1つ(ほかの種類と同じ割合で出る)。それ以外は、すぐ終わる軽い動き
    const forced = typeof window !== 'undefined' ? (window as any).__logoRare : undefined;
    let picked = forced === 'classic' ? null : pickRareLogoAnimation(NOTE_RARE_LOGO_CHANCE);
    let slow = forced === 'classic';
    if (picked && forced === undefined && Math.random() < 1 / (RARE_LOGO_ANIMATIONS.length + 1)) { picked = null; slow = true; }
    turnsAtPlay.current = turns;
    setRare(picked);
    setClassic(slow);
    setRun(r => r + 1);
    if (picked) onPlay?.(rareLogoDurationMs(picked, MIKONOTE_LOGO.length + 1) / 1000, true);
    else if (slow) onPlay?.();
    else onPlay?.(0, false, true);
  };
  /** 「いつもと違うアニメーション」で、文字の動きが終わる時刻(秒) = ▶ が3回転しはじめる時刻 */
  const rareEndAt = rare ? rareLogoDurationMs(rare, MIKONOTE_LOGO.length + 1) / 1000 : 0;
  /** 文字ごとの class と、CSS に渡す値(いつものアニメーションと、いつもと違うアニメーションで切り替える) */
  const charClass = (base: string) => (rare ? `${base} ${rareCharClass(rare)}` : base);
  return (
    <h2
      key={run}
      data-mikonote-logo
      role="button"
      tabIndex={0}
      aria-label="Mikonote"
      onClick={play}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); play(); } }}
      className={`mikonote-logo font-bodoni font-bold text-xl sm:text-2xl md:text-3xl leading-none tracking-wide whitespace-nowrap ${rare ? '' : intro ? 'mikonote-logo-intro' : fresh ? '' : classic ? 'mikonote-logo-run' : 'mikonote-logo-quick'}`}
      data-logo-mode={rare ?? (fresh ? (intro ? 'intro' : 'still') : classic ? 'classic' : 'quick')}
      style={{ ['--mk-sparkle' as any]: `${(LOGO_SPARKLE_AT - shift).toFixed(2)}s`, ['--mk-rot' as any]: `${turns * 180}deg`, ['--mk-quick-from' as any]: `${turns !== turnsAtPlay.current ? turnsAtPlay.current * 180 : turns * 180 - 180}deg`, ['--mk-quick-dur' as any]: `${LOGO_QUICK_SPIN}s`, ...(rare ? { ['--mk-spin3' as any]: `${rareEndAt.toFixed(2)}s` } : {}) }}
    >
      {MIKONOTE_LOGO.split('').map((ch, i) => (
        <span key={i} aria-hidden="true" data-logo-rare={rare ?? undefined} className={charClass('mikonote-char')} style={{ ['--mk-delay' as any]: `${(showStart + order[i] * LOGO_SHOW_STEP).toFixed(2)}s`, ['--mk-glint' as any]: `${(shineAt + i * LOGO_GLINT_STEP).toFixed(2)}s`, ['--mk-qd' as any]: `${(i * LOGO_QUICK_STEP).toFixed(3)}s`, ...(rare ? rareCharStyle(i, count) : {}) }}>{ch}</span>
      ))}
      <span
        aria-hidden="true"
        data-mikonote-arrow={turns % 2 === 1 ? 'left' : 'right'}
        className={charClass('mikonote-char mikonote-arrow')}
        style={{ ['--mk-delay' as any]: `${(showStart + order[arrowIndex] * LOGO_SHOW_STEP).toFixed(2)}s`, ['--mk-glint' as any]: `${(shineAt + arrowIndex * LOGO_GLINT_STEP).toFixed(2)}s`, ['--mk-qd' as any]: `${(arrowIndex * LOGO_QUICK_STEP).toFixed(3)}s`, ...(rare ? rareCharStyle(arrowIndex, count) : {}) }}
      >
        {/* まだロゴを押していないあいだ(= 開いた直後)だけ、開いたときの半回転を付ける */}
        <svg viewBox="0 0 10 10" className={`mikonote-arrow-icon ${rare ? 'mikonote-arrow-spin3' : fresh ? 'mikonote-arrow-opening' : ''}`}><path d="M0.5 0 L10 5 L0.5 10 Z" fill="currentColor" /></svg>
      </span>
      {!rare && (intro || (!fresh && classic)) && <span aria-hidden="true" className="mikonote-sparkle">✦</span>}
      {!rare && !fresh && !classic && <span aria-hidden="true" className="mikonote-sparkle mikonote-sparkle-quick">✦</span>}
    </h2>
  );
};

const NotesPanel: React.FC<NotesPanelProps> = ({ api, me, users, isDarkMode = false, initialNoteId = null, onClose, minimized = false, onMinimize, onExpand }) => {
  const {
    notes, folders, reads, loading, unavailable, error, saveState, myReadIds, myHiddenIds, unreadAnnouncements,
  } = api;
  const isAdmin = !!(me.isAdmin || me.isSuperAdmin);

  const [view, setView] = useState<View>(() => {
    const target = initialNoteId ? notes.find(n => n.id === initialNoteId) : undefined;
    if (target && target.owner !== me.name) return { kind: 'shared' };
    if (target) {
      if (target.folderId && folders.some(f => f.id === target.folderId)) return { kind: 'folder', folderId: target.folderId };
      return target.visibility !== 'private' ? { kind: 'myShared' } : { kind: 'waiting' };
    }
    return unreadAnnouncements.length > 0 ? { kind: 'announce' } : (api.openedAvailable ? { kind: 'recent' } : { kind: 'pinned' });
  });
  const [selectedId, setSelectedId] = useState<string | null>(initialNoteId);
  const [step, setStep] = useState<MobileStep>(initialNoteId ? 'note' : 'list');
  const [search, setSearch] = useState('');
  const [folderDlg, setFolderDlg] = useState<FolderDlg | null>(null);
  const [deleteNoteTarget, setDeleteNoteTarget] = useState<Note | null>(null);
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<NoteFolder | null>(null);
  const [announceTarget, setAnnounceTarget] = useState<Note | null>(null);
  /** 共有フォルダの中身を変えた直後に「この変更をアナウンスしますか?」と聞くノート(管理者だけ)。what: 何をしたあとか */
  const [commonAnnounceAsk, setCommonAnnounceAsk] = useState<{ noteId: string; what: 'new' | 'edit' | 'approve' } | null>(null);
  /** 「アナウンスしますか?」で選ぶオプション(開くたびに、そのノートの今の設定から始める) */
  const [announceOpts, setAnnounceOpts] = useState<{ important: boolean; due: string; expires: string }>({ important: false, due: '', expires: '' });
  useEffect(() => {
    if (announceTarget) setAnnounceOpts({ important: announceTarget.announceImportant, due: announceTarget.announceDue ?? '', expires: announceTarget.expiresOn ?? '' });
  }, [announceTarget]);
  /** 一覧の絞り込み: アナウンスの3つの並び(未確認 / 確認済み / 自分が出した)と、その中の検索・出した人 */
  const [annTab, setAnnTab] = useState<'unread' | 'done' | 'mine'>('unread');
  const [annQuery, setAnnQuery] = useState('');
  const [annOwner, setAnnOwner] = useState('');
  const [templates, setTemplates] = useState<NoteTemplate[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** 新規ノートの「アナウンス・共同編集など」を開いているか(ふだんは閉じて、すぐ本文を書けるようにする) */
  const [draftExtraOpen, setDraftExtraOpen] = useState(false);
  /** 新規ノートの「フォルダ」の欄を開いているか */
  const [draftFolderOpen, setDraftFolderOpen] = useState(false);
  /** その欄の中で、サブフォルダを開いて見せているフォルダ */
  const [draftFolderExpanded, setDraftFolderExpanded] = useState<Set<string>>(new Set());
  /** 「アナウンス・共同編集」の設定を開いているか */
  const [moreOpen, setMoreOpen] = useState(false);
  /** 「入れるフォルダ」の選択を開いているか */
  const [folderOpen, setFolderOpen] = useState(false);
  /** 「自動削除」の設定を開いているか */
  const [expiryOpen, setExpiryOpen] = useState(false);
  /** 一覧の「絞り込み」の欄を開いているか(ふだんは閉じておき、押したときだけ出す) */
  const [filterOpen, setFilterOpen] = useState(false);
  /** 選択モードで、まとめて移動し終えたときの知らせ(「3件を「フォルダ」に移動しました」) */
  const [bulkMsg, setBulkMsg] = useState('');
  /** まとめて移動・削除するための「選択」モード(一覧の上の「選択」) */
  const [selectMode, setSelectMode] = useState(false);
  /** 選択モードで選んだノート(自分が作ったノートだけ) */
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const togglePick = (id: string) => { setBulkMsg(''); setPicked(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; }); };
  // 見ている場所や検索語を変えたら、選択は外す(画面に出ていないノートを、気づかずに消さないように)
  useEffect(() => { setPicked(new Set()); }, [view, search]);
  /** 「未確認の人に再通知」を送り終えたノートのID(ボタンの表示を「送りました」にする) */
  const [remindedId, setRemindedId] = useState<string | null>(null);
  /** 上のバーの「⋯」(削除など)を開いているか */
  const [menuOpen, setMenuOpen] = useState(false);
  /** 「リンクをコピー」を押した直後のノート(ボタンの表示を「コピーしました」にする) */
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const copyNoteLink = (n: Note) => {
    const url = noteLinkUrl(n.id);
    const done = () => {
      setCopiedLinkId(n.id);
      window.setTimeout(() => setCopiedLinkId(id => (id === n.id ? null : id)), 4000);
    };
    const fallback = () => {
      // 古いブラウザ向け: 見えない入力欄からコピーする
      const ta = document.createElement('textarea');
      ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch { setLocalError('リンクをコピーできませんでした'); }
      ta.remove();
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(done).catch(fallback); else fallback();
  };
  /** ノートへのリンクをコピーするボタン(ミコポス・案件の備考・ほかのノートなどに貼ると、このノートへ飛べる) */
  const linkChip = (n: Note, cls: string) => (
    <>
      <button
        data-note-copy-link
        onClick={() => copyNoteLink(n)}
        title="このノートへのリンクをコピーします。ミコポス・案件の備考・ほかのノートやコメントに貼ると、押すだけでこのノートが開きます"
        className={cls}
      ><NoteIcon name="link" /> {copiedLinkId === n.id ? 'コピーしました' : 'リンクをコピー'}</button>
      {copiedLinkId === n.id && n.visibility === 'private' && (
        <span className="text-xs text-amber-600">このノートは「非公開」なので、ほかの人は開けません</span>
      )}
    </>
  );
  /** 歯車のメニュー(サブフォルダ・設定・削除)を開いているフォルダ */
  const [folderMenuId, setFolderMenuId] = useState<string | null>(null);
  /** サブフォルダを開いて見せているフォルダ(その上の階層も、たどって一緒に開く。フォルダを選ぶと開く。▼でも開閉できる) */
  const [openFolderId, setOpenFolderId] = useState<string | null>(null);
  /** 「表示する共有フォルダを選ぶ」画面を開いているか */
  const [sharedPickerOpen, setSharedPickerOpen] = useState(false);
  /** 共同フォルダにノートを入れるときの「公開範囲をそろえますか」(target: 新規の下書き / ノートのID) */
  const [contribPut, setContribPut] = useState<{ target: 'draft' | string; folder: NoteFolder } | null>(null);
  /** 共有フォルダへの申請の一覧を開いているか */
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [draft, setDraft] = useState<NoteDraft | null>(null);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  /** 編集モードで開いているノートのID(それ以外のノートは閲覧モード) */
  const [editingId, setEditingId] = useState<string | null>(null);
  /** 編集中の下書き(自動保存しない。「保存」で反映、「キャンセル」で破棄) */
  const [editDraft, setEditDraft] = useState<NoteEditDraft | null>(null);
  const beginEdit = (n: Note) => {
    setEditingId(n.id);
    setEditDraft({
      id: n.id, title: n.title, body: n.body, baseTitle: n.title, baseBody: n.body, folderId: n.folderId,
      visibility: n.visibility, sharedWith: [...n.sharedWith], tags: [...n.tags],
    });
  };
  const endEdit = () => { setEditingId(null); setEditDraft(null); };
  /** PC表示でノート一覧をバー状にたたむか(ノートを開いても自動ではたたまない。「たたむ」を押したときだけ) */
  const [listCollapsed, setListCollapsed] = useState(false);
  /** PC表示でフォルダ欄をバー状にたたむか(ノートを開くとたたまれ、バーを押すと開く) */
  const [foldersCollapsed, setFoldersCollapsed] = useState(!!initialNoteId);
  /** ノートを開いたとき: フォルダ欄だけをたたむ(ノート一覧は出したままにして、続けて別のノートを選べるようにする) */
  const foldPanes = () => { setFoldersCollapsed(true); };
  /** ロゴを押したときに、次は「たたむ」か「開く」か(全部たたんだら開く番、全部開いたらたたむ番) */
  const logoFoldDir = useRef<'fold' | 'expand'>('fold');
  /**
   * ロゴを押すたびに、欄を1つずつ動かす(PC の横並びのときだけ)。
   * 左(フォルダ欄)から順にたたみ、たたむ欄がなくなったら、逆の順(ノート一覧 → フォルダ欄)で開いていく
   */
  const stepFoldByLogo = () => {
    if (typeof window !== 'undefined' && !window.matchMedia('(min-width: 768px)').matches) return;
    const f = foldersCollapsed, l = listCollapsed;
    if (f && l) logoFoldDir.current = 'expand';
    else if (!f && !l) logoFoldDir.current = 'fold';
    if (logoFoldDir.current === 'fold') { if (!f) setFoldersCollapsed(true); else setListCollapsed(true); }
    else { if (l) setListCollapsed(false); else setFoldersCollapsed(false); }
  };

  /** 一覧で目次(見出しの一覧)を開いているノート。選択中のノートをもう一度押すと開く */
  const [outlineOpenId, setOutlineOpenId] = useState<string | null>(null);

  // 別のノートを開いたら、公開範囲の設定パネルと目次は閉じる
  useEffect(() => { setSettingsOpen(false); setOutlineOpenId(cur => (cur === selectedId ? cur : null)); }, [selectedId]);

  useEffect(() => {
    fetchTemplates(me.name).then(setTemplates).catch(() => setTemplates([]));
  }, [me.name]);

  // 閉じるとき・アンマウント時に、保存待ちの編集を送信
  const flushRef = useRef(api.flushAll);
  useEffect(() => { flushRef.current = api.flushAll; }, [api.flushAll]);
  useEffect(() => () => { void flushRef.current(); }, []);

  // 外から別ノートを指定された場合
  useEffect(() => {
    if (!initialNoteId) return;
    const t = notes.find(n => n.id === initialNoteId);
    if (!t) return;
    // 通知などから別のノートへ切り替わるとき、書きかけがあれば控えに残して、あとで戻せるようにする
    if (hasUnsaved) {
      const b = makeBackup();
      if (b) { storeBackup(me.name, b); setRecovered(b); }
    }
    setDraft(null);
    endEdit();
    foldPanes();
    setSelectedId(initialNoteId);
    setSearch('');
    setView(t.owner === me.name ? viewForOwn(t) : { kind: 'shared' });
    setStep('note');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialNoteId]);

  // ── 派生データ ─────────────────────────────────────────
  // 共有フォルダは、作った管理者にとっても「自分のフォルダ」には数えない(全員と同じ「共有フォルダ」に並べる)
  const myFolders = useMemo(() => folders.filter(f => f.owner === me.name && !f.isCommon), [folders, me.name]);
  /** 自分が管理者か(共有フォルダを作る・名前を変える・削除する、棚からノートを外す、ができる) */
  const isAdminMe = (() => { const u = users.find(x => x.name === me.name) ?? me; return !!(u.isAdmin || u.isSuperAdmin); })();
  /** 自分で並べた順(ID → 何番目か) */
  const folderRank = useMemo(() => new Map(api.orders.folders.map((id, i) => [id, i])), [api.orders.folders]);
  const noteRank = useMemo(() => new Map(api.orders.notes.map((id, i) => [id, i])), [api.orders.notes]);
  /** 共有フォルダの並び順(全員共通。ID → 何番目か)。覚える場所が無いときは、人ごとの並びのまま */
  const commonOrderOn = api.commonOrdersAvailable;
  const commonFolderRank = useMemo(() => new Map(api.commonOrders.folders.map((id, i) => [id, i])), [api.commonOrders.folders]);
  const commonNoteRank = useMemo(() => new Map(api.commonOrders.notes.map((id, i) => [id, i])), [api.commonOrders.notes]);
  // ほかの人(管理者)が並べ替えた結果を、開いている間も取りに行く
  useEffect(() => {
    if (minimized) return;
    void api.reloadCommonOrders();
    const t = window.setInterval(() => { void api.reloadCommonOrders(); }, 30 * 1000);
    return () => window.clearInterval(t);
  }, [api.reloadCommonOrders, minimized]);
  /** フォルダの並び順: 自分で並べた物が先(並べた順)。並べていない物は、自分のフォルダ → 共有フォルダ(作った人ごと)の順 */
  const cmpFolders = (a: NoteFolder, b: NoteFolder) => {
    // 共有フォルダどうしは、全員共通の並び(並べた順 → まだ並べていない物は、作った順)
    if (commonOrderOn && a.isCommon && b.isCommon) {
      const ca = commonFolderRank.get(a.id), cb = commonFolderRank.get(b.id);
      if (ca !== undefined && cb !== undefined) return ca - cb;
      if (ca !== undefined) return -1;
      if (cb !== undefined) return 1;
      return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'ja');
    }
    const ia = folderRank.get(a.id), ib = folderRank.get(b.id);
    if (ia !== undefined && ib !== undefined) return ia - ib;
    if (ia !== undefined) return -1;
    if (ib !== undefined) return 1;
    return Number(a.owner !== me.name) - Number(b.owner !== me.name)
      || a.owner.localeCompare(b.owner, 'ja') || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'ja');
  };
  const topFolders = useMemo(
    () => myFolders.filter(f => !f.parentId || !myFolders.some(p => p.id === f.parentId)).sort(cmpFolders),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [myFolders, folderRank]
  );
  const childrenOf = (id: string) => myFolders.filter(f => f.parentId === id).sort(cmpFolders);
  const flatFolders = useMemo(() => {
    const out: { folder: NoteFolder; depth: number }[] = [];
    const walk = (f: NoteFolder, depth: number) => { out.push({ folder: f, depth }); childrenOf(f.id).forEach(c => walk(c, depth + 1)); };
    topFolders.forEach(f => walk(f, 0));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topFolders, myFolders, folderRank]);

  // ── みんなで使うフォルダ(共有フォルダ = is_common)。全員の画面に並ぶ ──
  // 個人のフォルダを人に見せる仕組み(フォルダの公開範囲・共同フォルダ)は、やめた。
  // フォルダは自分の整理用で、ほかの人のフォルダは並べない(note_folders の visibility / contributors は、データだけ残してある)
  const sharedFolders = useMemo(
    () => folders.filter(f => !!f.isCommon),
    [folders]);
  /** 共同フォルダ: ほかの人のフォルダのうち、自分もノートを入れられるもの(一番上 → そのサブフォルダの順) */
  const contribFlat = useMemo(() => {
    const viewer = users.find(u => u.name === me.name) ?? me;
    // 共有フォルダは、だれでも入れられる。共同フォルダは、「入れられる人」に選ばれているときだけ
    const list = sharedFolders.filter(f => !!f.isCommon || (api.contributorsAvailable && canContribute(f, viewer))).sort(cmpFolders);
    const out: { folder: NoteFolder; depth: number }[] = [];
    const walk = (f: NoteFolder, depth: number) => { out.push({ folder: f, depth }); list.filter(c => c.parentId === f.id).forEach(c => walk(c, depth + 1)); };
    list.filter(f => !f.parentId || !list.some(p => p.id === f.parentId)).forEach(f => walk(f, 0));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedFolders, users, me, folderRank, commonFolderRank, commonOrderOn, api.contributorsAvailable]);
  const contribIds = useMemo(() => new Set(contribFlat.map(x => x.folder.id)), [contribFlat]);
  /** 共有フォルダのうち、一番上の階層に並べるもの(親フォルダが見えないサブフォルダも、ここに入る) */
  const sharedTopFolders = useMemo(
    () => sharedFolders.filter(f => !f.isCommon && (!f.parentId || !sharedFolders.some(p => p.id === f.parentId))).sort(cmpFolders),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sharedFolders, folderRank]);
  const sharedChildrenOf = (id: string) => sharedFolders.filter(f => f.parentId === id).sort(cmpFolders);
  /** 共有フォルダ(一番上の階層)。全員の画面に、いつも並ぶ */
  const commonTopFolders = useMemo(
    () => sharedFolders.filter(f => !!f.isCommon && (!f.parentId || !sharedFolders.some(p => p.id === f.parentId))).sort(cmpFolders),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sharedFolders, folderRank, commonFolderRank, commonOrderOn]);
  /** 共有フォルダ(サブフォルダを含む)の ID */
  const commonIds = useMemo(() => new Set(folders.filter(f => !!f.isCommon).map(f => f.id)), [folders]);
  /** 自動で削除する日を選べるノートか(共有フォルダのノートは、知識として残す物なので選べない) */
  const canExpire = (n: { folderId?: string | null }) => api.expiryAvailable && !(n.folderId && commonIds.has(n.folderId));
  /** 共有フォルダを直接は変えられず、申請になる人か(申請の仕組みが使えて、管理者でない) */
  const mustRequest = api.commonRequestsAvailable && !isAdminMe;
  /** 共有フォルダ(サブフォルダを含む)に入っていて、自分が見られるノートの数 */
  const sharedFolderNoteCount = (folderId: string) => {
    const ids = new Set([folderId, ...descendantFolderIds(sharedFolders, folderId)]);
    return notes.filter(n => !!n.folderId && ids.has(n.folderId)).length;
  };
  /** 「シェアノート」に表示する、と自分で選んだ共有フォルダ */
  const shownSharedFolders = useMemo(
    () => sharedTopFolders.filter(f => api.shownFolders.get(f.id) === 'shared'),
    [sharedTopFolders, api.shownFolders]);
  /** 「マイノート」(自分のフォルダの並び)に表示する、と自分で選んだ共有フォルダ */
  const mineSharedFolders = useMemo(
    () => sharedTopFolders.filter(f => api.shownFolders.get(f.id) === 'mine'),
    [sharedTopFolders, api.shownFolders]);
  /** マイノートに並べるフォルダ(自分のフォルダ + マイノートに置くと選んだ共有フォルダ) */
  const mineTopFolders = useMemo(
    () => [...topFolders, ...mineSharedFolders].sort(cmpFolders),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [topFolders, mineSharedFolders, folderRank]);

  const myNotes = useMemo(() => notes.filter(n => n.owner === me.name), [notes, me.name]);
  const myFolderIds = useMemo(() => new Set(myFolders.map(f => f.id)), [myFolders]);
  /**
   * 自分から見た、このノートの置き場所(フォルダ)。
   * 自分のノートは原本の置き場所。共有されたノートは、自分が「自分のフォルダに入れた」先。
   * 入れていなくても、作った人が自分の共同フォルダに入れたノートは、そのフォルダ(どちらでもなければ null)
   */
  const folderOf = (n: Note): string | null => {
    if (n.owner === me.name) return n.folderId;
    const id = api.placements[n.id];
    if (id && myFolderIds.has(id)) return id;
    return n.folderId && myFolderIds.has(n.folderId) ? n.folderId : null;
  };
  /** 今見えているフォルダ(入れていた共同フォルダが見えなくなったノートは、どのフォルダにも入っていない扱い) */
  const folderIdSet = useMemo(() => new Set(folders.map(f => f.id)), [folders]);
  /** 振り分け待ち: フォルダにも入っておらず、共有もしていない、自分のノート */
  const waitingNotes = useMemo(() => myNotes.filter(n => n.visibility === 'private' && (!n.folderId || !folderIdSet.has(n.folderId))), [myNotes, folderIdSet]);
  /** 自分が共有したノート(共有フォルダの中の物は、共有フォルダで見られるので入れない) */
  const mySharedNotes = useMemo(() => myNotes.filter(n => n.visibility !== 'private' && !(n.folderId && folders.some(f => f.id === n.folderId && f.isCommon))), [myNotes, folders]);
  /** マイノートの入口(見ていた場所が無くなったときなどに戻る先) */
  const homeView = (): View => (api.openedAvailable ? { kind: 'recent' } : { kind: 'pinned' });
  /** 自分のノートが並んでいる場所(フォルダ → 自分が共有したノート → 振り分け待ち の順で探す) */
  const viewForOwn = (n: { folderId: string | null; visibility: NoteVisibility }): View => (
    n.folderId && folderIdSet.has(n.folderId) ? { kind: 'folder', folderId: n.folderId }
      : n.visibility !== 'private' ? { kind: 'myShared' } : { kind: 'waiting' }
  );
  const otherNotes = useMemo(() => notes.filter(n => n.owner !== me.name), [notes, me.name]);
  /**
   * 「シェアノート」(アナウンス・共有されたノート)に、自分が作ったノートも出すか。
   * ふだんは出さない(受け取ったものだけを見る場所なので)。チェックを入れたときだけ出し、次に開いたときも覚えておく
   */
  const [showMineInShared, setShowMineInShared] = useState<boolean>(() => {
    try { return localStorage.getItem(SHOW_MINE_STORAGE_KEY) === '1'; } catch { return false; }
  });
  const changeShowMine = (on: boolean) => {
    setShowMineInShared(on);
    try { localStorage.setItem(SHOW_MINE_STORAGE_KEY, on ? '1' : '0'); } catch { /* 覚えられなくても切り替えはできる */ }
  };
  /** アナウンスを3つに分ける: 未確認(受け取って、まだ確認していない) / 確認済み / 自分が出した */
  const annLists = useMemo(() => {
    const all = notes.filter(n => n.isAnnouncement);
    const done = (n: Note) => myReadIds.has(n.id) || myHiddenIds.has(n.id);
    return {
      unread: all.filter(n => n.owner !== me.name && !done(n)),
      done: all.filter(n => n.owner !== me.name && done(n)),
      mine: all.filter(n => n.owner === me.name),
    };
  }, [notes, myReadIds, myHiddenIds, me.name]);
  /** 「アナウンス」に並べるノート(選んでいる並びを、検索と「出した人」で絞る) */
  const announceNotes = useMemo(() => {
    const words = annQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return annLists[annTab].filter(n => {
      if (annOwner && n.owner !== annOwner) return false;
      if (words.length === 0) return true;
      const hay = `${n.title}\n${n.owner}\n${htmlToPlainText(n.body)}`.toLowerCase();
      return words.every(w => hay.includes(w));
    });
  }, [annLists, annTab, annQuery, annOwner]);
  /** 「共有されたノート」に並べるノート(チェックを入れると、自分が共有しているノートも出す) */
  const sharedNotes = useMemo(
    () => (showMineInShared ? notes.filter(n => n.owner !== me.name || n.visibility !== 'private') : otherNotes),
    [notes, otherNotes, showMineInShared, me.name]);

  const folderNoteCount = (folderId: string) => {
    const ids = new Set([folderId, ...descendantFolderIds(myFolders, folderId)]);
    return notes.filter(n => { const f = folderOf(n); return !!f && ids.has(f); }).length;
  };

  // 検索用のプレーンテキスト(本文が変わったノートだけ再計算)
  const textCache = useRef(new Map<string, { body: string; text: string }>());
  const plainOf = (n: Note) => {
    const c = textCache.current.get(n.id);
    if (c && c.body === n.body) return c.text;
    const text = htmlToPlainText(n.body);
    textCache.current.set(n.id, { body: n.body, text });
    return text;
  };

  // 絞り込み(作った人)と並び順
  const [ownerFilter, setOwnerFilter] = useState('');
  /** ノートの上のバーの幅(px。10px きざみ)。この幅とタイトルの長さから、どのボタンに文字まで出すかを決める */
  const [barW, setBarW] = useState(1200);
  const barObserver = useRef<ResizeObserver | null>(null);
  const barRef = useCallback((el: HTMLDivElement | null) => {
    barObserver.current?.disconnect();
    barObserver.current = null;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = (w: number) => setBarW(Math.round(w / 10) * 10);
    measure(el.getBoundingClientRect().width);
    const ro = new ResizeObserver(es => { const w = es[0]?.contentRect.width; if (w) measure(w + 24); });
    ro.observe(el);
    barObserver.current = ro;
  }, []);
  /** 「共有されたノート」を、印の種類で絞る(NEW / 更新 / コメント)。空は絞らない */
  const [kindFilter, setKindFilter] = useState<ShareKind | ''>('');
  const [sortKey, setSortKey] = useState<SortKey>(loadSortKey);
  const inCommonViewRef = useRef(false);
  /** 共有フォルダを見ているときの並び順(最初は、全員共通の「並べた順」。切り替えても、自分の画面だけで、覚えない) */
  const [commonSort, setCommonSort] = useState<SortKey>('manual');
  const changeSort = (k: SortKey) => {
    if (inCommonViewRef.current) { setCommonSort(k); return; }
    setSortKey(k);
    try { localStorage.setItem(SORT_STORAGE_KEY, k); } catch { /* 覚えられなくても並び替えはできる */ }
  };
  // 見ている場所(フォルダなど)を変えたら、絞り込みは解除する
  const viewId = view.kind === 'folder' ? `folder:${view.folderId}` : view.kind;
  useEffect(() => { setOwnerFilter(''); }, [viewId]);
  // フォルダを選んだら、そのフォルダ(サブフォルダを選んだときは、その親)のサブフォルダを開く。ほかの場所へ移ったら閉じる
  useEffect(() => {
    if (view.kind !== 'folder') { setOpenFolderId(null); return; }
    const f = folders.find(x => x.id === view.folderId);
    if (!f) return;
    // サブフォルダを持つフォルダは、自分を開く(上の階層は、たどって一緒に開く)。持たないフォルダは、親を開いたままにする
    setOpenFolderId(folders.some(x => x.parentId === f.id) || !(f.parentId && folders.some(x => x.id === f.parentId)) ? f.id : f.parentId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewId]);

  /** 「最近開いたノート」の一覧を見ているか(検索中は、検索結果なので違う) */
  const isRecentView = view.kind === 'recent' && !search.trim();
  /** アナウンスの一覧を見ているか(出した日の新しい順に、日付でまとめて並べる) */
  const isAnnounceView = view.kind === 'announce' && !search.trim();
  /** 絞り込み前の一覧(見ている場所 + 検索語) */
  const baseNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    let base: Note[];
    if (q) {
      base = notes;
    } else {
      switch (view.kind) {
        // 最近開いたノート: 自分のノートも人のノートも、開いた順に10件(並べ替えは visibleNotes で)
        case 'recent': base = notes.filter(n => !!api.openedAt[n.id]).sort((a, b) => (api.openedAt[b.id] ?? '').localeCompare(api.openedAt[a.id] ?? '')).slice(0, RECENT_MAX); break;
        case 'pinned': base = myNotes.filter(n => n.pinned); break;
        case 'waiting': base = waitingNotes; break;
        case 'myShared': base = mySharedNotes; break;
        case 'announce': base = announceNotes; break;
        case 'shared': base = sharedNotes; break;
        case 'teamPinned': base = notes.filter(n => api.laterIds.has(n.id)); break;
        case 'folder': {
          if (sharedFolders.some(f => f.id === view.folderId)) {
            // ほかの人の共有フォルダ: 原本の置き場所で並べる(自分が見られるノートだけ)
            const ids = new Set([view.folderId, ...descendantFolderIds(sharedFolders, view.folderId)]);
            base = notes.filter(n => !!n.folderId && ids.has(n.folderId));
            break;
          }
          const ids = new Set([view.folderId, ...descendantFolderIds(myFolders, view.folderId)]);
          base = notes.filter(n => { const f = folderOf(n); return !!f && ids.has(f); });
          break;
        }
      }
    }
    if (q) {
      const words = q.split(/\s+/).filter(Boolean);
      base = base.filter(n => {
        const hay = `${n.title}\n${n.owner}\n${plainOf(n)}`.toLowerCase();
        return words.every(w => hay.includes(w));
      });
    }
    return base;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes, myNotes, otherNotes, announceNotes, sharedNotes, myFolders, sharedFolders, folderIdSet, view, search, myHiddenIds, api.placements, api.openedAt]);

  // 絞り込みの選択肢(今の一覧に出てくる人だけ。件数つき)
  // タグは画面から外した(データは notes.tags に残してある。入力・表示・絞り込み・検索には使わない)
  const ownerOptions = useMemo(() => {
    const m = new Map<string, number>();
    baseNotes.forEach(n => m.set(n.owner, (m.get(n.owner) ?? 0) + 1));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ja'));
  }, [baseNotes]);
  // 選んでいた人が一覧から無くなったら(削除など)、その絞り込みは無かったことにする
  const activeOwner = ownerOptions.some(([o]) => o === ownerFilter) ? ownerFilter : '';
  const showOwnerFilter = ownerOptions.length > 1;

  /** 共有フォルダ(全員共通の並び)の一覧を見ているか。検索中は違う */
  const inCommonView = commonOrderOn && view.kind === 'folder' && commonIds.has(view.folderId) && !search.trim();
  inCommonViewRef.current = inCommonView;
  /** いま効いている並び順 */
  const activeSort: SortKey = inCommonView ? commonSort : sortKey;
  /** 共有フォルダのノートの並び(全員共通): 並べた順。まだ並べていないノート(新しく入った物)は、そのあとに入った順 */
  const cmpNotesCommon = (a: Note, b: Note) => {
    const ia = commonNoteRank.get(a.id), ib = commonNoteRank.get(b.id);
    if (ia !== undefined && ib !== undefined) return ia - ib;
    if (ia !== undefined) return -1;
    if (ib !== undefined) return 1;
    return a.createdAt.localeCompare(b.createdAt);
  };
  /** ノートの「自分で並べた順」: 並べたことのないノート(新しく届いた物)が先(更新が新しい順)。そのあとに、並べた順 */
  const cmpNotesManual = (a: Note, b: Note) => {
    const ia = noteRank.get(a.id), ib = noteRank.get(b.id);
    if (ia !== undefined && ib !== undefined) return ia - ib;
    if (ia !== undefined) return 1;
    if (ib !== undefined) return -1;
    return b.updatedAt.localeCompare(a.updatedAt);
  };
  /** ノートに、その種類の印が付いているか */
  const hasShareKind = (n: Note, k: ShareKind): boolean =>
    k === 'new' ? api.newShareIds.has(n.id)
      : k === 'edited' ? api.editedShareIds.has(n.id)
      : n.owner !== me.name && (api.commentInfo.unseen[n.id] ?? 0) > 0;
  /** 「共有されたノート」の、印の種類ごとの件数 */
  const shareKindCounts = useMemo(() => {
    const c: Record<ShareKind, number> = { new: 0, edited: 0, comment: 0 };
    sharedNotes.forEach(n => (Object.keys(c) as ShareKind[]).forEach(k => { if (hasShareKind(n, k)) c[k] += 1; }));
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedNotes, api.newShareIds, api.editedShareIds, api.commentInfo, me.name]);
  /** いま効いている、印の種類の絞り込み(「共有されたノート」を、検索せずに見ているときだけ) */
  const activeKind: ShareKind | '' = view.kind === 'shared' && !search.trim() ? kindFilter : '';
  /**
   * 自分にとって、ピン留めしているノートか。
   * 自分のノートは作った本人のピン留め、ほかの人のノートは自分で付けたピン留め(前の「あとで読む」)。
   * 作った人のピン留めは、ほかの人の画面には効かせない(星も出さず、上にも並べない)
   */
  const pinnedForMe = (n: Note): boolean => (n.owner === me.name ? !!n.pinned : api.laterIds.has(n.id));
  const visibleNotes = useMemo(() => {
    let list = baseNotes;
    if (activeOwner) list = list.filter(n => n.owner === activeOwner);
    if (activeKind) list = list.filter(n => hasShareKind(n, activeKind));
    const byKey = (a: Note, b: Note) =>
      activeSort === 'manual' ? cmpNotesManual(a, b)
      : activeSort === 'title' ? (a.title || '').localeCompare(b.title || '', 'ja') || b.updatedAt.localeCompare(a.updatedAt)
      : activeSort === 'created' ? b.createdAt.localeCompare(a.createdAt)
      : b.updatedAt.localeCompare(a.updatedAt);
    // 「最近開いたノート」は、いつも開いた順(ピン留めや並び順の設定は使わない)
    if (isRecentView) return list;
    // アナウンスは、いつも出した日の新しい順(日付でまとめて見せるので、ピン留めや並び順の設定は使わない)
    if (isAnnounceView) return [...list].sort((a, b) => (b.announcedAt ?? b.updatedAt).localeCompare(a.announcedAt ?? a.updatedAt));
    // 共有フォルダの「並べた順」は、全員共通(ピン留めは人ごとなので、ここでは上に出さない)
    if (inCommonView && activeSort === 'manual') return [...list].sort(cmpNotesCommon);
    return [...list].sort((a, b) => Number(pinnedForMe(b)) - Number(pinnedForMe(a)) || byKey(a, b));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseNotes, activeOwner, activeKind, api.newShareIds, api.editedShareIds, api.laterIds, api.commentInfo, activeSort, noteRank, isRecentView, isAnnounceView, inCommonView, commonNoteRank]);

  // ── 並び替えモード(ドラッグで好きな順に並べる)。ノートとフォルダで、別々に入り切りする ──
  /** ノートの並び替えモード(一覧の上の「並び替え」) */
  const [reorderMode, setReorderMode] = useState(false);
  /** フォルダの並び替えモード(フォルダ欄の上下矢印のボタン) */
  const [folderReorder, setFolderReorder] = useState(false);
  /** その並び(group)が、いま並び替えできるか */
  const canReorder = (group: string) => (group.startsWith('folders:') ? folderReorder : reorderMode);
  /** いま掴んでいる物(group = 同じ並びの中だけで動かせる) */
  const [dragItem, setDragItem] = useState<{ group: string; id: string } | null>(null);
  /** いま重なっている相手と、その前後どちらに入るか */
  const [dropAt, setDropAt] = useState<{ id: string; after: boolean } | null>(null);
  const toggleReorder = () => {
    setDragItem(null); setDropAt(null);
    if (reorderMode) { setReorderMode(false); return; }
    // ノートの並び替えを始めるときは、並び順を「ユーザー設定順」にする
    if (activeSort !== 'manual') changeSort('manual');
    setReorderMode(true);
  };
  const toggleFolderReorder = () => {
    setDragItem(null); setDropAt(null);
    setFolderReorder(on => !on);
  };
  /** ドラッグできる行に付ける設定。onMove: 動かした結果を保存する */
  const dragProps = (group: string, id: string, onMove: (dragId: string, targetId: string, after: boolean) => void): React.HTMLAttributes<HTMLDivElement> => {
    if (!canReorder(group)) return {};
    // 共有フォルダの並びは全員に効くので、動かせるのは管理者だけ
    if (group.includes(':common') && !isAdminMe) return {};
    const isAfter = (e: React.DragEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
    return {
      draggable: true,
      onDragStart: e => { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', id); } catch { /* 無くても動く */ } setDragItem({ group, id }); },
      onDragOver: e => {
        if (!dragItem || dragItem.group !== group || dragItem.id === id) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const after = isAfter(e);
        setDropAt(p => (p && p.id === id && p.after === after ? p : { id, after }));
      },
      onDrop: e => {
        if (!dragItem || dragItem.group !== group || dragItem.id === id) return;
        e.preventDefault();
        onMove(dragItem.id, id, isAfter(e));
        setDragItem(null); setDropAt(null);
      },
      onDragEnd: () => { setDragItem(null); setDropAt(null); },
    };
  };
  /** 入る場所を示す線(重なっている行の上か下に出す) */
  const dropLine = (id: string) => (dropAt?.id === id && dragItem ? (
    <div aria-hidden="true" data-drop-line={dropAt.after ? 'after' : 'before'} className="absolute inset-x-0 h-[3px] bg-[#0193be] z-10 pointer-events-none rounded-full" style={dropAt.after ? { bottom: -2 } : { top: -2 }} />
  ) : null);
  const dragCls = (kind: 'folders' | 'notes', id: string) => ((kind === 'folders' ? folderReorder : reorderMode) ? `cursor-grab ${dragItem?.id === id ? 'opacity-40' : ''}` : '');
  const saveOrderSafe = (kind: 'notes' | 'folders', ids: string[]) => {
    api.saveOrder(kind, ids).catch((e: any) => setLocalError(e?.message ?? '並び順を保存できませんでした'));
  };
  /** ノートを動かす(いま見えている一覧の中で)。見えていないノートの位置は変えない */
  const moveNote = (dragId: string, targetId: string, after: boolean) => {
    const shown = visibleNotes.map(n => n.id);
    const moved = moveInList(shown, dragId, targetId, after);
    if (moved === shown) return;
    if (inCommonView) {
      // 共有フォルダ: 全員共通の並びとして保存する
      const allCommon = notes.filter(n => !!n.folderId && commonIds.has(n.folderId)).sort(cmpNotesCommon).map(n => n.id);
      api.saveCommonOrder('notes', mergeOrder(allCommon, moved)).catch((e: any) => setLocalError(e?.message ?? '並び順を保存できませんでした'));
      return;
    }
    const all = [...notes].sort(cmpNotesManual).map(n => n.id);
    saveOrderSafe('notes', mergeOrder(all, moved));
  };
  /** フォルダを動かす(siblings = 同じ並びにあるフォルダ)。ほかのフォルダの位置は変えない */
  const moveFolder = (siblings: NoteFolder[], common = false) => (dragId: string, targetId: string, after: boolean) => {
    const shown = siblings.map(f => f.id);
    const moved = moveInList(shown, dragId, targetId, after);
    if (moved === shown) return;
    if (common && commonOrderOn) {
      // 共有フォルダ: 全員共通の並びとして保存する
      const allCommon = folders.filter(f => !!f.isCommon).sort(cmpFolders).map(f => f.id);
      api.saveCommonOrder('folders', mergeOrder(allCommon, moved)).catch((e: any) => setLocalError(e?.message ?? '並び順を保存できませんでした'));
      return;
    }
    const all = [...folders].sort(cmpFolders).map(f => f.id);
    saveOrderSafe('folders', mergeOrder(all, moved));
  };

  // アナウンスを開いたとき(通知からの遷移など)は、そのノートが入っている並び(未確認 / 確認済み / 自分が出した)に合わせる。
  // 「確認しました」を押した直後は動かさない(開いたまま読み続けられるように、開いたときだけ合わせる)
  useEffect(() => {
    if (!selectedId || view.kind !== 'announce') return;
    const tab = (['unread', 'done', 'mine'] as const).find(t => annLists[t].some(n => n.id === selectedId));
    if (tab) { setAnnTab(tab); setAnnQuery(''); setAnnOwner(''); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, view.kind]);

  const selected = notes.find(n => n.id === selectedId) ?? null;
  // 共有されたノートを開いたら「開いた」と記録する(「NEW」「更新」の印が消える)
  const selectedIsNewShare = !!selectedId && (api.newShareIds.has(selectedId) || api.editedShareIds.has(selectedId));
  useEffect(() => {
    // 小さくたたんでいる間は、見ていないので記録しない(元に戻したときに記録する)
    if (selectedId && selectedIsNewShare && !minimized) void api.markShareSeen(selectedId);
  }, [selectedId, selectedIsNewShare, api.markShareSeen, minimized]);
  // どのノートも、開いたら「最後に開いた日時」を記録する(「最近開いたノート」の並びに使う)
  const selectedExists = !!selected;
  useEffect(() => {
    if (selectedId && selectedExists && !minimized) void api.markOpened(selectedId);
  }, [selectedId, selectedExists, api.markOpened, minimized]);
  const isOwner = !!selected && selected.owner === me.name;
  /** 本文を編集できるか(オーナー、または共同編集がオンのノート) */
  const canEdit = !!selected && (isOwner || selected.allowEdit || selected.editors.includes(me.name));
  const isEditing = !!selected && canEdit && editingId === selected.id;
  /** いまの「保存」が、共有フォルダへの申請になるか(新規の下書き / 開いているノートの編集) */
  const draftIsRequest = mustRequest && !!draft?.folderId && commonIds.has(draft.folderId);
  const editIsRequest = mustRequest && !!selected?.folderId && commonIds.has(selected.folderId);
  /** 開いているノートの目次(編集中は、書いている途中の本文から拾う) */
  const selectedOutlineBody = selected ? (isEditing && editDraft && editDraft.id === selected.id ? editDraft.body : selected.body) : '';
  const selectedOutline = useMemo(() => outlineOf(selectedOutlineBody), [selectedOutlineBody]);
  // 別のノートに移ったら、開いていた設定やメニューは閉じる
  const selectedNoteId = selected?.id ?? null;
  useEffect(() => { setSettingsOpen(false); setMoreOpen(false); setFolderOpen(false); setExpiryOpen(false); setMenuOpen(false); }, [selectedNoteId]);
  const [historyOpen, setHistoryOpen] = useState(false);
  /** 編集中に他の人がこのノートを更新していたときの「上書きしますか」確認 */
  const [overwriteConfirm, setOverwriteConfirm] = useState(false);
  // 開いているノート(または新規下書き)があるときだけ、一覧をたためる
  // ノートを開いていなくても、◀▶ でたためる
  const listFolded = listCollapsed;
  const foldersFolded = foldersCollapsed;
  // 開いていたノートを閉じた(削除など)ときは、自動でたたんでいたフォルダ欄を開き直す
  const hasOpenNote = !!selected || !!draft;
  useEffect(() => { if (!hasOpenNote) setFoldersCollapsed(false); }, [hasOpenNote]);
  const currentFolder = view.kind === 'folder' ? folders.find(f => f.id === view.folderId) ?? null : null;
  // 見ていたフォルダが無くなった(削除された・共有が取り消された)ら、マイノートの入口に戻す
  const viewFolderGone = view.kind === 'folder' && !loading && !currentFolder;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (viewFolderGone) setView(homeView()); }, [viewFolderGone]);
  // 「振り分け待ち」が空になったら(全部振り分けた)、項目ごと消えるので、マイノートの入口に戻す
  const waitingEmptied = view.kind === 'waiting' && !loading && waitingNotes.length === 0;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (waitingEmptied) setView(homeView()); }, [waitingEmptied]);

  // 選択中のノートが消えた(削除・非公開化など)ら選択解除
  useEffect(() => {
    if (selectedId && !notes.some(n => n.id === selectedId)) {
      endEdit();
      setSelectedId(null);
      setStep(s => (s === 'note' ? 'list' : s));
    }
  }, [notes, selectedId]);

  const shownError = localError || error;

  // ── 操作 ──────────────────────────────────────────────
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setLocalError(null);
    try { await fn(); } catch (e: any) { setLocalError(e?.message ?? '操作に失敗しました'); } finally { setBusy(false); }
  };

  /** 「新規ノート」: ここではまだ作成せず、空の下書きを開く */
  const handleNewNote = () => {
    if (draft) { foldPanes(); setStep('note'); return; }
    const folder = view.kind === 'folder' ? folders.find(f => f.id === view.folderId && (f.owner === me.name || contribIds.has(f.id))) : undefined;
    setLocalError(null);
    setSearch('');
    setSettingsOpen(false);
    setDraftExtraOpen(false);
    setDraftFolderOpen(false);
    setTagInput('');
    if (view.kind === 'shared' || view.kind === 'teamPinned' || view.kind === 'announce' || view.kind === 'myShared' || view.kind === 'waiting') setView(homeView());
    setSelectedId(null);
    endEdit();
    foldPanes();
    setDraft({
      title: '',
      body: '',
      folderId: folder?.id ?? null,
      // 自分のフォルダで作るノートは、いつも非公開で始まる(公開範囲は、ノートごとに選ぶ)
      visibility: 'private',
      sharedWith: [],
      // 共有フォルダで作るノートは、全員が編集できる
      ...(folder?.isCommon ? { allowEdit: true } : {}),
      tags: [],
      pinned: view.kind === 'pinned',
    });
    setStep('note');
  };

  /** 「保存」: ここで初めてノートを作成する */
  const handleSaveDraft = () => draft && run(async () => {
    const pendingTag = tagInput.trim().replace(/^#/, '');
    const tags = pendingTag && !draft.tags.includes(pendingTag) ? [...draft.tags, pendingTag] : draft.tags;
    if (!draft.title.trim() && !draft.body) {
      throw new Error('タイトルか本文を入力してから保存してください');
    }
    if (draft.expiresOn && draft.expiresOn < todayJst()) {
      throw new Error('自動で削除する日は、今日以降の日付を選んでください');
    }
    // 行き先の無いノートは作らない: フォルダに入れるか、共有する(公開範囲を「非公開」以外にする)かのどちらかが要る
    if (!draft.folderId && draft.visibility === 'private') {
      throw new Error('入れるフォルダを選ぶか、公開範囲を「非公開」以外にしてから保存してください');
    }
    if (draft.announce) {
      if (draft.visibility === 'private') {
        setSettingsOpen(true);
        throw new Error('アナウンスするには、公開範囲を「非公開」以外にしてください');
      }
      if (getRecipients({ owner: me.name, visibility: draft.visibility, sharedWith: draft.sharedWith }, users).length === 0) {
        throw new Error('アナウンスの対象者がいません。公開範囲を確認してください');
      }
    }
    // 共有フォルダに作るノートは、いつも「全員に公開・全員が編集できる」
    const inCommon = !!draft.folderId && commonIds.has(draft.folderId);
    // 管理者以外が共有フォルダに作るときは、ノートを作らずに申請する(管理者が反映すると、共有フォルダに出る)
    if (inCommon && mustRequest) {
      if (draft.announce) throw new Error('共有フォルダへの申請と、アナウンスは同時にできません。反映されてから、アナウンスしてください');
      await api.requestCommon({ kind: 'new', folderId: draft.folderId, title: draft.title, body: draft.body });
      setDraft(null);
      if (!recovered) clearBackup();
      setTagInput('');
      endEdit();
      setStep('list');
      setRequestsOpen(true);
      return;
    }
    const note = await api.addNote({
      title: draft.title,
      body: draft.body,
      folderId: draft.folderId,
      visibility: inCommon ? COMMON_NOTE_SHARE.visibility : draft.visibility,
      sharedWith: inCommon ? COMMON_NOTE_SHARE.sharedWith : draft.sharedWith,
      tags,
      pinned: draft.pinned,
      expiresOn: canExpire(draft) ? (draft.expiresOn || null) : null,
      allowEdit: inCommon ? true : !!draft.allowEdit && draft.visibility !== 'private',
    });
    let announceFailed = false;
    if (draft.announce) {
      // ノートは作成済みなので、アナウンスだけ失敗しても下書きには戻さない(二重に作らないため)
      try { await api.announce(note.id, { important: !!draft.announceImportant, due: draft.announceDue || null }); } catch { announceFailed = true; }
    }
    setDraft(null);
    if (!recovered) clearBackup();
    setTagInput('');
    setSearch('');
    endEdit();
    // 作ったノートが並んでいる場所(入れたフォルダ・自分が共有したノート)を開く
    setView(viewForOwn(note));
    setSelectedId(note.id);
    setStep('note');
    // 共有フォルダに作った: アナウンスを選んでいなければ、出すかどうかを聞く(管理者)
    if (inCommon && isAdminMe && !draft.announce) setCommonAnnounceAsk({ noteId: note.id, what: 'new' });
    if (announceFailed) throw new Error('ノートは保存しましたが、アナウンスに失敗しました。ノートを開いて、もう一度アナウンスしてください');
  });

  const draftDirty = !!draft && (
    !!draft.title.trim() || !!draft.body || draft.tags.length > 0 || !!tagInput.trim()
  );

  /** 既存ノートの編集中に、まだ「保存」していない変更があるか */
  const editDirty = !!selected && isEditing && !!editDraft && editDraft.id === selected.id && (
    editDraft.title !== selected.title ||
    editDraft.body !== selected.body ||
    editDraft.folderId !== selected.folderId ||
    editDraft.visibility !== selected.visibility ||
    editDraft.sharedWith.join('\n') !== selected.sharedWith.join('\n') ||
    editDraft.tags.join('\n') !== selected.tags.join('\n') ||
    !!tagInput.trim()
  );
  const hasUnsaved = draftDirty || editDirty;

  // 保存していない内容があるままタブを閉じる/リロードしようとしたら、ブラウザの確認を出す
  useEffect(() => {
    if (!hasUnsaved) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasUnsaved]);

  // ── 書きかけの控え(保存し忘れ・画面が閉じたときの保険) ──────────
  /** 前回開いたときに保存されないまま残った書きかけ(戻すか捨てるかを選んでもらう) */
  const [recovered, setRecovered] = useState<NoteBackup | null>(() => loadBackup(me.name));
  /** 今の書きかけを控えの形にする(書きかけが無ければ null) */
  const makeBackup = (): NoteBackup | null => {
    const savedAt = new Date().toISOString();
    if (draft) return { kind: 'new', draft, tagInput, savedAt };
    if (selected && isEditing && editDraft) {
      return { kind: 'edit', draft: editDraft, tagInput, baseUpdatedAt: selected.updatedAt, savedAt };
    }
    return null;
  };
  const clearBackup = () => storeBackup(me.name, null);
  // 入力のたびに(少し待ってから)控えを更新する。変更が無い状態に戻ったら控えも消す
  useEffect(() => {
    if (recovered) return;   // 前回の書きかけをどうするか決めるまでは、控えに触らない
    if (!draft && !editDraft) return;   // 保存・破棄で閉じたときは、その場で明示的に消している
    if (!hasUnsaved) { clearBackup(); return; }
    const t = window.setTimeout(() => storeBackup(me.name, makeBackup()), 600);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recovered, hasUnsaved, draft, editDraft, tagInput, me.name]);

  /** 控えから書きかけを戻す */
  const restoreBackup = (b: NoteBackup) => {
    setRecovered(null);
    setLocalError(null);
    setSearch('');
    setSettingsOpen(false);
    setTagInput('');   // タグの入力欄は外したので、書きかけのタグは引き継がない
    const folderOk = (id: string | null) => (id && (myFolders.some(f => f.id === id) || contribIds.has(id)) ? id : null);
    const target = b.kind === 'edit' ? notes.find(n => n.id === b.draft.id && (n.owner === me.name || n.allowEdit || n.editors.includes(me.name))) : undefined;
    if (b.kind === 'edit' && target) {
      setDraft(null);
      setView(viewForOwn(target));
      setSelectedId(target.id);
      setEditingId(target.id);
      setEditDraft({ ...b.draft, folderId: folderOk(b.draft.folderId) });
    } else {
      // 新規ノートの書きかけ。編集していた元のノートが見つからないときも、新規ノートとして戻す
      setSelectedId(null);
      endEdit();
      if (view.kind === 'shared' || view.kind === 'teamPinned' || view.kind === 'announce' || view.kind === 'myShared' || view.kind === 'waiting') setView(homeView());
      setDraft({
        title: b.draft.title,
        body: b.draft.body,
        folderId: folderOk(b.draft.folderId),
        visibility: b.draft.visibility,
        sharedWith: b.draft.sharedWith ?? [],
        tags: b.draft.tags ?? [],
        pinned: b.kind === 'new' ? !!b.draft.pinned : false,
        allowEdit: b.kind === 'new' ? !!b.draft.allowEdit : false,
      });
    }
    foldPanes();
    setStep('note');
  };

  /** 保存していない内容を捨てて別の操作をする。内容があるときは確認する */
  const guard = (fn: () => void) => {
    if (hasUnsaved) { setPendingAction(() => fn); return; }
    setDraft(null);
    fn();
  };
  const requestClose = () => guard(onClose);

  const addDraftTag = () => {
    const t = tagInput.trim().replace(/^#/, '');
    if (!t) return;
    setDraft(dr => (dr && !dr.tags.includes(t) ? { ...dr, tags: [...dr.tags, t] } : dr));
    setTagInput('');
  };

  const handleCopy = () => selected && run(async () => {
    const created = await api.copyToMine(selected);
    setSearch('');
    setView(viewForOwn(created));
    setSelectedId(created.id);
    beginEdit(created);
    foldPanes();
    setStep('note');
  });

  /** 選んだノートを、まとめて自分のフォルダへ移す(folderId が null なら「フォルダなし」に戻す) */
  const handleBulkMove = (folderId: string | null) => run(async () => {
    const list = notes.filter(n => picked.has(n.id) && n.owner === me.name);
    const targets = list.filter(n => (n.folderId ?? null) !== folderId);
    let failed = 0;
    for (const n of targets) {
      try { await api.saveNote(n.id, { folderId }); } catch { failed += 1; }
    }
    // 編集中のノートも移したときは、書きかけの側のフォルダもそろえる(あとの「保存」で元に戻らないように)
    setEditDraft(cur => (cur && targets.some(n => n.id === cur.id) ? { ...cur, folderId } : cur));
    setPicked(new Set());
    if (failed > 0) throw new Error(`${targets.length - failed}件を移動しました。${failed}件は移動できませんでした(もう一度お試しください)`);
    setBulkMsg(folderId ? `${list.length}件を「${folders.find(f => f.id === folderId)?.name ?? 'フォルダ'}」に移動しました` : `${list.length}件をフォルダから出しました`);
  });

  /** 選んだノートをまとめて削除する */
  const handleBulkDelete = () => run(async () => {
    const ids = notes.filter(n => picked.has(n.id) && n.owner === me.name).map(n => n.id);
    setBulkDeleteOpen(false);
    if (selectedId && ids.includes(selectedId)) { endEdit(); setSelectedId(null); setStep('list'); }
    let failed = 0;
    for (const id of ids) {
      try { await api.removeNote(id); } catch { failed += 1; }
    }
    setPicked(new Set());
    if (failed > 0) throw new Error(`${ids.length - failed}件を削除しました。${failed}件は削除できませんでした(もう一度お試しください)`);
    setSelectMode(false);
  });

  const handleDeleteNote = () => deleteNoteTarget && run(async () => {
    await api.removeNote(deleteNoteTarget.id);
    setDeleteNoteTarget(null);
    setStep('list');
  });

  const handleDeleteFolder = () => deleteFolderTarget && run(async () => {
    const id = deleteFolderTarget.id;
    await api.removeFolder(id);
    setDeleteFolderTarget(null);
    if (view.kind === 'folder' && (view.folderId === id || deleteFolderTarget.id === id)) setView(homeView());
  });

  const handleAnnounce = () => announceTarget && run(async () => {
    const expires = announceOpts.expires || '';
    const expiryOn = canExpire(announceTarget);
    if (expiryOn && expires && expires < todayJst()) throw new Error('自動で削除する日は、今日以降の日付を選んでください');
    await api.announce(announceTarget.id, { important: announceOpts.important, due: announceOpts.due || null });
    // 自動で削除する日を変えたときだけ、保存する
    if (expiryOn && expires !== (announceTarget.expiresOn ?? '')) await api.saveNote(announceTarget.id, { expiresOn: expires || null });
    setAnnounceTarget(null);
  });

  /** アナウンスの「確認しました」: 押すだけで確認済みにして、アナウンスの一覧から外す(ノートは開いたまま。「一覧に戻す」で戻せる) */
  const handleConfirmAnnounce = (n: Note) => run(() => api.hideAnnouncement(n.id));

  const patchEdit = (p: Partial<NoteEditDraft>) => setEditDraft(cur => (cur ? { ...cur, ...p } : cur));

  // 公開範囲・フォルダ: 編集中は下書きに、閲覧中はその場で保存する(本文の編集とは独立)
  const changeVisibility = (id: string, v: NoteVisibility, sh: string[]) => {
    // 共有フォルダに入っているノートは、いつも全員に公開(棚の中に、見えないノートを作らない)
    const cur = isEditing && editDraft && editDraft.id === id ? editDraft : notes.find(x => x.id === id);
    if (v !== 'public' && cur?.folderId && commonIds.has(cur.folderId)) {
      setLocalError('共有フォルダに入っているノートは、全員が見られます。公開範囲を変えるときは、先に共有フォルダから出してください(フォルダの欄で、ほかのフォルダか「フォルダなし」を選びます)');
      return;
    }
    if (isEditing) patchEdit({ visibility: v, sharedWith: sh });
    else api.editNote(id, { visibility: v, sharedWith: sh }, { immediate: true });
  };
  const applyFolder = (id: string, folderId: string | null, align?: { visibility: NoteVisibility; sharedWith: string[]; allowEdit?: boolean }) => {
    const { allowEdit, ...share } = align ?? {};
    if (isEditing) {
      patchEdit({ folderId, ...share });
      // 共同編集のオン・オフは、編集中の下書きには持っていないので、すぐに保存する
      if (allowEdit !== undefined) void api.saveNote(id, { allowEdit }).catch(() => undefined);
    } else api.editNote(id, { folderId, ...share, ...(allowEdit !== undefined ? { allowEdit } : {}) }, { immediate: true });
  };
  const sameShare = (a: { visibility: NoteVisibility; sharedWith: string[] }, b: { visibility: NoteVisibility; sharedWith: string[] }) =>
    a.visibility === b.visibility && [...a.sharedWith].sort().join('\n') === [...b.sharedWith].sort().join('\n');
  /**
   * ノートを共同フォルダ(ほかの人のフォルダ)に入れようとしたとき、公開範囲がフォルダと違えば、そろえるかを聞く。
   * 聞いたときは true を返す(このときは、答えを待つ)
   */
  const askContribPut = (target: 'draft' | string, folderId: string | null, current: { visibility: NoteVisibility; sharedWith: string[] }): boolean => {
    const folder = folderId && contribIds.has(folderId) ? folders.find(f => f.id === folderId) : undefined;
    // 共有フォルダに入れるときは、いつも確かめる(全員が見られて、全員が編集できるようになるので)
    if (!folder || (!folder.isCommon && sameShare(current, folder))) return false;
    setContribPut({ target, folder });
    return true;
  };
  const changeFolder = (id: string, folderId: string | null) => {
    const n = notes.find(x => x.id === id);
    if (mustRequest && n?.folderId && commonIds.has(n.folderId) && folderId !== n.folderId) {
      setLocalError('共有フォルダのノートを動かせるのは管理者だけです(動かしたいときは、管理者に頼んでください)');
      return;
    }
    const current = isEditing && editDraft && editDraft.id === id ? editDraft : n;
    if (current && askContribPut(id, folderId, current)) return;
    applyFolder(id, folderId);
  };
  /** 「そろえるか」に答えたとき */
  const confirmContribPut = (align: boolean) => {
    const put = contribPut;
    if (!put) return;
    setContribPut(null);
    // 管理者以外が、自分のノートを共有フォルダに入れるときは、動かさずに申請する
    if (mustRequest && put.folder.isCommon && put.target !== 'draft') {
      const id = put.target;
      const cur = isEditing && editDraft && editDraft.id === id ? editDraft : notes.find(x => x.id === id);
      if (!cur) return;
      void run(async () => {
        await api.requestCommon({ kind: 'add', noteId: id, folderId: put.folder.id, title: cur.title, body: cur.body });
        setRequestsOpen(true);
      });
      return;
    }
    const a = align ? (put.folder.isCommon ? COMMON_NOTE_SHARE : { visibility: put.folder.visibility, sharedWith: put.folder.sharedWith }) : undefined;
    if (put.target === 'draft') setDraft(cur => (cur ? { ...cur, folderId: put.folder.id, ...(a ?? {}) } : cur));
    else applyFolder(put.target, put.folder.id, a);
  };

  const addTag = () => {
    const t = tagInput.trim().replace(/^#/, '');
    if (!t) return;
    setEditDraft(cur => (cur && !cur.tags.includes(t) ? { ...cur, tags: [...cur.tags, t] } : cur));
    setTagInput('');
  };

  /** 編集中の「保存」: ここで初めて変更をDBに反映する(自動保存はしない) */
  const handleSaveEdit = (force = false) => selected && editDraft && run(async () => {
    const n = selected;
    const dr = editDraft;
    // 管理者以外が共有フォルダのノートを直したときは、書き換えずに申請する
    if (mustRequest && n.folderId && commonIds.has(n.folderId)) {
      if (dr.folderId !== n.folderId) throw new Error('共有フォルダのノートを動かせるのは管理者だけです');
      if (dr.title !== n.title || dr.body !== n.body) {
        await api.requestCommon({ kind: 'edit', noteId: n.id, title: dr.title, body: dr.body });
        setRequestsOpen(true);
      }
      if (!recovered) clearBackup();
      endEdit();
      setSettingsOpen(false);
      setTagInput('');
      return;
    }
    // 編集している間に他の人が内容を更新していたら、上書きする前に確かめる
    const changedByOther = dr.baseTitle !== undefined && dr.baseBody !== undefined &&
      (n.title !== dr.baseTitle || n.body !== dr.baseBody);
    if (!force && changedByOther) { setOverwriteConfirm(true); return; }
    const pendingTag = tagInput.trim().replace(/^#/, '');
    const tags = pendingTag && !dr.tags.includes(pendingTag) ? [...dr.tags, pendingTag] : dr.tags;
    const patch: NotePatch = {};
    if (dr.title !== n.title) patch.title = dr.title;
    if (dr.body !== n.body) patch.body = dr.body;
    if (dr.folderId !== n.folderId) patch.folderId = dr.folderId;
    if (dr.visibility !== n.visibility || dr.sharedWith.join('\n') !== n.sharedWith.join('\n')) {
      patch.visibility = dr.visibility;
      patch.sharedWith = dr.sharedWith;
    }
    if (tags.join('\n') !== n.tags.join('\n')) patch.tags = tags;
    if (Object.keys(patch).length > 0) await api.saveNote(n.id, patch);
    // 共有フォルダのノートの内容を直した(または共有フォルダへ入れた): アナウンスするかを聞く(管理者)
    if (isAdminMe && !!dr.folderId && commonIds.has(dr.folderId) && (patch.title !== undefined || patch.body !== undefined || patch.folderId !== undefined)) {
      setCommonAnnounceAsk({ noteId: n.id, what: 'edit' });
    }
    if (!recovered) clearBackup();
    endEdit();
    setSettingsOpen(false);
    setTagInput('');
  });

  /** 編集中の「キャンセル」: 変更を捨てて閲覧モードに戻る(未保存の変更があれば確認) */
  const cancelEdit = () => guard(() => { endEdit(); setSettingsOpen(false); setTagInput(''); });

  // ── スタイル ──────────────────────────────────────────
  const d = isDarkMode;
  const surface = d ? 'bg-[#1a2234] text-slate-200' : 'bg-white text-slate-700';
  const surface2 = d ? 'bg-[#141b2b]' : 'bg-slate-50';
  const border = d ? 'border-slate-700' : 'border-slate-200';
  const muted = d ? 'text-slate-400' : 'text-slate-500';
  const inputCls = `${d ? 'bg-slate-800 border-slate-600 text-slate-100 placeholder-slate-500' : 'bg-white border-slate-300 text-slate-800 placeholder-slate-400'} border rounded-md px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0193be]`;
  const hoverRow = d ? 'hover:bg-slate-700/60' : 'hover:bg-slate-200/70';
  const activeRow = d ? 'bg-[#0193be]/30 text-white' : 'bg-[#0193be]/15 text-[#01607a] font-semibold';

  const isViewActive = (v: View) =>
    !search.trim() && v.kind === view.kind && (v.kind !== 'folder' || (view.kind === 'folder' && v.folderId === view.folderId));

  const selectView = (v: View) => guard(() => {
    setListCollapsed(false);
    setView(v);
    setSearch('');
    setStep('list');
    setKindFilter('');
  });
  /** 左の欄の印(NEW・更新・コメント)を押したとき: 「共有されたノート」を開いて、その種類だけに絞る(もう一度押すと、絞り込みをやめる) */
  const pickShareKind = (k: ShareKind) => guard(() => {
    setListCollapsed(false);
    setKindFilter(cur => (view.kind === 'shared' && cur === k ? '' : k));
    setView({ kind: 'shared' });
    setSearch('');
    setStep('list');
  });

  // ── Ctrl+S(Mac は ⌘S)で保存 ──
  // 新規ノートを書いているとき・編集しているときだけ効く(それ以外では、ブラウザのふつうの動きのまま)
  const saveKeyRef = useRef<() => void>(() => {});
  saveKeyRef.current = () => {
    if (busy) return;
    if (draft) void handleSaveDraft();
    else if (isEditing) void handleSaveEdit();
  };
  const saveKeyActive = (!!draft || isEditing) && !minimized;
  useEffect(() => {
    if (!saveKeyActive) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveKeyRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saveKeyActive]);

  // ── Ctrl+M で新規ノート ──(Ctrl+N はブラウザが使うキーで、ページからは変えられない)
  // 書いている最中・編集中・ダイアログを開いている間は、何もしない(書きかけを消さないため)
  const newKeyRef = useRef<() => void>(() => {});
  newKeyRef.current = () => { handleNewNote(); };
  const newKeyActive = !draft && !isEditing && !minimized && !busy && !unavailable && !helpOpen
    && !folderDlg && !requestsOpen && !overwriteConfirm && !pendingAction && !deleteNoteTarget && !deleteFolderTarget && !bulkDeleteOpen && !announceTarget;
  useEffect(() => {
    if (!newKeyActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && e.code === 'KeyM') {
        e.preventDefault();
        newKeyRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newKeyActive]);

  // 中身は毎回作り直すが、部品そのもの(SideItem)は画面の外で1つだけ用意してある。
  // ここで部品を作ると、画面が描き直されるたびに左の欄のボタンが全部作り直されて、
  // 押している最中に描き直しが入ると、そのクリックが無かったことになる(連打すると効かないことがあった)
  const sideItemImpl = 
    ({ v, icon, label, count, badge, badgeAmber, newCount, kinds, depth = 0, gearSpace = 0, onAgain }: SideItemProps): React.ReactElement => {
    // 印(NEW・更新・コメント): 件数のある種類だけ出す。2種類以上あるときは、名前が切れないように名前の下の段に並べる
    const shown = (kinds ?? []).filter(k => shareKindCounts[k] > 0);
    const chips = shown.map(k => (
      <span
        key={k}
        role="button"
        tabIndex={0}
        data-share-kind={k}
        aria-pressed={activeKind === k}
        title={`${SHARE_KIND_STYLE[k].what}が${shareKindCounts[k]}件あります(押すと、その${shareKindCounts[k]}件だけを並べます)`}
        onClick={e => { e.stopPropagation(); pickShareKind(k); }}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); pickShareKind(k); } }}
        className={`${SHARE_KIND_STYLE[k].cls} text-[10px] font-bold rounded-full px-1.5 whitespace-nowrap ${activeKind === k ? 'ring-2 ring-offset-1 ring-[#0193be]' : ''}`}
      >{SHARE_KIND_STYLE[k].label} {shareKindCounts[k]}</span>
    ));
    return (
      <button
        onClick={() => {
          // サブフォルダのあるフォルダ: 選んでいるフォルダをもう一度押すと、サブフォルダを開閉する(PC の横並びのとき)
          if (onAgain && isViewActive(v) && !listCollapsed && !search.trim() && window.matchMedia('(min-width: 768px)').matches) { onAgain(); return; }
          selectView(v);
        }}
        className={`w-full flex items-center gap-2 ${gearSpace >= 2 ? 'pr-14' : gearSpace === 1 ? 'pr-8' : 'pr-2'} py-1.5 rounded-md text-sm text-left transition ${isViewActive(v) ? activeRow : hoverRow}`}
        style={{ paddingLeft: 8 + depth * 16 }}
      >
        <span className="flex-shrink-0">{icon}</span>
        <span className="truncate flex-1">
          {label}
          {chips.length > 1 && <span data-share-kinds className="flex flex-wrap gap-1 mt-0.5 mb-0.5">{chips}</span>}
        </span>
        {chips.length === 1 && chips}
        {badgeAmber ? <span data-pin-count className="bg-amber-500 text-white text-[10px] font-bold rounded-full px-1.5 min-w-[18px] text-center">{badgeAmber}</span> : null}
        {badge ? <span className="bg-red-500 text-white text-[10px] font-bold rounded-full px-1.5 min-w-[18px] text-center">{badge}</span> : null}
        {/* 自分あてに共有されて、まだ開いていないノートの件数 */}
        {newCount ? <span data-new-share-count title={`ほかの人に編集されたノートが${newCount}件あります`} className="bg-emerald-600 text-white text-[10px] font-bold rounded-full px-1.5 whitespace-nowrap">更新 {newCount}</span> : null}
        {/* 0件は数字を出さない(数字が並びすぎて見づらくなるため) */}
        {count !== undefined && count > 0 && !badge ? <span className={`text-xs ${isViewActive(v) ? '' : muted}`}>{count}</span> : null}
      </button>
    );
    };

  /** サブフォルダのあるフォルダの右はしに出す▼。押すと、フォルダを選ばずにサブフォルダだけ開閉できる */
  /** そのフォルダのサブフォルダを開いて見せているか(自分か、自分の下のフォルダが開いている) */
  const isFolderOpen = (f: NoteFolder) => !!openFolderId && (openFolderId === f.id || descendantFolderIds(folders, f.id).includes(openFolderId));
  /** サブフォルダの開閉を切り替える(閉じるときは、1つ上の階層は開いたままにする) */
  const toggleFolderOpen = (f: NoteFolder) => setOpenFolderId(isFolderOpen(f) ? (f.parentId && folders.some(x => x.id === f.parentId) ? f.parentId : null) : f.id);
  /** フォルダの深さ(一番上が0) */
  const folderDepth = (f: NoteFolder): number => { let dep = 0; let cur: NoteFolder | undefined = f; const seen = new Set<string>(); while (cur?.parentId && !seen.has(cur.id)) { seen.add(cur.id); const p: NoteFolder | undefined = folders.find(x => x.id === cur!.parentId); if (!p) break; dep += 1; cur = p; } return dep; };
  const subArrow = (f: NoteFolder, active: boolean): React.ReactNode => {
    const open = isFolderOpen(f);
    return (
      <button
        type="button"
        data-subfolder-toggle={f.id}
        aria-expanded={open}
        aria-label={open ? 'サブフォルダを閉じる' : 'サブフォルダを開く'}
        title={open ? 'サブフォルダを閉じます' : 'サブフォルダを開きます'}
        onClick={() => toggleFolderOpen(f)}
        className={`absolute right-1 top-1/2 -translate-y-1/2 w-6 h-6 inline-flex items-center justify-center rounded-md ${active ? '' : muted} ${d ? 'hover:bg-white/15' : 'hover:bg-black/10'}`}
      ><AccordionArrow open={open} size={11} /></button>
    );
  };

  /** フォルダの歯車と、押すと出るメニュー(サブフォルダ・設定・削除)。pos: 歯車の位置と大きさ */
  const folderGear = (f: NoteFolder, depth: number, pos: string): React.ReactNode => (
            <>
              <button
                data-folder-gear
                onClick={() => setFolderMenuId(id => (id === f.id ? null : f.id))}
                title="フォルダの設定(サブフォルダ・名前・削除)"
                aria-label="フォルダの設定"
                aria-expanded={folderMenuId === f.id}
                className={`${pos} inline-flex items-center justify-center rounded-md transition ${d ? 'hover:bg-white/15' : 'hover:bg-black/10'}`}
              ><NoteIcon name="settings" className="text-base" /></button>
              {folderMenuId === f.id && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setFolderMenuId(null)} />
                  <div data-folder-menu className={`absolute right-0 top-full mt-1 z-40 w-48 rounded-lg border shadow-xl py-1 text-sm ${d ? 'bg-[#1a2234] border-slate-600 text-slate-200' : 'bg-white border-slate-200 text-slate-700'}`}>
                    {depth < MAX_FOLDER_DEPTH && (
                      <button data-folder-add-sub className={`w-full text-left px-3 py-2 flex items-center gap-2 ${hoverRow}`} onClick={() => { setFolderMenuId(null); setFolderDlg({ mode: 'create', parent: f }); }}>
                        <PlusIcon className="w-4 h-4" />サブフォルダを作る
                      </button>
                    )}
                    <button className={`w-full text-left px-3 py-2 flex items-center gap-2 ${hoverRow}`} onClick={() => { setFolderMenuId(null); setFolderDlg({ mode: 'edit', folder: f }); }}>
                      <NoteIcon name="settings" className="text-base" />名前を変える
                    </button>
                    <button className="w-full text-left px-3 py-2 flex items-center gap-2 text-red-500 hover:bg-red-500/10" onClick={() => { setFolderMenuId(null); setDeleteFolderTarget(f); }}>
                      <TrashIcon className="w-4 h-4" />このフォルダを削除
                    </button>
                  </div>
                </>
              )}
            </>
  );

  const renderFolder = (f: NoteFolder, depth: number): React.ReactNode => {
    const active = isViewActive({ kind: 'folder', folderId: f.id });
    const kids = childrenOf(f.id);
    const sideGear = active && listFolded;
    return (
      <React.Fragment key={f.id}>
        <div
          data-reorder-folder={f.id}
          className={`relative ${dragCls('folders', f.id)}`}
          {...dragProps(depth === 0 ? 'folders:mine-top' : `folders:child:${f.parentId}`, f.id, moveFolder(depth === 0 ? mineTopFolders : childrenOf(f.parentId ?? '')))}
        >
          {dropLine(f.id)}
          <SideItem impl={sideItemImpl}
            v={{ kind: 'folder', folderId: f.id }}
            icon={<NoteIcon name="folder" />}
            label={<>{f.name}{false && <VisibilityIcon visibility={f.visibility} />}{api.contributorsAvailable && f.contributors.length > 0 && <span data-folder-contrib-mark title="共同フォルダ(ほかの人も、ノートを入れられます)"> <NoteIcon name="users" /></span>}</>}
            count={folderNoteCount(f.id)}
            depth={depth}
            gearSpace={Number(sideGear) + Number(kids.length > 0)}
            onAgain={kids.length > 0 ? () => toggleFolderOpen(f) : undefined}
          />
          {/* 歯車は、ふだんは一覧の見出しに出す。一覧をたたんでいるあいだだけ、選んでいるフォルダの右はしに出す */}
          {sideGear && <span className="hidden md:contents">{folderGear(f, depth, `absolute ${kids.length > 0 ? 'right-7' : 'right-1'} top-1/2 -translate-y-1/2 w-6 h-6`)}</span>}
          {kids.length > 0 && subArrow(f, active)}
        </div>
        {/* サブフォルダ: フォルダを選ぶと、アコーディオンで開く */}
        {kids.length > 0 && (
          <NoteAccordion open={isFolderOpen(f)}>
            <div data-subfolders={f.id}>{kids.map(c => renderFolder(c, depth + 1))}</div>
          </NoteAccordion>
        )}
      </React.Fragment>
    );
  };

  /** 共有フォルダの1行(見るだけ。名前の変更や削除はできない) */
  const renderSharedFolder = (f: NoteFolder, depth: number): React.ReactNode => {
    const kids = sharedChildrenOf(f.id);
    return (
    <React.Fragment key={f.id}>
      <div
        data-shared-folder={f.id}
        data-reorder-folder={f.id}
        title={f.isCommon ? (mustRequest ? '共有フォルダ(全員が見られます。ノートを作る・入れる・直すときは、管理者に申請します)' : '共有フォルダ(全員が見られて、だれでも自分のノートを入れられます)') : contribIds.has(f.id) ? `${f.owner} さんの共同フォルダ(あなたも、自分のノートを入れられます)` : `${f.owner} さんが共有しているフォルダ`}
        className={`relative ${f.isCommon && commonOrderOn && !isAdminMe ? '' : dragCls('folders', f.id)}`}
        {...(depth === 0
          ? (f.isCommon ? dragProps(commonOrderOn ? 'folders:common-top' : 'folders:shared-common-top', f.id, moveFolder(commonTopFolders, true)) : api.shownFolders.get(f.id) === 'mine'
            ? dragProps('folders:mine-top', f.id, moveFolder(mineTopFolders))
            : dragProps('folders:shared-top', f.id, moveFolder(shownSharedFolders)))
          : dragProps(f.isCommon && commonOrderOn ? `folders:common-child:${f.parentId}` : `folders:child:${f.parentId}`, f.id, moveFolder(sharedChildrenOf(f.parentId ?? ''), !!f.isCommon)))}
      >
        {dropLine(f.id)}
        <SideItem impl={sideItemImpl}
          v={{ kind: 'folder', folderId: f.id }}
          icon={<NoteIcon name={depth === 0 ? 'folder-open' : 'folder'} />}
          label={f.isCommon ? f.name : contribIds.has(f.id) ? <>{f.name} <span data-folder-contrib-mark><NoteIcon name="users" /></span></> : f.name}
          count={sharedFolderNoteCount(f.id)}
          depth={depth}
          gearSpace={Number(!!f.isCommon && isAdminMe && listFolded && isViewActive({ kind: 'folder', folderId: f.id })) + Number(kids.length > 0)}
          onAgain={kids.length > 0 ? () => toggleFolderOpen(f) : undefined}
        />
        {/* 共有フォルダは、管理者なら設定できる(歯車は、ふだんは一覧の見出しに出す。一覧をたたんでいるあいだだけ、ここに出す) */}
        {!!f.isCommon && isAdminMe && listFolded && isViewActive({ kind: 'folder', folderId: f.id }) && (
          <span className="hidden md:contents">{folderGear(f, depth, `absolute ${kids.length > 0 ? 'right-7' : 'right-1'} top-1/2 -translate-y-1/2 w-6 h-6`)}</span>
        )}
        {kids.length > 0 && subArrow(f, isViewActive({ kind: 'folder', folderId: f.id }))}
      </div>
      {kids.length > 0 && (
        <NoteAccordion open={isFolderOpen(f)}>
          <div data-subfolders={f.id}>{kids.map(c => renderSharedFolder(c, depth + 1))}</div>
        </NoteAccordion>
      )}
    </React.Fragment>
    );
  };

  const viewTitle = (() => {
    if (search.trim()) return `検索結果「${search.trim()}」`;
    switch (view.kind) {
      case 'recent': return <><NoteIcon name="clock" /> 最近開いたノート</>;
      case 'pinned': return <><NoteIcon name="star" /> ピン留め</>;
      case 'waiting': return <><NoteIcon name="inbox" /> 振り分け待ち</>;
      case 'myShared': return <><NoteIcon name="users" /> 自分が共有したノート</>;
      case 'announce': return <><NoteIcon name="megaphone" /> アナウンス</>;
      case 'shared': return <><NoteIcon name="globe" /> 共有されたノート</>;
      case 'teamPinned': return <><NoteIcon name="star" /> ピン留め(チームノート)</>;
      case 'folder': return <><NoteIcon name="folder" /> {currentFolder?.name ?? 'フォルダ'}</>;
    }
  })();

  const unreadIdSet = new Set(unreadAnnouncements.map(n => n.id));
  const renderNoteRow = (n: Note) => {
    const preview = plainOf(n).replace(/\s+/g, ' ').slice(0, 70);
    const mine = n.owner === me.name;
    const unread = unreadIdSet.has(n.id);
    const active = n.id === selectedId;
    // 自分が出したアナウンスは「何人中何人が確認したか」を一覧にも出す
    let announceText = 'アナウンス';
    if (n.isAnnouncement && mine) {
      const recipients = getRecipients(n, users);
      const readNames = new Set(reads.filter(r => r.noteId === n.id).map(r => r.userName));
      announceText = `アナウンス中 ${recipients.filter(name => readNames.has(name)).length}/${recipients.length}`;
    }
    const visibilityText = n.visibility === 'members' ? sharedLabel(n.sharedWith)
      : n.visibility === 'private' ? '非公開'
      : n.visibility === 'public' ? '全員'
      : VISIBILITY_LABELS[n.visibility];
    // 選択中のノートをもう一度押すと、目次(見出しの一覧)を開閉する。編集中は、書いている途中の本文から拾う
    const showing = active && !draft;
    const outlineOpen = showing && outlineOpenId === n.id;
    const outline = showing ? selectedOutline : outlineOfNote(n.id, n.body);
    const hasOutline = outline.length > 0;
    /** ▼を押したとき: 開いているノートなら開閉、ほかのノートなら、そのノートを開いて目次も開く */
    const toggleOutline = () => {
      if (showing) { setOutlineOpenId(cur => (cur === n.id ? null : n.id)); return; }
      guard(() => { endEdit(); setSelectedId(n.id); setOutlineOpenId(n.id); foldPanes(); setStep('note'); });
    };
    return (
      <React.Fragment key={n.id}>
      <div
        data-reorder-note={n.id}
        className={`relative ${dragCls('notes', n.id)}`}
        {...dragProps(inCommonView ? 'notes:common' : `notes:${pinnedForMe(n) ? 'pinned' : 'normal'}`, n.id, moveNote)}
      >
      {dropLine(n.id)}
      <button
        data-note-row={n.id}
        aria-expanded={showing ? outlineOpen : undefined}
        title={showing ? (outlineOpen ? 'もう一度押すと、目次を閉じます' : 'もう一度押すと、目次(見出しの一覧)を開きます') : undefined}
        onClick={() => {
          if (selectMode) { if (mine) togglePick(n.id); return; }
          if (showing && step === 'note') { setOutlineOpenId(cur => (cur === n.id ? null : n.id)); return; }
          guard(() => { endEdit(); setSelectedId(n.id); foldPanes(); setStep('note'); });
        }}
        aria-pressed={selectMode && mine ? picked.has(n.id) : undefined}
        className={`w-full text-left pl-[9px] pr-3 py-2.5 border-b ${border} border-l-[3px] transition ${
          selectMode
            ? (picked.has(n.id) ? `${d ? 'bg-[#0193be]/25' : 'bg-[#0193be]/10'} border-l-[#0193be]` : `border-l-transparent ${mine ? hoverRow : 'opacity-45 cursor-not-allowed'}`)
            : active ? `${d ? 'bg-[#0193be]/25' : 'bg-[#0193be]/10'} border-l-[#0193be]` : `border-l-transparent ${hoverRow}`}`}
      >
        {/* 1行目: タイトル(濃く) と 日付(右端に薄く)。見出しのあるノートは、右上の▼のぶんだけ右を空ける */}
        <div className={`flex items-baseline gap-1.5 ${hasOutline ? 'md:pr-6' : ''}`}>
          {selectMode && (
            <span
              data-note-pick={mine ? (picked.has(n.id) ? 'on' : 'off') : 'disabled'}
              aria-hidden="true"
              title={mine ? undefined : 'ほかの人が作ったノートは、選べません'}
              className={`self-center flex-shrink-0 inline-flex items-center justify-center w-4 h-4 rounded border text-[11px] leading-none font-bold ${
                !mine ? (d ? 'border-slate-600 bg-slate-700/60' : 'border-slate-300 bg-slate-200')
                  : picked.has(n.id) ? 'border-[#0193be] bg-[#0193be] text-white' : (d ? 'border-slate-400 bg-transparent' : 'border-slate-400 bg-white')}`}
            >{mine && picked.has(n.id) ? '✓' : ''}</span>
          )}
          {pinnedForMe(n) && <span data-pin-mark {...(n.owner !== me.name ? { 'data-check-later-mark': '' } : {})} className="text-amber-500 text-xs" title={n.owner === me.name ? 'ピン留めしているノートです' : 'ピン留めしているノートです(ノートを開いて、★をもう一度押すと外せます)'}>★</span>}
          <span className={`truncate flex-1 text-sm font-semibold ${n.title ? '' : muted}`}>{n.title || '(無題)'}</span>
          {(api.commentInfo.unseen[n.id] ?? 0) > 0 && (
            <span data-comment-dot className="self-center flex-shrink-0 w-2 h-2 rounded-full bg-[#0193be]" title={`まだ見ていないコメントが${api.commentInfo.unseen[n.id]}件あります`} aria-label="まだ見ていないコメントがあります" />
          )}
          {(() => {
            const k = api.pendingEditRequests.filter(r => r.noteId === n.id).length;
            return k > 0 && (
              <span data-edit-request-count className="bg-violet-600 text-white text-[10px] font-bold rounded-full px-1.5 whitespace-nowrap" title={`共同編集の申請が${k}件入っています(ノートを開くと承認できます)`}>申請 {k}</span>
            );
          })()}
          {api.newShareIds.has(n.id) && (
            <span data-new-share className="bg-[#0193be] text-white text-[10px] font-bold rounded-full px-1.5 whitespace-nowrap" title="あなたあてに共有されて、まだ開いていないノートです">NEW</span>
          )}
          {api.editedShareIds.has(n.id) && (
            <span data-edited-share className="bg-emerald-600 text-white text-[10px] font-bold rounded-full px-1.5 whitespace-nowrap" title={`前に開いたあとで、${n.contentUpdatedBy || n.owner}さんが内容を編集しました(ノートを開くと、この印は消えます)`}>更新</span>
          )}
          {n.expiresOn && n.isAnnouncement && (
            <span data-expiry-chip className="self-center flex-shrink-0 text-[10px] font-bold rounded-full px-1.5 whitespace-nowrap border border-rose-400 text-rose-500" title={`${formatAnnounceDue(n.expiresOn)} を過ぎると、自動で削除されます`}>{expiryLabel(n.expiresOn)}</span>
          )}
          {n.expiresOn && !n.isAnnouncement && (
            <span data-expiry-mark className="self-center flex-shrink-0 text-xs text-rose-500" title={`${formatAnnounceDue(n.expiresOn)} を過ぎると、自動で削除されます`} aria-label="自動で削除される日が決まっています"><NoteIcon name="clock" /></span>
          )}
          {unread && <AnnounceBadges note={n} />}
          {unread && <span className="bg-red-500 text-white text-[10px] font-bold rounded-full px-1.5 whitespace-nowrap">未確認</span>}
          <span className={`text-[11px] whitespace-nowrap ${muted}`}>{fmtDate(isAnnounceView && n.announcedAt ? n.announcedAt : n.updatedAt)}</span>
        </div>
        {/* 2行目: 本文の出だし(中くらいの濃さ)。フォルダの中を見ているときは出さない(題だけで探せるように、行を詰める)。検索中は出す */}
        {!(view.kind === 'folder' && !search.trim()) && (
          <div data-note-preview className={`text-xs mt-0.5 truncate ${d ? 'text-slate-300' : 'text-slate-600'}`}>{preview || '(本文なし)'}</div>
        )}
        {/* 3行目: 補足(薄く)。アイコンだけでなく、ことばも添える */}
        <div className={`text-[11px] mt-1 flex items-center gap-2.5 whitespace-nowrap overflow-hidden ${muted}`}>
          {n.isAnnouncement && !unread && <span><NoteIcon name="megaphone" /> {announceText}</span>}
          <span title={VISIBILITY_LABELS[n.visibility]}><VisibilityIcon visibility={n.visibility} /> {visibilityText}</span>
          {!mine && <span className="truncate"><NoteIcon name="user" /> {n.owner}</span>}
          {(api.commentInfo.counts[n.id] ?? 0) > 0 && (
            <span data-comment-count title={`コメント ${api.commentInfo.counts[n.id]}件`}>💬 {api.commentInfo.counts[n.id]}</span>
          )}
        </div>
      </button>
      {/* 見出しのあるノートには、右上に▼を出す(フォルダ欄の ◀▶ と同じ三角)。
          開くときも閉じるときも、先に目次が伸び縮みして、そのあとで▼が180度まわる */}
      {hasOutline && (
        <button
          type="button"
          data-outline-toggle={n.id}
          aria-expanded={outlineOpen}
          aria-label={outlineOpen ? '目次を閉じる' : '目次(見出しの一覧)を開く'}
          title={outlineOpen ? '目次を閉じます' : '目次(見出しの一覧)を開きます'}
          onClick={toggleOutline}
          className={`hidden md:inline-flex absolute right-1 top-1 items-center justify-center w-7 h-7 rounded-md ${muted} ${d ? 'hover:bg-white/10' : 'hover:bg-[#0193be]/15'}`}
        >
          <svg viewBox="0 0 10 10" width="16" height="16" aria-hidden="true" className="note-outline-arrow"
            style={{ transform: outlineOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: `transform ${OUTLINE_SPIN_MS}ms ease-out ${OUTLINE_SLIDE_MS}ms` }}>
            <path d="M1 2 L9 2 L5 8 Z" fill="currentColor" />
          </svg>
        </button>
      )}
      </div>
      {/* 目次(アコーディオン): 高さをなめらかに変えて開閉する。閉じているあいだは押せない・読み上げない */}
      {(showing || hasOutline) && (
        <div
          data-note-outline={n.id}
          data-open={outlineOpen ? 'true' : 'false'}
          aria-hidden={!outlineOpen}
          {...(outlineOpen ? {} : { inert: true })}
          style={{ display: 'grid', gridTemplateRows: outlineOpen ? '1fr' : '0fr', transition: `grid-template-rows ${OUTLINE_SLIDE_MS}ms ease` }}
        >
        <div style={{ overflow: 'hidden', minHeight: 0 }}>
        <div className={`border-b ${border} border-l-[3px] border-l-[#0193be] ${d ? 'bg-[#0193be]/10' : 'bg-[#0193be]/5'} py-1.5 max-h-80 overflow-y-auto`}>
          {outline.length === 0 ? (
            <div className={`px-3 py-1.5 text-xs ${muted}`}>見出しがありません(編集で「大見出し」「小見出し」を付けると、ここに並びます)</div>
          ) : outline.map(h => (
            <button
              key={h.index}
              type="button"
              data-outline-level={h.level}
              onClick={() => { jumpToHeading(h.index); }}
              title={`「${h.text}」へ移動`}
              className={`block w-full text-left truncate py-1.5 pr-3 leading-snug ${h.level === 2 ? 'pl-3 text-sm font-semibold' : 'pl-7 text-[13px]'} ${d ? 'text-slate-200 hover:bg-white/10' : 'text-slate-700 hover:bg-[#0193be]/15'}`}
            >
              <span className="text-[#0193be] mr-1">{h.level === 2 ? '▸' : '・'}</span>{h.text}
            </button>
          ))}
        </div>
        </div>
        </div>
      )}
      </React.Fragment>
    );
  };

  // ── 本文ペイン ─────────────────────────────────────────
  const renderDraftPane = (dr: NoteDraft) => {
    const patch = (p: Partial<NoteDraft>) => setDraft(cur => (cur ? { ...cur, ...p } : cur));
    // 「アナウンス・共同編集など」で、今オンにしている物の数(共有フォルダの中は、共同編集がいつもオンなので数えない)
    const draftInCommon = !!dr.folderId && commonIds.has(dr.folderId);
    const extraOn = Number(!!dr.announce) + Number(!!dr.allowEdit && !draftInCommon);
    // 何かオンにしていても、たためる(たたんでいるあいだは、ボタンに「◯件オン」と出る)
    const extraOpen = draftExtraOpen;
    // ── フォルダの欄: 一番上のフォルダだけを並べ、サブフォルダは親を押すと開く ──
    const draftFolder = dr.folderId ? folders.find(f => f.id === dr.folderId) : undefined;
    const needPlace = !dr.folderId && dr.visibility === 'private';
    const pickDraftFolder = (id: string | null) => { if (!askContribPut('draft', id, dr)) patch({ folderId: id }); };
    const openDraftFolders = () => {
      // 開くときは、今選んでいるフォルダまでの道すじを開いておく
      if (!draftFolderOpen) {
        const open = new Set<string>();
        let cur = draftFolder;
        while (cur?.parentId && !open.has(cur.parentId)) { open.add(cur.parentId); cur = folders.find(f => f.id === cur!.parentId); }
        setDraftFolderExpanded(open);
        setSettingsOpen(false);
      }
      setDraftFolderOpen(o => !o);
    };
    /** 深さつきの並び(親 → 子の順)から、開いている所だけを行にする */
    const draftFolderRows = (list: { folder: NoteFolder; depth: number }[], suffix?: (f: NoteFolder) => React.ReactNode): React.ReactNode[] => {
      const rows: React.ReactNode[] = [];
      let hideBelow = Infinity;   // この深さより深い行は、親が閉じているので出さない
      list.forEach(({ folder, depth }, i) => {
        if (depth > hideBelow) return;
        hideBelow = Infinity;
        const hasKids = (list[i + 1]?.depth ?? -1) > depth;
        const expanded = draftFolderExpanded.has(folder.id);
        if (hasKids && !expanded) hideBelow = depth;
        const on = dr.folderId === folder.id;
        rows.push(
          <button
            key={folder.id}
            type="button"
            data-draft-folder-choice={folder.id}
            aria-pressed={on}
            aria-expanded={hasKids ? expanded : undefined}
            title={hasKids ? 'このフォルダを選びます。もう一度押すと、サブフォルダを開閉します' : 'このフォルダを選びます'}
            onClick={() => {
              if (hasKids) {
                // サブフォルダのあるフォルダ: 選んで、中を開く(選んであるときは、開閉だけ切り替える)
                setDraftFolderExpanded(prev => { const next = new Set(prev); if (on && next.has(folder.id)) next.delete(folder.id); else next.add(folder.id); return next; });
                if (!on) pickDraftFolder(folder.id);
                return;
              }
              if (!on) pickDraftFolder(folder.id);
              setDraftFolderOpen(false);
            }}
            className={`w-full flex items-center gap-2 py-1.5 pr-2 rounded-md text-sm text-left transition ${on ? activeRow : hoverRow}`}
            style={{ paddingLeft: 8 + depth * 16 }}
          >
            <span className="flex-shrink-0"><NoteIcon name="folder" /></span>
            <span className="truncate flex-1">{folder.name}{suffix?.(folder)}</span>
            {on && <span className="text-xs flex-shrink-0">選択中</span>}
            {hasKids && <AccordionArrow open={expanded} size={10} />}
          </button>
        );
      });
      return rows;
    };
    return (
      <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
        {/* 未保存バー */}
        <div className={`sticky top-0 z-20 px-4 py-2.5 flex items-center gap-2 border-b ${d ? 'bg-amber-900/40 border-amber-700' : 'bg-amber-50 border-amber-300'}`}>
          <span className="text-sm font-bold text-amber-600 flex-1 min-w-0 truncate"><NoteIcon name="file-text" /> 新規ノート<span className={`ml-2 text-xs font-normal ${muted}`}>まだ保存されていません</span></span>
          <button
            onClick={() => guard(() => setStep('list'))}
            disabled={busy}
            className={`text-sm px-3 py-1.5 rounded-md border ${border} ${hoverRow} disabled:opacity-50`}
          >キャンセル</button>
          <button
            onClick={handleSaveDraft}
            disabled={busy}
            className="text-sm px-5 py-1.5 rounded-md font-bold text-white bg-[#0193be] hover:bg-[#017a9c] disabled:opacity-50"
           title="保存(Ctrl+S)">{busy ? (draftIsRequest ? '申請中…' : '保存中…') : <>{draftIsRequest ? '申請する' : '保存'}<KeyHint>Ctrl+S</KeyHint></>}</button>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex items-start gap-2">
            <input
              value={dr.title}
              onChange={e => patch({ title: e.target.value })}
              placeholder="タイトル"
              autoFocus
              className={`flex-1 text-xl font-bold bg-transparent border-b-2 ${border} focus:border-[#0193be] focus:outline-none py-1`}
            />
            <button
              onClick={() => patch({ pinned: !dr.pinned })}
              title={dr.pinned ? 'ピン留めを外す' : 'ピン留め'}
              className={`text-xl px-1 ${dr.pinned ? 'text-amber-500' : muted}`}
            >{dr.pinned ? '★' : '☆'}</button>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <button
              onClick={() => setSettingsOpen(o => !o)}
              title="このノートを誰が見られるかを選びます"
              className={`inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-full border transition ${settingsOpen ? 'border-[#0193be] bg-[#0193be]/10 text-[#0193be]' : `${border} ${hoverRow}`}`}
            >
              <span className={`text-xs ${muted}`}>公開範囲</span>
              <span className="font-bold"><VisibilityIcon visibility={dr.visibility} /> {VISIBILITY_LABELS[dr.visibility]}{dr.visibility === 'members' ? `(${sharedLabel(dr.sharedWith)})` : ''}</span>
              <AccordionArrow open={settingsOpen} />
            </button>
            <button
              type="button"
              data-draft-folder={dr.folderId ?? ''}
              onClick={openDraftFolders}
              aria-expanded={draftFolderOpen}
              title="このノートを入れるフォルダを選びます"
              className={`inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-full border transition ${draftFolderOpen ? 'border-[#0193be] bg-[#0193be]/10 text-[#0193be]' : needPlace ? 'border-amber-500' : `${border} ${hoverRow}`}`}
            >
              <span className={`text-xs ${muted}`}>フォルダ</span>
              <span className="font-bold truncate max-w-[12rem]"><NoteIcon name="folder" /> {draftFolder?.name ?? (dr.visibility === 'private' ? '選んでください' : '入れない')}</span>
              <AccordionArrow open={draftFolderOpen} />
            </button>
            <button
              data-draft-extra-toggle
              onClick={() => setDraftExtraOpen(o => !o)}
              aria-expanded={extraOpen}
              title="アナウンスする・共同編集にする、を決められます(決めなくてもかまいません。あとからでも変えられます)"
              className={`inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-full border transition ${extraOpen ? 'border-[#0193be] bg-[#0193be]/10 text-[#0193be]' : `${border} ${hoverRow}`}`}
            >
              <span>アナウンス・共同編集</span>
              {extraOn > 0 && <span className="text-xs font-bold">{extraOn}件オン</span>}
              <AccordionArrow open={extraOpen} />
            </button>
          </div>
          {needPlace && (
            <div data-draft-place-hint className={`text-xs ${d ? 'text-amber-300' : 'text-amber-700'}`}>
              保存するには、入れる<b>フォルダ</b>を選ぶか、<b>公開範囲</b>を「非公開」以外にします(どちらかで保存できます)。
            </div>
          )}

          <NoteAccordion open={draftFolderOpen} gap={12}>
            <div data-draft-folder-choices className={`rounded-lg border ${border} ${surface2} p-3 space-y-2`}>
              <div className={`text-xs ${muted}`}>このノートを入れるフォルダを選びます。サブフォルダのあるフォルダは、押すと中が開きます。</div>
              <div className="max-h-64 overflow-y-auto space-y-0.5">
                <button
                  type="button"
                  data-draft-folder-new
                  onClick={() => { setDraftFolderOpen(false); setFolderDlg({ mode: 'create', parent: null, forDraft: true }); }}
                  className={`w-full flex items-center gap-2 py-1.5 px-2 rounded-md text-sm text-left transition ${hoverRow}`}
                ><PlusIcon className="w-4 h-4 flex-shrink-0" /><span>新しいフォルダを作る…</span></button>
                {dr.folderId && dr.visibility !== 'private' && (
                  <button
                    type="button"
                    data-draft-folder-none
                    onClick={() => { patch({ folderId: null }); setDraftFolderOpen(false); }}
                    className={`w-full flex items-center gap-2 py-1.5 px-2 rounded-md text-sm text-left transition ${hoverRow}`}
                  ><NoteIcon name="inbox" /><span>フォルダに入れない</span></button>
                )}
                {draftFolderRows(flatFolders)}
                {contribFlat.some(x => x.folder.isCommon) && (
                  <div className={`pt-2 mt-1 border-t ${border} text-[11px] font-bold ${muted}`}>共有フォルダ(入れると、全員が見られます)</div>
                )}
                {draftFolderRows(contribFlat.filter(x => x.folder.isCommon))}
                {contribFlat.some(x => !x.folder.isCommon) && (
                  <div className={`pt-2 mt-1 border-t ${border} text-[11px] font-bold ${muted}`}>共同フォルダ(ほかの人のフォルダ)</div>
                )}
                {draftFolderRows(contribFlat.filter(x => !x.folder.isCommon), f => <span className={`ml-1.5 text-xs ${muted}`}>{f.owner} さん</span>)}
              </div>
            </div>
          </NoteAccordion>

          <NoteAccordion open={settingsOpen} gap={12}>
            <div className={`rounded-lg border ${border} ${surface2} p-3 space-y-2`}>
              <div className={`text-xs ${muted}`}>このノートを誰が見られるかを選びます。「保存」を押すと反映されます。</div>
              <NoteVisibilityPicker
                visibility={dr.visibility}
                sharedWith={dr.sharedWith}
                users={users}
                owner={me.name}
                isDarkMode={d}
                onChange={(v: NoteVisibility, sh: string[]) => patch({ visibility: v, sharedWith: sh })}
              />
            </div>
          </NoteAccordion>

          <NoteAccordion open={extraOpen} gap={12}>
          <div data-draft-extra className="space-y-3">
          {(() => {
            const count = dr.visibility === 'private' ? 0 : getRecipients({ owner: me.name, visibility: dr.visibility, sharedWith: dr.sharedWith }, users).length;
            return (
              <>
              <label className={`rounded-lg border px-3 py-2 flex flex-wrap items-center gap-x-2 gap-y-1 cursor-pointer ${dr.announce ? (d ? 'border-amber-600 bg-amber-900/20' : 'border-amber-300 bg-amber-50') : `${border} ${surface2}`}`}>
                <input
                  type="checkbox"
                  checked={!!dr.announce}
                  onChange={ev => {
                    const on = ev.target.checked;
                    patch({ announce: on });
                    // 「自分だけ」のままではアナウンスできないので、公開範囲を選ぶ欄を開く
                    if (on && dr.visibility === 'private') setSettingsOpen(true);
                  }}
                  className="w-4 h-4 accent-amber-500"
                />
                <span className="text-sm"><NoteIcon name="megaphone" /> <b>保存と同時にアナウンスする</b></span>
                <span className={`text-xs ${dr.announce && dr.visibility === 'private' ? 'text-amber-600 font-semibold' : muted}`}>
                  {!dr.announce
                    ? '読んでほしい人に通知し、誰が確認したかを見られます'
                    : dr.visibility === 'private'
                      ? '公開範囲を「非公開」以外にしてください'
                      : `保存すると、見られる ${count} 名に通知します`}
                </span>
              </label>
              {dr.announce && (
                <AnnounceOptionFields
                  important={!!dr.announceImportant}
                  due={dr.announceDue ?? ''}
                  dark={d}
                  onChange={next => patch({ announceImportant: next.important, announceDue: next.due })}
                  expires={dr.expiresOn ?? ''}
                  onExpires={canExpire(dr) ? (next => patch({ expiresOn: next })) : undefined}
                />
              )}
              </>
            );
          })()}

          <label data-draft-allow-edit-row className={`rounded-lg border px-3 py-2 flex flex-wrap items-center gap-x-2 gap-y-1 cursor-pointer ${dr.allowEdit && dr.visibility !== 'private' ? (d ? 'border-sky-600 bg-sky-900/20' : 'border-sky-300 bg-sky-50') : `${border} ${surface2}`}`}>
            <input
              type="checkbox"
              data-draft-allow-edit
              checked={!!dr.allowEdit}
              onChange={ev => {
                const on = ev.target.checked;
                patch({ allowEdit: on });
                // 「自分だけ」のままでは共同編集にならないので、公開範囲を選ぶ欄を開く
                if (on && dr.visibility === 'private') setSettingsOpen(true);
              }}
              className="w-4 h-4 accent-[#0193be]"
            />
            <span className="text-sm"><NoteIcon name="users" /> <b>共同編集にする</b></span>
            <span className={`text-xs ${dr.allowEdit && dr.visibility === 'private' ? 'text-amber-600 font-semibold' : muted}`}>
              {dr.allowEdit && dr.visibility === 'private'
                ? '公開範囲を「非公開」以外にしてください(このままでは共同編集になりません)'
                : 'オンにすると、このノートを見られる人もタイトルと本文を編集できます(あとからでも変えられます)'}
            </span>
          </label>

          </div>
          </NoteAccordion>

          <NoteEditor
            key="draft"
            value={dr.body}
            editable
            toolbarTop={54}
            isDarkMode={d}
            onChange={html => patch({ body: html })}
            onUploadImage={file => uploadNoteImage(file, me.name)}
            onUploadFile={uploadNoteFile}
            onError={setLocalError}
          />

          <div className="pt-2 flex justify-end gap-2">
            <button
              onClick={() => guard(() => setStep('list'))}
              disabled={busy}
              className={`text-sm px-4 py-2 rounded-md border ${border} ${hoverRow} disabled:opacity-50`}
            >キャンセル</button>
            <button
              onClick={handleSaveDraft}
              disabled={busy}
              className="text-sm px-6 py-2 rounded-md font-bold text-white bg-[#0193be] hover:bg-[#017a9c] disabled:opacity-50"
             title="保存(Ctrl+S)">{busy ? (draftIsRequest ? '申請中…' : '保存中…') : <>{draftIsRequest ? '申請する' : '保存'}<KeyHint>Ctrl+S</KeyHint></>}</button>
          </div>
        </div>
      </div>
    );
  };

  const renderNotePane = () => {
    if (draft) return renderDraftPane(draft);
    if (!selected) {
      return (
        <div className="flex-1 flex items-center justify-center p-6 overflow-y-auto">
          <div className="max-w-md w-full text-center space-y-4">
            <div className="text-4xl"><NoteIcon name="book" /></div>
            <div className="font-bold text-base">ノートを選んでください</div>
            <p className={`text-sm ${muted}`}>左の一覧からノートを選ぶか、新しく作成します。</p>
            <div className="flex justify-center gap-2 flex-wrap">
              <button onClick={handleNewNote} disabled={busy} className="px-4 py-2 rounded-md text-sm font-bold text-white bg-[#0193be] hover:bg-[#017a9c] disabled:opacity-50">＋ 新規ノート</button>
              <button onClick={() => setHelpOpen(true)} className={`px-4 py-2 rounded-md text-sm font-semibold border ${border} ${hoverRow}`}><NoteIcon name="help" /> 使い方を見る</button>
            </div>
            <ul className={`text-left text-sm space-y-1.5 rounded-lg border ${border} ${surface2} p-4 ${d ? 'text-slate-300' : 'text-slate-600'}`}>
              <li><NoteIcon name="megaphone" /> <b>アナウンス</b>:読んでほしいノートを、みんなに通知して確認状況も見られます</li>
              <li><NoteIcon name="lock" /> <b>公開範囲</b>:非公開 / 全員 / 特定メンバー</li>
            </ul>
          </div>
        </div>
      );
    }
    const n = selected;
    const recipients = getRecipients(n, users);
    const iRead = myReadIds.has(n.id);
    const iHidden = myHiddenIds.has(n.id);
    const snap = n.sourceSnapshot;
    const folderOptions = flatFolders;
    const folderName = n.folderId ? folders.find(f => f.id === n.folderId)?.name : undefined;
    const e = isEditing && editDraft && editDraft.id === n.id ? editDraft : null;
    const shown = e ?? n;   // 編集中は下書き、それ以外は保存済みの内容
    // ── 上のバー: 幅に入るぶんだけ、ボタンに文字を出す(入らないボタンはアイコンだけ)。先に出すのは 編集 → 履歴 → フォルダ の順 ──
    const barHasLater = !isOwner && n.visibility !== 'private' && api.laterAvailable;
    const barHasFolder = !isOwner && api.placementsAvailable && flatFolders.length > 0 && !(n.folderId && myFolderIds.has(n.folderId));
    // タイトルに取っておく幅(全角は約18px、半角は約10px と見積もる)
    const barTitleNeed = Math.min(300, Math.max(110, [...(shown.title || '')].reduce((w, ch) => w + (ch.charCodeAt(0) > 0xff ? 18 : 10), 0) + 28));
    const barIcons = [isOwner || barHasLater ? 28 : 0, canEdit ? 34 : 0, barHasFolder ? 36 : 0, 36, 40].filter(Boolean);
    let barFree = barW - 24 - barTitleNeed - barIcons.reduce((a, b) => a + b, 0) - barIcons.length * 8;
    const barTake = (need: number, has = true) => { if (!has || barFree < need) return false; barFree -= need; return true; };
    const barEditText = barTake(46, canEdit);
    const barHistoryText = barTake(38);
    const barFolderText = barTake(160, barHasFolder);
    const barTight = !barHistoryText;
    const readNames = new Set(reads.filter(r => r.noteId === n.id).map(r => r.userName));
    const readCount = recipients.filter(name => readNames.has(name)).length;
    const chip = 'inline-flex items-center gap-1 text-xs rounded-full px-2.5 py-1 border transition whitespace-nowrap';
    const chipIdle = `${border} ${hoverRow}`;
    /** 見る側のノートの、タイトルの下に並べるボタン(押せるものは、みな同じ形にそろえる) */
    const vbtn = 'inline-flex items-center gap-1.5 text-xs font-semibold rounded-md px-2.5 py-1.5 border transition whitespace-nowrap';
    const vbtnIdle = `${border} ${d ? 'bg-[#1a2234]' : 'bg-white'} ${hoverRow}`;
    const chipOn = 'border-[#0193be] bg-[#0193be]/10 text-[#0193be]';
    const tagCls = `text-xs rounded-full px-2 py-0.5 ${d ? 'bg-slate-700' : 'bg-slate-200'}`;
    /** フォルダを選ぶ一覧。current: 今のフォルダ / noneLabel: 「入れない」の表示 / onPick: 選んだとき */
    const folderChoices = (current: string | null, noneLabel: string, hint: string, onPick: (folderId: string | null) => void, extra: { folder: NoteFolder; depth: number }[] = []) => {
      const item = (id: string | null, label: React.ReactNode, depth: number) => {
        const on = (current ?? null) === id;
        return (
          <button
            key={id ?? '__none__'}
            type="button"
            data-folder-choice={id ?? ''}
            aria-pressed={on}
            disabled={busy}
            onClick={() => { setFolderOpen(false); if (!on) onPick(id); }}
            className={`w-full flex items-center gap-2 py-1.5 pr-2 rounded-md text-sm text-left transition disabled:opacity-50 ${on ? activeRow : hoverRow}`}
            style={{ paddingLeft: 8 + depth * 16 }}
          >
            <span className="flex-shrink-0">{id ? <NoteIcon name="folder" /> : <NoteIcon name="inbox" />}</span>
            <span className="truncate flex-1">{label}</span>
            {on && <span className="text-xs flex-shrink-0">選択中</span>}
          </button>
        );
      };
      return (
        <div data-folder-choices className={`rounded-lg border ${border} ${d ? 'bg-[#1a2234]' : 'bg-white'} p-3 space-y-2`}>
          <div className={`text-xs ${muted}`}>{hint}</div>
          <div className="max-h-56 overflow-y-auto space-y-0.5">
            {item(null, noneLabel, 0)}
            {folderOptions.map(({ folder, depth }) => item(folder.id, folder.name, depth))}
            {extra.some(x => x.folder.isCommon) && (
              <div data-folder-choices-common className={`pt-2 mt-1 border-t ${border} text-[11px] font-bold ${muted}`}>共有フォルダ(入れると、全員が見られます)</div>
            )}
            {extra.filter(x => x.folder.isCommon).map(({ folder, depth }) => item(folder.id, folder.name, depth))}
            {extra.some(x => !x.folder.isCommon) && (
              <div data-folder-choices-contrib className={`pt-2 mt-1 border-t ${border} text-[11px] font-bold ${muted}`}>共同フォルダ(ほかの人のフォルダ)</div>
            )}
            {extra.filter(x => !x.folder.isCommon).map(({ folder, depth }) => item(folder.id, <>{folder.name}<span className={`ml-1.5 text-xs ${muted}`}>{folder.owner} さん</span></>, depth))}
          </div>
        </div>
      );
    };
    return (
      <div className={`flex-1 flex flex-col min-h-0 p-2 md:p-3 ${d ? 'bg-[#0f1624]' : 'bg-slate-100'}`}>
       {/* ノート1枚ぶんの枠: タイトル・設定・本文・日付をひとまとまりに見せる */}
       <div className={`flex flex-col min-h-0 overflow-hidden rounded-xl border shadow-sm ${d ? 'border-slate-600 bg-[#1a2234]' : 'border-slate-300 bg-white'}`}>
        {/* 上のバー: タイトルと主な操作。スクロールするのはこの下だけなので、常に見える */}
        <div
          ref={barRef}
          data-note-bar={barTight ? 'tight' : 'wide'}
          style={{ height: 54 }}
          className={`relative z-20 shrink-0 px-3 flex items-center ${barTight ? 'gap-1.5' : 'gap-2'} border-b ${
            isEditing ? (d ? 'bg-[#16283a] border-sky-700' : 'bg-sky-50 border-sky-300') : `${d ? 'bg-[#1a2234]' : 'bg-white'} ${border}`
          }`}
        >
          <input
            value={shown.title}
            readOnly={!isEditing}
            onChange={ev => patchEdit({ title: ev.target.value })}
            placeholder={isEditing ? 'タイトル' : '(無題)'}
            title={isEditing ? undefined : shown.title}
            className={`flex-1 min-w-0 ${barTight ? 'text-base' : 'text-lg'} font-bold px-2 py-1 rounded-md border focus:outline-none ${
              isEditing
                ? `${d ? 'bg-slate-800 border-slate-600' : 'bg-white border-slate-300'} focus:border-[#0193be]`
                : 'bg-transparent border-transparent cursor-default truncate'
            }`}
          />
          {isOwner && (
            <button
              onClick={() => api.editNote(n.id, { pinned: !n.pinned }, { immediate: true })}
              title={n.pinned ? 'ピン留めを外す' : 'ピン留め'}
              className={`text-xl px-1 ${n.pinned ? 'text-amber-500' : muted}`}
            >{n.pinned ? '★' : '☆'}</button>
          )}
          {/* ほかの人のノートのピン留め(前の「あとで読む」): 自分にだけ見える。外すまで、左の「ピン留め」とノートのアイコンの件数に数える */}
          {barHasLater && (
            <button
              data-note-check-later={api.laterIds.has(n.id) ? 'on' : 'off'}
              onClick={() => { const on = api.laterIds.has(n.id); void run(() => api.setLater(n.id, !on)); }}
              disabled={busy}
              aria-pressed={api.laterIds.has(n.id)}
              aria-label={api.laterIds.has(n.id) ? 'ピン留めを外す' : 'ピン留め'}
              title={api.laterIds.has(n.id)
                ? 'ピン留めしています。押すと外します(読み終わったら外してください)'
                : 'ピン留めします。あとで読みたいノートに使えます。外すまで、左の「チームノート」の「ピン留め」に並び、件数にも数えられます(自分にだけ見えます)'}
              className={`text-xl px-1 disabled:opacity-50 ${api.laterIds.has(n.id) ? 'text-amber-500' : muted}`}
            >{api.laterIds.has(n.id) ? '★' : '☆'}</button>
          )}
          {isEditing ? (
            <>
              <span className={`hidden lg:inline text-xs whitespace-nowrap ${editDirty ? 'text-amber-600' : muted}`}>
                {editDirty ? '未保存の変更があります' : '編集中'}
              </span>
              <button
                onClick={cancelEdit}
                disabled={busy}
                className={`text-sm px-3 py-1.5 rounded-md border whitespace-nowrap ${border} ${hoverRow} disabled:opacity-50`}
              >キャンセル</button>
              <button
                onClick={() => handleSaveEdit()}
                disabled={busy}
                className="text-sm px-5 py-1.5 rounded-md font-bold text-white bg-[#0193be] hover:bg-[#017a9c] disabled:opacity-50 whitespace-nowrap"
               title="保存(Ctrl+S)">{busy ? (editIsRequest ? '申請中…' : '保存中…') : <>{editIsRequest ? '申請する' : '保存'}<KeyHint>Ctrl+S</KeyHint></>}</button>
            </>
          ) : (
            <>
              {canEdit && (
                <button
                  onClick={() => { setSettingsOpen(false); setMoreOpen(false); setFolderOpen(false); setExpiryOpen(false); setMenuOpen(false); beginEdit(n); }}
                  data-note-edit
                  aria-label="編集"
                  title="このノートを編集します"
                  className={`text-sm ${!barEditText ? 'px-2.5' : barTight ? 'px-3' : 'px-4'} py-1.5 rounded-md font-bold text-white bg-[#0193be] hover:bg-[#017a9c] inline-flex items-center gap-1 whitespace-nowrap shrink-0`}
                ><NoteIcon name="pencil" />{barEditText && ' 編集'}</button>
              )}
              {!isOwner && api.placementsAvailable && flatFolders.length > 0 && !(n.folderId && myFolderIds.has(n.folderId)) && (
                <button
                  data-note-place
                  onClick={() => { setMoreOpen(false); setFolderOpen(o => !o); }}
                  title="このノートを、自分のフォルダに入れます(自分にだけそう見えます。作った人の置き場所や内容は変わりません)"
                  aria-expanded={folderOpen}
                  aria-label="自分のフォルダに入れる"
                  className={`text-sm ${barFolderText ? 'px-3' : 'px-2.5'} py-1.5 rounded-md font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${barFolderText ? 'min-w-0' : 'shrink-0'} ${
                    folderOf(n)
                      ? `border ${d ? 'border-[#4cc4ea] text-[#4cc4ea] bg-[#0193be]/15' : 'border-[#0193be] text-[#0193be] bg-[#0193be]/10'}`
                      : 'border border-transparent text-white bg-[#0193be] hover:bg-[#017a9c]'}`}
                >
                  <NoteIcon name="folder" />
                  {barFolderText && <span className="truncate max-w-[11rem]">{(folderOf(n) && folders.find(x => x.id === folderOf(n))?.name) || '自分のフォルダに入れる'}</span>}
                  {barFolderText && <AccordionArrow open={folderOpen} size={9} />}
                </button>
              )}
              <button
                data-note-history
                onClick={() => { setMenuOpen(false); setHistoryOpen(true); }}
                aria-label="履歴"
                title={canEdit ? 'これまでに保存した内容を見て、前の版に戻せます' : 'これまでに保存された内容(いつ・だれが・どこを変えたか)を見られます'}
                className={`text-sm ${barHistoryText ? 'px-3' : 'px-2.5'} py-1.5 rounded-md border inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${border} ${hoverRow}`}
              ><NoteIcon name="clock" />{barHistoryText && <span> 履歴</span>}</button>
              <div className="relative shrink-0">
                <button
                  data-note-more
                  onClick={() => setMenuOpen(o => !o)}
                  aria-label="その他の操作" aria-expanded={menuOpen} title="その他の操作(リンクをコピーなど)"
                  className={`text-lg leading-none px-2.5 py-1.5 rounded-md border ${border} ${hoverRow}`}
                >⋯</button>
                {menuOpen && (() => {
                  const item = `w-full text-left text-sm px-3 py-2 ${hoverRow} flex items-center gap-2 disabled:opacity-50`;
                  return (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
                      <div data-note-menu className={`absolute right-0 top-full mt-1 z-40 w-64 rounded-lg border shadow-xl py-1 ${d ? 'bg-[#1a2234] border-slate-600' : 'bg-white border-slate-200'}`}>
                        <button
                          data-note-copy-link
                          onClick={() => copyNoteLink(n)}
                          title="このノートへのリンクをコピーします。ミコポス・案件の備考・ほかのノートやコメントに貼ると、押すだけでこのノートが開きます"
                          className={item}
                        ><NoteIcon name="link" />{copiedLinkId === n.id ? 'コピーしました' : 'リンクをコピー'}</button>
                        {copiedLinkId === n.id && n.visibility === 'private' && (
                          <div className="px-3 pb-1.5 text-xs text-amber-600">このノートは「非公開」なので、ほかの人は開けません</div>
                        )}
                        {!isOwner && (
                          <button
                            data-note-copy
                            onClick={() => { setMenuOpen(false); handleCopy(); }}
                            disabled={busy}
                            title="このノートの写しを、自分のノートとして作ります(元のノートは変わりません)"
                            className={item}
                          ><NoteIcon name="copy" />{canEdit ? '自分用にコピー' : '自分用にコピーして編集'}</button>
                        )}
                        {isOwner && !n.expiresOn && canExpire(n) && (
                          <button
                            data-note-expiry-open
                            onClick={() => { setMenuOpen(false); setSettingsOpen(false); setFolderOpen(false); setMoreOpen(false); setExpiryOpen(true); }}
                            title="決めた日を過ぎたら、このノートを自動で削除するように設定します"
                            className={item}
                          ><NoteIcon name="clock" />自動削除を設定</button>
                        )}
                        {isOwner && (
                          <button
                            onClick={() => { setMenuOpen(false); setDeleteNoteTarget(n); }}
                            className="w-full text-left text-sm px-3 py-2 text-red-500 hover:bg-red-500/10 flex items-center gap-2"
                          ><TrashIcon className="w-4 h-4" />このノートを削除</button>
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>
            </>
          )}
        </div>

        <ScrollFade key={n.id} dark={d}>
        {n.deletedSource && (
          <div data-deleted-source className={`px-4 py-2.5 text-sm border-b ${border} ${d ? 'bg-amber-900/30 text-amber-200' : 'bg-amber-50 text-amber-900'}`}>
            <NoteIcon name="warning" /> <b>元のノートは削除されています。</b>
            {' '}これは、{n.deletedSource.owner} さんが作ったノートが{n.deletedSource.expired ? '期限切れで自動的に削除' : '削除'}されたため、自動で残したコピーです
            ({fmtDateTime(n.deletedSource.deletedAt)} に削除・その時点の内容)。このコピーは、あなただけが見られます。
          </div>
        )}
        {n.isAnnouncement && !isOwner && !iRead && (
          <div data-announce-band className={`px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 border-b ${border} ${iRead ? (d ? 'bg-emerald-900/30' : 'bg-emerald-50') : (d ? 'bg-amber-900/30' : 'bg-amber-50')}`}>
            <span className="text-sm flex-1 min-w-[200px]">
              {iRead
                ? <><NoteIcon name="check-circle" /> 確認済みです。左の「アナウンス」の「確認済み」から、いつでも見返せます</>
                : <><NoteIcon name="megaphone" /> <span className="inline-flex items-center gap-1 align-middle mr-1"><AnnounceBadges note={n} /></span>{n.owner} さんからのアナウンスです。{n.announceDue ? `${formatAnnounceDue(n.announceDue)} までに、` : ''}内容を読んだら「確認しました」を押してください。</>}
            </span>
            {!iRead && (
              <button
                data-announce-confirm
                onClick={() => handleConfirmAnnounce(n)}
                disabled={busy}
                className="px-3 py-1.5 rounded-md text-sm font-bold text-white bg-[#0193be] hover:bg-[#017a9c] disabled:opacity-50"
              >確認しました</button>
            )}
          </div>
        )}
        {api.pendingEditRequests.filter(r => r.noteId === n.id).map(r => (
          <div
            key={r.userName}
            data-note-edit-request-banner={r.userName}
            className={`px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-l-4 ${d ? 'bg-violet-900/30 border-violet-500/60 border-l-violet-400' : 'bg-violet-50 border-violet-200 border-l-violet-500'}`}
          >
            <span className="text-sm flex-1 min-w-[200px]">
              <span className="bg-violet-600 text-white text-[10px] font-bold rounded-full px-1.5 py-0.5 mr-2 align-middle">申請</span>
              <b>{r.userName}</b> さんが、このノートの共同編集を申請しています
              <span className={`ml-2 text-xs ${muted}`}>{fmtDateTime(r.createdAt)}</span>
            </span>
            <button
              data-note-edit-approve
              onClick={() => run(() => api.setEditor(n.id, r.userName, true))}
              disabled={busy}
              title={`${r.userName} さんが、このノートのタイトルと本文を編集できるようになります`}
              className="px-3 py-1.5 rounded-md text-sm font-bold text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50"
            >承認する</button>
            <button
              data-note-edit-reject
              onClick={() => run(() => api.dropEditRequest(n.id, r.userName))}
              disabled={busy}
              title="申請を取り下げます(相手は、もう一度申請できます)"
              className={`px-3 py-1.5 rounded-md text-sm font-bold border ${border} ${hoverRow} disabled:opacity-50`}
            >見送る</button>
          </div>
        ))}

        <div>
          {/* 設定の要約(1行)。押すと、その場で変えられる */}
          {isOwner ? (
            <div className={`px-4 py-2 space-y-2 border-b ${border} ${surface2}`}>
              <div data-note-ownerbar className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                <button
                  data-note-visibility-chip
                  onClick={() => { setMoreOpen(false); setFolderOpen(false); setExpiryOpen(false); setSettingsOpen(o => !o); }}
                  title="このノートを誰が見られるか・アナウンス・共同編集の設定を開きます"
                  aria-expanded={settingsOpen}
                  className={`${vbtn} ${settingsOpen ? chipOn : n.isAnnouncement ? (d ? 'border-amber-600 bg-amber-900/20 text-amber-400' : 'border-amber-300 bg-amber-50 text-amber-700') : vbtnIdle}`}
                >
                  <VisibilityIcon visibility={shown.visibility} />
                  <span className="font-bold">{VISIBILITY_LABELS[shown.visibility]}{shown.visibility === 'members' ? `(${sharedLabel(shown.sharedWith)})` : ''}</span>
                  {n.isAnnouncement && (
                    <><span className="opacity-60">・</span><NoteIcon name="megaphone" /><span className="font-bold">アナウンス中 {readCount}/{recipients.length}人</span><AnnounceBadges note={n} done={readCount >= recipients.length} /></>
                  )}
                  {n.visibility !== 'private' && n.allowEdit && <span className="font-normal opacity-80">・共同編集</span>}
                  <AccordionArrow open={settingsOpen} size={9} />
                </button>
                <button
                  data-note-folder-chip
                  onClick={() => { setSettingsOpen(false); setMoreOpen(false); setExpiryOpen(false); setFolderOpen(o => !o); }}
                  title="このノートを入れるフォルダを変更します"
                  aria-expanded={folderOpen}
                  className={`${vbtn} ${folderOpen ? chipOn : vbtnIdle}`}
                >
                  <NoteIcon name="folder" />
                  <span className="truncate max-w-[9rem]">{(shown.folderId && folders.find(f => f.id === shown.folderId)?.name) || 'フォルダなし'}</span>
                  <AccordionArrow open={folderOpen} size={9} />
                </button>
                {api.expiryAvailable && (n.expiresOn || expiryOpen) && (
                  <button
                    data-note-expiry-chip
                    onClick={() => { setSettingsOpen(false); setFolderOpen(false); setMoreOpen(false); setExpiryOpen(o => !o); }}
                    title="決めた日を過ぎたら、このノートを自動で削除する設定を開きます"
                    aria-expanded={expiryOpen}
                    className={`${vbtn} ${expiryOpen ? chipOn : n.expiresOn ? (d ? 'border-rose-600 bg-rose-900/20 text-rose-300' : 'border-rose-300 bg-rose-50 text-rose-700') : vbtnIdle}`}
                  >
                    <NoteIcon name="clock" />
                    {n.expiresOn ? <span className="font-bold">{formatAnnounceDue(n.expiresOn)} を過ぎたら自動削除</span> : <span>自動削除</span>}
                    <AccordionArrow open={expiryOpen} size={9} />
                  </button>
                )}
              </div>

              <NoteAccordion open={folderOpen} gap={8}>
                {folderChoices(shown.folderId ?? null, 'フォルダなし',
                  `このノートを入れるフォルダを選びます。${isEditing ? '「保存」を押すと反映されます。' : '選ぶとすぐに反映されます。'}`,
                  id => changeFolder(n.id, id), contribFlat)}
              </NoteAccordion>

              <NoteAccordion open={expiryOpen} gap={8}>
                <div data-note-expiry className={`rounded-lg border ${border} ${d ? 'bg-[#1a2234]' : 'bg-white'} p-3 space-y-2`}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="text-sm"><NoteIcon name="clock" /> <b>自動で削除する日</b></span>
                    <input
                      type="date"
                      data-note-expiry-input
                      value={n.expiresOn ?? ''}
                      min={todayJst()}
                      disabled={busy}
                      onChange={ev => {
                        const value = ev.target.value;
                        if (value && value < todayJst()) { setLocalError('自動で削除する日は、今日以降の日付を選んでください'); return; }
                        void run(() => api.saveNote(n.id, { expiresOn: value || null }));
                      }}
                      className={`${inputCls} !w-auto !py-1 text-sm`}
                    />
                    {n.expiresOn && (
                      <button
                        data-note-expiry-clear
                        disabled={busy}
                        onClick={() => { void run(() => api.saveNote(n.id, { expiresOn: null })); }}
                        className={`text-xs px-2.5 py-1 rounded-md border ${border} ${hoverRow} disabled:opacity-50`}
                      >自動削除をやめる</button>
                    )}
                  </div>
                  <div className={`text-xs ${muted}`}>
                    {n.expiresOn
                      ? <>このノートは、<b>{formatAnnounceDue(n.expiresOn)} が終わると(次の日になると)自動で削除</b>されます。削除されたノートは元に戻せません。</>
                      : <>日付を選ぶと、その日が終わったあと(次の日)に、このノートが自動で削除されます。選ぶとすぐに反映されます。</>}
                    {n.visibility !== 'private' && ' ほかの人が自分のフォルダに入れていた場合は、その人のところにコピーが残ります。'}
                  </div>
                </div>
              </NoteAccordion>

              <NoteAccordion open={settingsOpen} gap={8}>
                <div className={`rounded-lg border ${border} ${d ? 'bg-[#1a2234]' : 'bg-white'} p-3 space-y-2`}>
                  <div className={`text-xs ${muted}`}>
                    このノートを誰が見られるかを選びます。{isEditing ? '「保存」を押すと反映されます。' : '選ぶとすぐに反映されます。'}
                  </div>
                  <NoteVisibilityPicker
                    visibility={shown.visibility}
                    sharedWith={shown.sharedWith}
                    users={users}
                    owner={n.owner}
                    isDarkMode={d}
                    onChange={(v: NoteVisibility, sh: string[]) => changeVisibility(n.id, v, sh)}
                  />
                  {/* アナウンス(チェックを入れると、通知を送って、誰が読んだかを確認できる) */}
                  <div data-note-announce-row className={`pt-3 mt-1 border-t ${border} space-y-2`}>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <label className={`flex flex-wrap items-center gap-x-2 gap-y-1 flex-1 min-w-[200px] ${n.visibility === 'private' || editDirty ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                        <input
                          type="checkbox"
                          data-note-announce-check
                          checked={n.isAnnouncement}
                          disabled={busy || editDirty || n.visibility === 'private'}
                          onChange={ev => {
                            // 入れる: 重要・期限を選ぶ確認の画面を出す(そこで決めるまでは、チェックは付かない) / 外す: アナウンスをやめる
                            if (ev.target.checked) setAnnounceTarget(n);
                            else void run(() => api.unannounce(n.id));
                          }}
                          className="w-4 h-4 accent-amber-500"
                        />
                        <span className={`text-sm ${n.visibility === 'private' ? 'opacity-50' : n.isAnnouncement ? 'text-amber-600' : ''}`}><NoteIcon name="megaphone" /> <b>{n.isAnnouncement ? 'アナウンス中' : 'アナウンスする'}</b></span>
                        <span className={`text-xs ${muted}`}>
                          {n.visibility === 'private'
                            ? '「非公開」のままではアナウンスできません。上で、見られる人を選んでください'
                            : editDirty
                              ? '先に「保存」してください'
                              : n.isAnnouncement
                                ? <>{n.announcedAt ? `${fmtDateTime(n.announcedAt)} から。` : ''}チェックを外すと、アナウンスをやめます</>
                                : '見られる人に通知を送り、誰が読んだかを確認できます'}
                        </span>
                      </label>
                      {n.visibility !== 'private' && n.isAnnouncement && (
                        <>
                          <button onClick={() => setAnnounceTarget(n)} disabled={editDirty} className={`text-xs px-2.5 py-1 rounded-md border ${border} ${hoverRow} disabled:opacity-50`} title={editDirty ? '先に「保存」してください' : '内容を直したときなど、全員にもう一度確認してもらいます(確認状況はリセットされます)'}>再アナウンスする</button>
                          <button
                            onClick={() => run(async () => { await api.remindUnread(n.id); setRemindedId(n.id); })}
                            disabled={busy || readCount >= recipients.length || remindedId === n.id}
                            className={`text-xs px-2.5 py-1 rounded-md border ${border} ${hoverRow} disabled:opacity-50`}
                            title="まだ確認していない人にだけ、もう一度通知します(確認済みの人には届かず、確認状況もそのままです)"
                          >{remindedId === n.id ? '再通知しました' : '未確認の人に再通知'}</button>
                        </>
                      )}
                    </div>
                    {n.isAnnouncement && (
                      <NoteReadStatus note={n} users={users} reads={reads} isDarkMode={d} defaultOpen />
                    )}
                  </div>
                  {/* 共同編集 */}
                  {n.visibility !== 'private' && (
                    <label className={`pt-3 border-t ${border} flex flex-wrap items-center gap-x-2 gap-y-1 cursor-pointer`}>
                      <input
                        type="checkbox"
                        data-note-allow-edit
                        checked={n.allowEdit}
                        disabled={busy}
                        onChange={ev => {
                          const on = ev.target.checked;
                          if (!on && n.folderId && commonIds.has(n.folderId)) {
                            setLocalError('共有フォルダに入っているノートは、全員が編集できます。変えるときは、先に共有フォルダから出してください');
                            return;
                          }
                          void run(() => api.saveNote(n.id, { allowEdit: on }));
                        }}
                        className="w-4 h-4 accent-[#0193be]"
                      />
                      <span className="text-sm"><NoteIcon name="users" /> <b>共同編集</b></span>
                      <span className={`text-xs ${muted}`}>オンにすると、このノートを見られる人もタイトルと本文を編集でき、アナウンスも出せます(公開範囲・削除は作った人だけ)</span>
                    </label>
                  )}
                  {n.visibility !== 'private' && n.editors.length > 0 && (
                    <div data-note-editors className="flex flex-wrap items-center gap-1.5">
                      <span className={`text-xs ${muted}`}>申請を承認されて、編集できる人:</span>
                      {n.editors.map(name => (
                        <span key={name} className={`${chip} ${border}`}>
                          {name}
                          <button
                            data-note-editor-remove={name}
                            onClick={() => run(() => api.setEditor(n.id, name, false))}
                            disabled={busy}
                            title={`${name} さんを、編集できる人から外します`}
                            aria-label={`${name} さんを、編集できる人から外す`}
                            className="ml-0.5 font-bold opacity-60 hover:opacity-100 disabled:opacity-30"
                          >×</button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </NoteAccordion>

            </div>
          ) : (
            <div className={`px-4 py-2 border-b ${border} ${surface2}`}>
              {api.placementsAvailable && flatFolders.length > 0 && !(n.folderId && myFolderIds.has(n.folderId)) && (
                <NoteAccordion open={folderOpen}>
                  <div className="pb-2">
                    {folderChoices(folderOf(n), '自分のフォルダに入れない',
                      'このノートを入れる、自分のフォルダを選びます。自分にだけそう見えます(作った人の置き場所や内容は変わりません)。',
                      id => { void run(() => api.placeNote(n.id, id)); })}
                  </div>
                </NoteAccordion>
              )}
            {/* 左 = 押せるもの(同じ形の枠つきボタン) / 右 = 見るだけの情報(枠なしの文字) */}
            <div data-note-viewbar className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              {!canEdit && n.visibility !== 'private' && api.editRequestsAvailable && api.myEditRequestIds.has(n.id) && (
                (
                  <button
                    data-note-edit-request="pending"
                    onClick={() => run(() => api.dropEditRequest(n.id, me.name))}
                    disabled={busy}
                    title="共同編集を申請中です。押すと、申請を取り消します"
                    className={`${vbtn} ${d ? 'border-violet-500/60 bg-violet-900/30 text-violet-200' : 'border-violet-300 bg-violet-50 text-violet-700'} disabled:opacity-50`}
                  ><NoteIcon name="users" /> <span className="font-bold">共同編集を申請中</span><span className="opacity-70">(取り消す)</span></button>
                )
              )}
              {/* 共同編集できる人は、アナウンスも出せる */}
              {n.visibility !== 'private' && (canEdit || (isAdmin && n.isAnnouncement)) && (
                <button
                  data-note-coedit-announce-chip
                  onClick={() => { setFolderOpen(false); setMoreOpen(o => !o); }}
                  title="このノートをアナウンスしたり、だれが確認したかを見たりできます"
                  aria-expanded={moreOpen}
                  className={`${vbtn} ${moreOpen ? chipOn : n.isAnnouncement ? (d ? 'border-amber-600 bg-amber-900/20 text-amber-400' : 'border-amber-300 bg-amber-50 text-amber-700') : vbtnIdle}`}
                >
                  <NoteIcon name="megaphone" />
                  {n.isAnnouncement
                    ? <><span className="font-bold">アナウンス中 {readCount}/{recipients.length}人</span><AnnounceBadges note={n} done={readCount >= recipients.length} /></>
                    : <span>アナウンス</span>}
                  <AccordionArrow open={moreOpen} size={9} />
                </button>
              )}
              {n.folderId && (myFolderIds.has(n.folderId) || (isAdminMe && commonIds.has(n.folderId) && n.owner !== me.name)) && (
                <button
                  data-note-eject
                  disabled={busy}
                  onClick={() => { void run(() => api.ejectNote(n.id)); }}
                  title="このノートを、フォルダから外します(ノートは消えません。共有しているノートは作った人の「自分が共有したノート」に、非公開のノートは「振り分け待ち」に入ります)"
                  className={`${vbtn} ${vbtnIdle} disabled:opacity-50`}
                ><NoteIcon name="folder" /> フォルダから外す</button>
              )}
              <span data-note-viewinfo className={`ml-auto flex flex-wrap items-center justify-end gap-x-2.5 gap-y-1 text-xs ${muted}`}>
                {n.expiresOn && (
                  <span data-note-expiry-info className={`inline-flex items-center gap-1 font-semibold ${d ? 'text-rose-300' : 'text-rose-600'}`} title="作った人が決めた日を過ぎると、このノートは自動で削除されます。自分のフォルダに入れておくと、削除されたときにコピーが残ります">
                    <NoteIcon name="clock" /> {formatAnnounceDue(n.expiresOn)} を過ぎると自動で削除
                  </span>
                )}
                {n.folderId && myFolderIds.has(n.folderId) && (
                  <span className="inline-flex items-center gap-1" title={`${n.owner} さんが、あなたの共同フォルダに入れたノートです`}>
                    <NoteIcon name="folder" /> <span className="truncate max-w-[9rem]">{folders.find(x => x.id === n.folderId)?.name}</span>
                  </span>
                )}
                {n.isAnnouncement && iRead && (
                  <span data-announce-done className={`inline-flex items-center gap-1 font-semibold ${d ? 'text-emerald-300' : 'text-emerald-600'}`} title="確認済みです(「アナウンス」の「確認済み」に並びます)">
                    <NoteIcon name="check-circle" /> 確認済み
                  </span>
                )}
                <span className="inline-flex items-center gap-1" title="このノートを見られる人">
                  <VisibilityIcon visibility={n.visibility} /> {VISIBILITY_LABELS[n.visibility]}{n.visibility === 'members' ? `(${sharedLabel(n.sharedWith)})` : ''}
                </span>
                <span>{canEdit ? '共同編集できます' : '読み取り専用'}</span>
              </span>
            </div>
              {n.visibility !== 'private' && (canEdit || (isAdmin && n.isAnnouncement)) && (
                <NoteAccordion open={moreOpen} gap={8}>
                  <div data-note-coedit-announce className={`rounded-lg border ${border} ${d ? 'bg-[#1a2234]' : 'bg-white'} p-3 space-y-3`}>
                    {canEdit && <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      {n.isAnnouncement ? (
                        <>
                          <span className="text-sm font-bold text-amber-600 flex-1 min-w-[200px]"><NoteIcon name="megaphone" /> アナウンス中<span className={`ml-2 text-xs font-normal ${muted}`}>{n.announcedAt ? fmtDateTime(n.announcedAt) : ''}</span></span>
                          <button onClick={() => setAnnounceTarget(n)} disabled={editDirty} className={`text-xs px-2.5 py-1 rounded-md border ${border} ${hoverRow} disabled:opacity-50`} title={editDirty ? '先に「保存」してください' : '内容を直したときなど、全員にもう一度確認してもらいます(確認状況はリセットされます)'}>再アナウンスする</button>
                          <button
                            onClick={() => run(async () => { await api.remindUnread(n.id); setRemindedId(n.id); })}
                            disabled={busy || readCount >= recipients.length || remindedId === n.id}
                            className={`text-xs px-2.5 py-1 rounded-md border ${border} ${hoverRow} disabled:opacity-50`}
                            title="まだ確認していない人にだけ、もう一度通知します(確認済みの人には届かず、確認状況もそのままです)"
                          >{remindedId === n.id ? '再通知しました' : '未確認の人に再通知'}</button>
                          <button onClick={() => run(() => api.unannounce(n.id))} disabled={editDirty} className={`text-xs px-2.5 py-1 rounded-md border ${border} ${hoverRow} disabled:opacity-50`}>アナウンスをやめる</button>
                        </>
                      ) : (
                        <>
                          <span className="text-sm flex-1 min-w-[200px]"><NoteIcon name="megaphone" /> <b>アナウンス</b><span className={`ml-2 text-xs ${muted}`}>通知を送り、誰が読んだかを確認できます({n.owner} さんのノートを、共同編集者としてアナウンスします)</span></span>
                          <button onClick={() => setAnnounceTarget(n)} disabled={editDirty} title={editDirty ? '先に「保存」してください' : undefined} className="text-sm px-4 py-1.5 rounded-md font-bold text-white bg-amber-500 hover:bg-amber-600 disabled:opacity-50"><NoteIcon name="megaphone" /> アナウンスする</button>
                        </>
                      )}
                    </div>}
                    {n.isAnnouncement && (
                      <NoteReadStatus note={n} users={users} reads={reads} isDarkMode={d} defaultOpen />
                    )}
                  </div>
                </NoteAccordion>
              )}
            </div>
          )}

          {n.isAnnouncement && isOwner && recipients.length === 0 && (
            <div className="px-4 pt-2 text-xs text-amber-600">※ アナウンスの対象者がいません(特定メンバーの選択を確認してください)。</div>
          )}

          {/* 元案件 */}
          {snap && (
            <div className={`mx-4 mt-3 rounded-lg border ${border} ${surface2} px-3 py-2 text-xs ${muted}`}>
              <div className="font-semibold mb-0.5"><NoteIcon name="paperclip" /> 元になった案件</div>
              <div className="flex flex-wrap gap-x-4 gap-y-0.5">
                {snap.customerId && <span>顧客ID: {snap.customerId}</span>}
                {snap.rank && <span>ランク: {snap.rank}</span>}
                {snap.requester && <span>依頼者: {snap.requester}</span>}
                {snap.assignee && <span>担当: {snap.assignee}</span>}
                {snap.dateTime && <span>日時: {snap.dateTime}</span>}
                {!snap.customerId && <span>(顧客IDは伏せています)</span>}
              </div>
            </div>
          )}

          {/* 本文(ノートごとに作り直す)。ノートの枠の中に、そのまま置く。
              コメント(編集中は出さない。「自分だけ」のノートにも、自分用のメモとして付けられる)は、本文の文字を選んで付けるものと、本文の下の欄がある */}
          <NoteComments
            key={n.id} note={n} me={me} isDarkMode={d} enabled={!isEditing}
            seen={api.commentSeenAvailable ? { ready: api.commentSeenLoaded, at: api.commentSeen[n.id] ?? null, watching: api.commentInfo.watching.has(n.id) } : null}
            onSeen={latest => { void api.markCommentsSeen(n.id, latest); }}
            onChanged={() => { void api.reloadCommentMeta(); }}
          >
          <div data-note-body data-note-body-id={n.id} className={isEditing ? 'p-3' : 'px-5 py-4 min-h-[10rem]'}>
            {(isEditing || n.body) && <NoteEditor
              key={n.id + (isEditing ? ':e' : ':r')}
              value={e ? e.body : n.body}
              editable={isEditing}
              isDarkMode={d}
              toolbarTop={0}
              onChange={html => patchEdit({ body: html })}
              onUploadImage={isEditing ? file => uploadNoteImage(file, me.name) : undefined}
              onUploadFile={isEditing ? uploadNoteFile : undefined}
              onError={setLocalError}
            />}
            {!isEditing && !n.body && (
              <div className={`text-sm text-left ${muted}`}>本文はまだありません。{canEdit ? '「編集」から書き込めます。' : ''}</div>
            )}
          </div>
          </NoteComments>

          {/* 作った人・日付(本文の下に小さく) */}
          <div className={`px-4 py-2 border-t ${border} ${surface2} rounded-b-xl text-xs ${muted} flex flex-wrap gap-x-4 gap-y-1`}>
            <span><NoteIcon name="user" /> {n.owner}</span>
            <span>作成 {fmtDateTime(n.createdAt)}</span>
            <span>更新 {fmtDateTime(n.updatedAt)}{n.updatedBy && n.updatedBy !== n.owner ? `(${n.updatedBy})` : ''}</span>
          </div>
        </div>
        </ScrollFade>
       </div>
      </div>
    );
  };

  /**
   * ロゴを押したあと、フォルダ欄・ノート一覧のたたむ/開くの三角を1回転させているあいだの印
   * ('a' と 'b' を、押すたびに入れ替える。動きが終わったら null に戻す)
   */
  const [logoSpin, setLogoSpin] = useState<'a' | 'b' | null>(null);
  /** 三角がまわりはじめる時刻(秒)。開いたときは、押したときより少し早い */
  const [logoSpinAt, setLogoSpinAt] = useState(LOGO_SPARKLE_AT);
  /** 3回転(1080度)させるか(「いつもと違うアニメーション」の最後)。そうでなければ1回転 */
  const [logoSpinBig, setLogoSpinBig] = useState(false);
  /** すぐ終わる軽い動きか(ロゴの ▶ と同じ速さで、すぐに1回転する) */
  const [logoSpinQuick, setLogoSpinQuick] = useState(false);
  const logoSpinTimer = useRef<number | undefined>(undefined);
  const lastLogoSpin = useRef<'a' | 'b'>('b');
  const playLogoSpin = (at: number = LOGO_SPARKLE_AT, big = false, quick = false) => {
    const next = lastLogoSpin.current === 'a' ? 'b' : 'a';
    lastLogoSpin.current = next;
    setLogoSpin(next);
    setLogoSpinAt(at);
    setLogoSpinBig(big);
    setLogoSpinQuick(quick);
    window.clearTimeout(logoSpinTimer.current);
    // 動きが終わったら印を外す(あとから出てきた三角が、遅れてまわり出さないように)
    logoSpinTimer.current = window.setTimeout(() => setLogoSpin(null), (at + (big ? 1.0 : quick ? LOGO_QUICK_SPIN : 0.6) + 0.2) * 1000);
  };
  /** 開いたときのロゴのアニメーションを再生するか(その日、この端末で最初に開いたときだけ) */
  const [playLogoIntro] = useState(isLogoIntroDueToday);
  // Mikonote を開いたとき(その日の最初の1回): ロゴのアニメーションに合わせて、三角も最後に1回転させる
  useEffect(() => {
    if (playLogoIntro) {
      markLogoIntroPlayedToday();
      playLogoSpin(LOGO_SPARKLE_AT - LOGO_INTRO_SHIFT);
    }
    return () => window.clearTimeout(logoSpinTimer.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const saveLabel: React.ReactNode = saveState === 'saving' ? '保存中…' : saveState === 'saved' ? '✓ 保存しました' : saveState === 'error' ? <><NoteIcon name="warning" /> 保存に失敗</> : '';

  return createPortal(
    <>
    {minimized && (
      <NotesMiniChip
        title={selected ? (selected.title || '(無題)') : null}
        status={isEditing ? '編集中' : null}
        isDarkMode={d}
        onExpand={() => onExpand?.()}
      />
    )}
    <div data-notes-panel-root className="fixed inset-0 z-[55] bg-black/60 flex items-stretch justify-center md:p-4" style={minimized ? { display: 'none' } : undefined} onClick={requestClose}>
      <div data-logo-spin={logoSpin ?? undefined} style={{ ['--mk-fold-spin' as any]: `${logoSpinAt.toFixed(2)}s`, ['--mk-fold-deg' as any]: logoSpinBig ? '1080deg' : '360deg', ['--mk-fold-dur' as any]: logoSpinBig ? '1s' : logoSpinQuick ? `${LOGO_QUICK_SPIN}s` : '0.6s', ['--mk-fold-ease' as any]: logoSpinQuick ? 'cubic-bezier(0.2, 0.9, 0.25, 1.12)' : 'ease-in-out' }} className={`${surface} w-full max-w-7xl md:rounded-xl shadow-2xl flex flex-col min-h-0 overflow-hidden`} onClick={e => e.stopPropagation()}>
        {/* ヘッダー */}
        <div className="px-3 md:px-4 py-2.5 flex items-center gap-2 md:gap-3 text-white" style={{ backgroundColor: d ? '#0e5a78' : '#0193be', ['--mk-header-bg' as any]: d ? '#0e5a78' : '#0193be' }}>
          {step !== 'folders' && (
            <button
              className="md:hidden p-1 -ml-1"
              onClick={() => (step === 'note' ? guard(() => setStep('list')) : setStep('folders'))}
              aria-label="戻る"
            ><ChevronLeftIcon className="w-5 h-5" /></button>
          )}
          <MikonoteLogo turns={(foldersFolded ? 1 : 0) + (listFolded ? 1 : 0)} playIntro={playLogoIntro} onPlay={(spinAt, big, quick) => { stepFoldByLogo(); /* 軽い動きのときは、たたむ/開くの三角は自分の半回転だけ(追加の1回転はさせない) */ if (!quick) playLogoSpin(spinAt, big); }} />
          {/* 右寄せ: 検索・新規ノート・保存状態・ヘルプ・閉じる */}
          <div className="flex-1 min-w-0 flex items-center justify-end gap-2 md:gap-3">
            <div className="relative min-w-0 flex-1 sm:flex-none sm:w-[270px]">
              {/* 保存状態: 場所を取らず、検索窓の左に重ねて表示(出入りしてもボタンが動かない) */}
              {saveLabel && <span className="hidden md:block absolute right-full mr-3 top-1/2 -translate-y-1/2 text-xs opacity-90 whitespace-nowrap pointer-events-none">{saveLabel}</span>}
              <MagnifyingGlassIcon className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={e => { setSearch(e.target.value); if (e.target.value) setListCollapsed(false); if (e.target.value && step === 'folders') setStep('list'); }}
                placeholder="タイトル・本文を検索"
                className="w-full pl-8 pr-2 py-1.5 rounded-md text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-white/70"
              />
            </div>
            <button
              onClick={handleNewNote}
              disabled={busy || unavailable}
              data-new-note
              title="新規ノート(Ctrl+M)"
              className="inline-flex items-center gap-1 bg-white text-[#01607a] font-bold text-sm px-3 py-1.5 rounded-md hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap"
            ><PlusIcon className="w-4 h-4" /><span className="hidden sm:inline">新規ノート</span><span className="sm:hidden">新規</span><KeyHint>Ctrl+M</KeyHint></button>
            <button onClick={() => setHelpOpen(true)} className="hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-full border border-white/70 text-sm font-bold hover:bg-white/20" title="ノートの使い方" aria-label="ノートの使い方">?</button>
            {onMinimize && (
              <button data-notes-minimize onClick={onMinimize} className="p-1 hover:bg-white/20 rounded" aria-label="小さくする" title="小さくする(ノートの画面をたたんで、小さな窓にします。押すと元のまま戻ります)">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 18h12" /></svg>
              </button>
            )}
            <button onClick={requestClose} className="p-1 hover:bg-white/20 rounded" aria-label="閉じる"><XMarkIcon className="w-6 h-6" /></button>
          </div>
        </div>

        {api.pendingEditRequests.length > 0 && !unavailable && (() => {
          const ids = Array.from(new Set(api.pendingEditRequests.map(r => r.noteId)));
          return (
            <div data-edit-request-bar className="px-4 py-2 text-sm bg-violet-600 text-white flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="font-bold whitespace-nowrap"><NoteIcon name="users" /> 共同編集の申請が {api.pendingEditRequests.length} 件あります</span>
              {ids.slice(0, 4).map(id => {
                const note = notes.find(x => x.id === id);
                if (!note) return null;
                const names = api.pendingEditRequests.filter(r => r.noteId === id).map(r => r.userName);
                return (
                  <button
                    key={id}
                    data-edit-request-open={id}
                    onClick={() => guard(() => { endEdit(); setSelectedId(id); foldPanes(); setStep('note'); })}
                    title="このノートを開いて、承認するか決めます"
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${selectedId === id ? 'bg-white text-violet-700' : 'bg-white/20 hover:bg-white/30'}`}
                  >
                    <span className="truncate max-w-[12rem]">{note.title || '(無題)'}</span>
                    <span className="font-normal opacity-80">{names.length === 1 ? names[0] : `${names.length}人`}</span>
                  </button>
                );
              })}
              {ids.length > 4 && <span className="text-xs opacity-80">ほか {ids.length - 4} 件</span>}
            </div>
          );
        })()}
        {shownError && !unavailable && (
          <div className="px-4 py-2 text-sm bg-red-50 text-red-700 border-b border-red-200 flex items-center gap-2">
            <span className="flex-1"><NoteIcon name="warning" /> {shownError}</span>
            <button onClick={() => { setLocalError(null); api.clearError(); }} className="font-bold" aria-label="エラーを閉じる">×</button>
          </div>
        )}

        {recovered && !unavailable && (() => {
          const b = recovered;
          const target = b.kind === 'edit' ? notes.find(n => n.id === b.draft.id && (n.owner === me.name || n.allowEdit || n.editors.includes(me.name))) : undefined;
          const changedSince = !!target && b.kind === 'edit' && target.updatedAt !== b.baseUpdatedAt;
          const stillLoading = loading && notes.length === 0;
          return (
            <div className={`px-4 py-2 text-sm border-b flex flex-wrap items-center gap-x-3 gap-y-1.5 ${d ? 'bg-amber-900/40 border-amber-700 text-amber-100' : 'bg-amber-50 border-amber-300 text-amber-900'}`}>
              <span className="flex-1 min-w-[220px]">
                <NoteIcon name="warning" /> 保存されていない書きかけが残っています:
                <b className="mx-1">「{b.draft.title || '(無題)'}」</b>
                <span className="text-xs opacity-80">
                  ({b.kind === 'edit' && target ? '編集の途中' : '新規ノート'}・{fmtDateTime(b.savedAt)} 時点)
                </span>
                {changedSince && <span className="block text-xs mt-0.5">※ このノートはその後に更新されています。復元して保存すると、書きかけの内容で上書きされます。</span>}
              </span>
              <button
                onClick={() => guard(() => restoreBackup(b))}
                disabled={busy || stillLoading}
                className="px-3 py-1 rounded-md text-sm font-bold text-white bg-[#0193be] hover:bg-[#017a9c] disabled:opacity-50"
              >復元する</button>
              <button
                onClick={() => { clearBackup(); setRecovered(null); }}
                disabled={busy}
                className={`px-3 py-1 rounded-md text-sm border ${d ? 'border-amber-600 hover:bg-amber-900/60' : 'border-amber-400 hover:bg-amber-100'} disabled:opacity-50`}
              >破棄する</button>
            </div>
          );
        })()}

        {unavailable ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className={`max-w-lg rounded-xl border ${border} ${surface2} p-6 text-sm space-y-2`}>
              <div className="font-bold text-base">ノート機能の準備がまだ完了していません</div>
              <p>データベースにノート用のテーブルがありません。Supabase の SQL Editor で
                <code className="mx-1 px-1 rounded bg-slate-200 text-slate-800">supabase/migrations/20261031_add_notes.sql</code>
                を実行してください。</p>
              <button onClick={() => void api.reload()} className="mt-2 px-3 py-1.5 rounded-md text-white bg-[#0193be] hover:bg-[#017a9c]">再読み込み</button>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex min-h-0">
            {/* ① フォルダ */}
            <aside
              className={`${step === 'folders' ? 'flex' : 'hidden'} md:flex w-full flex-shrink-0 flex-col min-h-0 overflow-hidden ${surface2} md:transition-[width] md:duration-200 ${
                foldersFolded ? 'md:w-0 md:invisible' : `md:w-56 lg:w-60 border-r ${border}`}`}
            >
             <div className="flex flex-col flex-1 min-h-0 w-full md:w-56 lg:w-60 overflow-y-auto p-2 gap-0.5">
              {/* マイノート: 最近開いたノート・ピン留め・(あるときだけ)振り分け待ちと、自分のフォルダ */}
              <div data-side-section="mine" className={`pl-2 pb-0.5 text-[11px] font-bold tracking-wide ${muted} flex items-center gap-0.5`}>
                <span className="flex-1">マイノート</span>
                <button
                  data-reorder-toggle-side
                  onClick={toggleFolderReorder}
                  aria-pressed={folderReorder}
                  title={folderReorder ? 'フォルダの並び替えを終わります' : 'フォルダを、ドラッグして好きな順に並べ替えます(自分の画面だけの並びです)'}
                  aria-label={folderReorder ? 'フォルダの並び替えを終わる' : 'フォルダを並び替える'}
                  className={`hidden md:inline-flex items-center justify-center w-6 h-6 rounded ${folderReorder ? 'bg-[#0193be] text-white' : hoverRow}`}
                ><NoteIcon name="reorder" className="text-base" /></button>
                <button
                  onClick={() => setFolderDlg({ mode: 'create', parent: null })}
                  className={`inline-flex items-center justify-center w-6 h-6 rounded ${hoverRow}`}
                  title="フォルダを作る"
                  aria-label="フォルダを作る"
                ><PlusIcon className="w-4 h-4" /></button>
                {(
                  <button
                    onClick={() => setFoldersCollapsed(true)}
                    title="フォルダ欄をたたんで本文を広く表示します"
                    aria-label="フォルダ欄をたたむ"
                    className={`hidden md:inline-flex items-center justify-center w-8 h-8 rounded-md text-xs ${muted} ${hoverRow}`}
                  ><FoldArrow key={foldersFolded ? 'folded' : 'open'} dir="left" /></button>
                )}
              </div>
              <NoteAccordion open={folderReorder}>
                <div data-folder-reorder-hint className={`mx-1 mb-1 px-2 py-1.5 rounded-md text-xs leading-relaxed ${d ? 'bg-[#0193be]/20 text-sky-200' : 'bg-[#0193be]/10 text-[#01607a]'}`}>
                  フォルダをドラッグして並べ替えられます。あなたの画面だけの並びです。{commonOrderOn && (isAdminMe ? '共有フォルダの並びだけは、全員の画面に反映されます。' : '共有フォルダの並びは全員共通で、管理者だけが変えられます。')}
                </div>
              </NoteAccordion>
              {api.openedAvailable && <SideItem impl={sideItemImpl} v={{ kind: 'recent' }} icon={<NoteIcon name="clock" />} label="最近開いたノート" />}
              <SideItem impl={sideItemImpl} v={{ kind: 'pinned' }} icon={<NoteIcon name="star" />} label="ピン留め" count={myNotes.filter(n => n.pinned).length} />
              {/* 振り分け待ち: 行き先の無いノート(フォルダにも入っておらず、共有もしていない)があるときだけ出す */}
              {(waitingNotes.length > 0 || view.kind === 'waiting') && (
                <span data-waiting title="フォルダにも入っておらず、共有もしていないノートです。フォルダに入れると、ここから消えます(0件になると、この項目も消えます)">
                  <SideItem impl={sideItemImpl} v={{ kind: 'waiting' }} icon={<NoteIcon name="inbox" />} label="振り分け待ち" badgeAmber={waitingNotes.length} />
                </span>
              )}
              {/* 自分のフォルダと、マイノートに置くと選んだ共有フォルダ(見るだけ)。並び替えモードで、まとめて好きな順にできる */}
              {mineTopFolders.map(f => (f.owner === me.name ? renderFolder(f, 0) : renderSharedFolder(f, 0)))}

              {/* チームノート: アナウンス・共有されたノートと、その下に共有フォルダ(みんなで使うフォルダ)。
                  歯車は、共有されているフォルダがあるときだけ出す(数が増えすぎないよう、表示するものを自分で選ぶ) */}
              <div data-side-section="shared" className={`mx-1 mt-2 pl-1 pt-2 pb-0.5 border-t ${border} text-[11px] font-bold tracking-wide ${muted} flex items-center min-h-[2.25rem]`}>
                <span className="flex-1">チームノート</span>
                {sharedTopFolders.length > 0 && shownSharedFolders.length + mineSharedFolders.length > 0 && (
                  <button
                    data-shared-folder-pick
                    onClick={() => setSharedPickerOpen(true)}
                    title={`共有フォルダを、フォルダ欄のどこに表示するかを選びます(${sharedTopFolders.length}件のうち${shownSharedFolders.length + mineSharedFolders.length}件を表示中)`}
                    aria-label="表示する共有フォルダを選ぶ"
                    className={`inline-flex items-center justify-center w-6 h-6 rounded ${hoverRow}`}
                  ><NoteIcon name="settings" className="text-base" /></button>
                )}
              </div>
              <SideItem impl={sideItemImpl} v={{ kind: 'announce' }} icon={<NoteIcon name="megaphone" />} label="アナウンス" badge={unreadAnnouncements.length} count={announceNotes.length} />
              <SideItem impl={sideItemImpl} v={{ kind: 'shared' }} icon={<NoteIcon name="globe" />} label="共有されたノート" kinds={['new', 'edited', 'comment']} />
              <span data-my-shared title="自分のノートのうち、ほかの人に共有している物が並びます(共有フォルダの中のノートは、共有フォルダで見られます)">
                <SideItem impl={sideItemImpl} v={{ kind: 'myShared' }} icon={<NoteIcon name="users" />} label="自分が共有したノート" count={mySharedNotes.length} newCount={mySharedNotes.filter(n => api.editedShareIds.has(n.id)).length} />
              </span>
              {api.laterAvailable && (
                <span data-team-pinned title="ほかの人のノートのうち、自分でピン留めした物が並びます(あとで読みたいノートに。外すまで件数に数えられます)">
                  <SideItem impl={sideItemImpl} v={{ kind: 'teamPinned' }} icon={<NoteIcon name="star" />} label="ピン留め" badgeAmber={api.laterIds.size} />
                </span>
              )}
              {shownSharedFolders.map(f => renderSharedFolder(f, 0))}

              {/* 共有フォルダ: 全員が同じフォルダを見て、知識をためていく場所。フォルダを作るのは管理者(フォルダが1つも無いあいだは、管理者にだけ見出しを出す) */}
              {api.commonAvailable && (commonTopFolders.length > 0 || isAdminMe) && (
                <>
                  <div data-side-section="common" title="全員が同じフォルダを見られる場所です。手順やルールなど、みんなで使う知識を入れます" className={`mx-1 mt-1 pl-1 pb-0.5 text-[11px] font-bold tracking-wide ${muted} flex items-center min-h-[1.75rem]`}>
                    <span className="flex-1">共有フォルダ</span>
                    {isAdminMe && (
                      <button
                        data-common-folder-add
                        onClick={() => setFolderDlg({ mode: 'create', parent: null, common: true })}
                        title="共有フォルダを作ります(管理者だけ)"
                        aria-label="共有フォルダを作る"
                        className={`inline-flex items-center justify-center w-6 h-6 rounded ${hoverRow}`}
                      ><PlusIcon className="w-4 h-4" /></button>
                    )}
                  </div>
                  {commonTopFolders.map(f => renderSharedFolder(f, 0))}
                  {commonTopFolders.length === 0 && (
                    <div data-common-empty className={`px-2 py-1 text-xs leading-relaxed ${muted}`}>右の「＋」でフォルダを作ると、全員の画面に出ます。</div>
                  )}
                  {/* 共有フォルダへの申請: 管理者には確認待ちの件数、ほかの人には自分の申請と結果 */}
                  {api.commonRequestsAvailable && (isAdminMe || api.myCommonRequests.length > 0) && (
                    <div data-common-requests-sep className={`mx-2 mt-2 mb-1.5 border-t border-dashed ${border}`} />
                  )}
                  {api.commonRequestsAvailable && (isAdminMe || api.myCommonRequests.length > 0) && (
                    <button
                      data-common-requests-open
                      onClick={() => setRequestsOpen(true)}
                      title={isAdminMe ? '共有フォルダへの申請を確認します(反映・修正・却下)' : '共有フォルダに出した申請と、その結果を見ます'}
                      className={`mx-2 flex items-center justify-center gap-1.5 px-2 py-1 rounded-full border text-xs font-bold transition ${d ? 'border-[#4cc4ea]/60 text-[#4cc4ea] hover:bg-[#0193be]/20' : 'border-[#0193be]/50 text-[#0193be] hover:bg-[#0193be]/10'}`}
                    >
                      <NoteIcon name="inbox" />
                      <span>{isAdminMe ? '申請の確認' : '自分の申請'}</span>
                      {api.commonRequestBadge > 0 && (
                        <span data-common-requests-badge className="min-w-[1.25rem] h-5 px-1 rounded-full bg-red-500 text-white text-[11px] font-bold inline-flex items-center justify-center">{api.commonRequestBadge}</span>
                      )}
                    </button>
                  )}
                </>
              )}


              {/* スマホでは右上の「？」が出ないので、ここから使い方を開けるようにしておく */}
              <div className="flex-1 sm:hidden" />
              <button
                onClick={() => setHelpOpen(true)}
                className={`sm:hidden mt-3 flex items-center gap-1.5 px-2 py-2 rounded-md text-sm font-semibold ${d ? 'text-sky-300' : 'text-[#0193be]'} ${hoverRow}`}
              ><NoteIcon name="help" /> ノートの使い方</button>

             </div>
            </aside>

            {/* ①' たたまれたフォルダバー(PCのみ・クリックで展開) */}
            {foldersFolded && (
              <button
                onClick={() => setFoldersCollapsed(false)}
                title="フォルダ欄を開く"
                aria-label="フォルダ欄を開く"
                className={`hidden md:flex w-9 flex-shrink-0 flex-col items-center gap-1 pt-2 border-r ${border} ${surface2} ${hoverRow} transition`}
              >
                <span className="h-8 flex items-center flex-shrink-0"><FoldArrow dir="right" className={d ? 'text-sky-300' : 'text-[#0193be]'} /></span>
                <span className={`text-xs font-semibold whitespace-nowrap flex-shrink-0 ${muted}`} style={{ writingMode: 'vertical-rl', letterSpacing: '0.15em', height: '5em' }}>
                  フォルダ
                </span>
              </button>
            )}

            {/* ② ノート一覧 */}
            <section
              className={`${step === 'list' ? 'flex' : 'hidden'} md:flex w-full flex-shrink-0 flex-col min-h-0 overflow-hidden md:transition-[width] md:duration-200 ${
                listFolded ? 'md:w-0 md:invisible' : `md:w-72 lg:w-80 border-r ${border}`}`}
            >
             <div className="flex flex-col flex-1 min-h-0 w-full md:w-72 lg:w-80">
              <div className={`relative px-3 py-2 text-sm font-bold border-b ${border} flex items-center justify-between gap-2`}>
                <button onClick={() => setStep('folders')} className={`md:hidden flex-shrink-0 text-xs font-semibold px-2 py-1 rounded border ${border}`}><NoteIcon name="folder-open" /> フォルダ</button>
                <span className="truncate flex-1">{viewTitle}</span>
                <span className={`text-xs font-normal ${muted}`}>{visibleNotes.length}件</span>
                {currentFolder && (currentFolder.isCommon ? isAdminMe : currentFolder.owner === me.name) && !search.trim() && (
                  <span data-list-folder-gear className={`font-normal ${listFolded ? 'md:hidden' : ''}`}>
                    {folderGear(currentFolder, folderDepth(currentFolder), `flex-shrink-0 w-8 h-8 ${muted}`)}
                  </span>
                )}
                {(
                  <button
                    onClick={() => setListCollapsed(true)}
                    title="一覧をたたんで本文を広く表示します"
                    aria-label="一覧をたたむ"
                    className={`hidden md:inline-flex flex-shrink-0 items-center justify-center w-8 h-8 rounded-md text-xs ${muted} ${hoverRow}`}
                  ><FoldArrow key={listFolded ? 'folded' : 'open'} dir="left" /></button>
                )}
              </div>
              {/* 絞り込み・並び順(小さなボタン。絞り込みの中身は押したときだけ出す) */}
              <div className={`px-2 py-1 border-b ${border} flex items-center gap-1.5`}>
                {showOwnerFilter && (
                  <button
                    onClick={() => setFilterOpen(o => !o)}
                    aria-expanded={filterOpen}
                    data-filter-toggle
                    title={activeOwner ? '絞り込み中(作った人)。押すと、条件を開け閉めします' : '絞り込み(作った人で絞り込みます)'}
                    aria-label="絞り込み"
                    className={`relative inline-flex items-center justify-center w-7 h-7 rounded-md border text-[15px] transition flex-shrink-0 ${
                      activeOwner ? 'border-[#0193be] bg-[#0193be] text-white'
                        : filterOpen ? `border-[#0193be] ${d ? 'text-[#4cc4ea]' : 'text-[#0193be]'}` : `${border} ${muted} ${hoverRow}`}`}
                  >
                    <NoteIcon name="filter" />
                    {activeOwner && (
                      <span data-filter-count className={`absolute -top-1 -right-1 min-w-[14px] h-[14px] px-0.5 rounded-full bg-white text-[#0193be] border border-[#0193be] text-[10px] leading-[12px] font-bold text-center`}>1</span>
                    )}
                  </button>
                )}
                {view.kind === 'shared' && !search.trim() && (
                  <label
                    className={`inline-flex items-center gap-1 text-xs whitespace-nowrap cursor-pointer ${muted}`}
                    title="チェックを入れると、自分が作ったノートもこの一覧に出します"
                  >
                    <input
                      type="checkbox"
                      data-show-mine
                      checked={showMineInShared}
                      onChange={e => changeShowMine(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#0193be]"
                    />
                    自分のノートも表示
                  </label>
                )}
                <button
                  data-select-toggle
                  onClick={() => {
                    setPicked(new Set());
                    setBulkMsg('');
                    if (!selectMode && reorderMode) { setReorderMode(false); setDragItem(null); setDropAt(null); }
                    setSelectMode(on => !on);
                  }}
                  aria-pressed={selectMode}
                  title={selectMode ? '選択を終わります' : '選択(自分のノートを選んで、まとめてフォルダに移動したり、削除したりできます)'}
                  aria-label={selectMode ? '選択を終わる' : '選択'}
                  className={`ml-auto inline-flex items-center justify-center w-7 h-7 rounded-md border text-[15px] transition flex-shrink-0 ${
                    selectMode ? 'border-[#0193be] bg-[#0193be] text-white' : `${border} ${muted} ${hoverRow}`}`}
                ><NoteIcon name="check-square" /></button>
                <button
                  data-reorder-toggle
                  style={isRecentView || isAnnounceView || (inCommonView && !isAdminMe) ? { display: 'none' } : undefined}
                  onClick={() => { if (!reorderMode && selectMode) { setSelectMode(false); setPicked(new Set()); } toggleReorder(); }}
                  aria-pressed={reorderMode}
                  title={reorderMode ? 'ノートの並び替えを終わります' : inCommonView ? '並び替え(共有フォルダのノートを、ドラッグして並べ替えます。全員の画面の並びが変わります)' : '並び替え(ノートを、ドラッグして好きな順に並べ替えます。自分の画面だけの並びです)'}
                  aria-label={reorderMode ? '並び替えを終わる' : '並び替え'}
                  className={`inline-flex items-center justify-center w-7 h-7 rounded-md border text-[15px] transition flex-shrink-0 ${
                    reorderMode ? 'border-[#0193be] bg-[#0193be] text-white' : `${border} ${muted} ${hoverRow}`}`}
                ><NoteIcon name="reorder" /></button>
                <span
                  data-sort-button
                  style={isRecentView || isAnnounceView ? { display: 'none' } : undefined}
                  title={inCommonView ? `並び順: ${activeSort === 'manual' ? '全員共通の並び' : SORT_LABELS[activeSort]}(切り替えても、自分の画面だけです)` : `並び順: ${SORT_LABELS[sortKey]}(ピン留めしたノートは常に上に出ます)`}
                  className={`relative inline-flex items-center justify-center w-7 h-7 rounded-md border text-[15px] transition flex-shrink-0 ${border} ${muted} ${hoverRow} focus-within:ring-2 focus-within:ring-[#0193be]`}
                >
                  <NoteIcon name="sort-desc" />
                  <select
                    data-sort-select
                    value={activeSort}
                    onChange={e => { const k = e.target.value as SortKey; changeSort(k); if (k !== 'manual') { setReorderMode(false); setDragItem(null); setDropAt(null); } }}
                    aria-label={`並び順(今は ${SORT_LABELS[activeSort]})`}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-sm"
                  >
                    {(Object.keys(SORT_LABELS) as SortKey[]).map(k => <option key={k} value={k} className={d ? 'bg-slate-800 text-slate-100' : 'bg-white text-slate-800'}>{SORT_LABELS[k]}</option>)}
                  </select>
                </span>
              </div>
              <NoteAccordion open={selectMode}>
                {(() => {
                  const mineVisible = visibleNotes.filter(n => n.owner === me.name);
                  const allPicked = mineVisible.length > 0 && mineVisible.every(n => picked.has(n.id));
                  return (
                    <div data-select-bar className={`px-3 py-1.5 border-b ${border} text-xs leading-relaxed flex flex-wrap items-center gap-x-2 gap-y-1.5 ${d ? 'bg-[#0193be]/20 text-sky-200' : 'bg-[#0193be]/10 text-[#01607a]'}`}>
                      <span className="flex-1 min-w-[9rem]">{bulkMsg
                        ? <b data-select-msg>✓ {bulkMsg}</b>
                        : <>移動・削除したい<b>自分のノート</b>を押して選びます{mineVisible.length === 0 ? '(この一覧には、自分のノートがありません)' : ''}</>}</span>
                      <button
                        data-select-all
                        onClick={() => setPicked(prev => {
                          const next = new Set(prev);
                          if (allPicked) mineVisible.forEach(n => next.delete(n.id)); else mineVisible.forEach(n => next.add(n.id));
                          return next;
                        })}
                        disabled={mineVisible.length === 0}
                        className={`px-2 py-1 rounded-md border ${border} ${d ? 'bg-[#1a2234]' : 'bg-white'} ${hoverRow} disabled:opacity-40 whitespace-nowrap`}
                      >{allPicked ? 'すべて外す' : 'すべて選ぶ'}</button>
                      <select
                        data-select-move
                        value=""
                        disabled={busy || picked.size === 0}
                        onChange={e => { const v = e.target.value; if (!v) return; void handleBulkMove(v === '__none__' ? null : v); }}
                        aria-label="選んだノートを、フォルダへ移動"
                        title={picked.size === 0 ? '先に、移動したいノートを選びます' : '選んだノートを、自分のフォルダへまとめて移動します'}
                        className={`${inputCls} !w-auto !py-1 !text-xs max-w-[11rem] disabled:opacity-40`}
                      >
                        <option value="">{picked.size}件をフォルダへ移動…</option>
                        <option value="__none__">フォルダから出す</option>
                        {flatFolders.map(({ folder, depth }) => <option key={folder.id} value={folder.id}>{folderIndent(depth)}{folder.name}</option>)}
                      </select>
                      <button
                        data-select-delete
                        onClick={() => { setLocalError(null); setBulkDeleteOpen(true); }}
                        disabled={busy || picked.size === 0}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-40 whitespace-nowrap"
                      ><TrashIcon className="w-3.5 h-3.5" />{picked.size}件を削除</button>
                    </div>
                  );
                })()}
              </NoteAccordion>
              <NoteAccordion open={reorderMode}>
                <div data-reorder-hint className={`px-3 py-1.5 border-b ${border} text-xs leading-relaxed ${d ? 'bg-[#0193be]/20 text-sky-200' : 'bg-[#0193be]/10 text-[#01607a]'}`}>
                  {inCommonView ? 'ノートをドラッグして並べ替えられます。共有フォルダの並びは、全員の画面に反映されます。' : 'ノートをドラッグして並べ替えられます。あなたの画面だけの並びです。'}
                </div>
              </NoteAccordion>
              <NoteAccordion open={filterOpen && showOwnerFilter}>
                <div className={`px-2 py-1.5 border-b ${border} ${surface2} flex flex-wrap items-center gap-1.5`}>
                  {showOwnerFilter && (
                    <select
                      value={activeOwner}
                      onChange={e => setOwnerFilter(e.target.value)}
                      aria-label="作った人で絞り込む"
                      title="作った人で絞り込む"
                      className={`${inputCls} !py-1 !text-xs min-w-0 flex-1 basis-24 ${activeOwner ? '!border-[#0193be] font-bold' : ''}`}
                    >
                      <option value="">作った人: 全員</option>
                      {ownerOptions.map(([o, c]) => <option key={o} value={o}>{o === me.name ? `${o}(自分)` : o} ({c})</option>)}
                    </select>
                  )}
                  {activeOwner && (
                    <button
                      onClick={() => { setOwnerFilter(''); }}
                      className={`text-xs px-2 py-1 rounded border ${border} ${hoverRow} whitespace-nowrap`}
                    >解除</button>
                  )}
                </div>
              </NoteAccordion>
              <div className="flex-1 overflow-y-auto">
                {draft && (
                  <button
                    onClick={() => setStep('note')}
                    className={`w-full text-left px-3 py-2.5 border-b ${border} ${d ? 'bg-amber-900/30' : 'bg-amber-50'}`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className={`truncate flex-1 text-sm font-semibold ${draft.title ? '' : muted}`}>{draft.title || '(無題)'}</span>
                      <span className="bg-amber-500 text-white text-[10px] font-bold rounded-full px-1.5">未保存</span>
                    </div>
                    <div className={`text-xs mt-0.5 ${muted}`}>新規ノート — 「保存」を押すと作成されます</div>
                  </button>
                )}
                {/* アナウンス: 未確認 / 確認済み / 自分が出した を切り替えて、その中を検索・出した人で絞る */}
                {isAnnounceView && (
                  <div data-ann-bar className={`px-2 py-2 border-b ${border} space-y-1.5`}>
                    <div className="flex gap-1">
                      {([['unread', '未確認'], ['done', '確認済み'], ['mine', '自分が出した']] as const).map(([key, label]) => (
                        <button
                          key={key}
                          data-ann-tab={key}
                          aria-pressed={annTab === key}
                          onClick={() => { setAnnTab(key); setAnnOwner(''); }}
                          className={`flex-1 px-1.5 py-1 rounded-md text-xs font-bold whitespace-nowrap border ${annTab === key
                            ? 'border-[#0193be] bg-[#0193be] text-white'
                            : `${border} ${hoverRow}`}`}
                        >{label}<span className="ml-1 font-normal opacity-80">{annLists[key].length}</span></button>
                      ))}
                    </div>
                    <div className="flex gap-1">
                      <input
                        data-ann-search
                        value={annQuery}
                        onChange={e => setAnnQuery(e.target.value)}
                        placeholder="アナウンスの中を検索"
                        className={`flex-1 min-w-0 rounded-md border px-2 py-1 text-xs outline-none focus:border-[#0193be] ${d ? 'bg-slate-800 border-slate-600' : 'bg-white border-slate-300'}`}
                      />
                      {annTab !== 'mine' && (
                        <select
                          data-ann-owner
                          value={annOwner}
                          onChange={e => setAnnOwner(e.target.value)}
                          title="出した人で絞り込みます"
                          className={`max-w-[7.5rem] rounded-md border px-1 py-1 text-xs ${d ? 'bg-slate-800 border-slate-600' : 'bg-white border-slate-300'}`}
                        >
                          <option value="">出した人: 全員</option>
                          {Array.from(new Set(annLists[annTab].map(n => n.owner))).sort((a, b) => a.localeCompare(b, 'ja')).map(name => <option key={name} value={name}>{name}</option>)}
                        </select>
                      )}
                    </div>
                  </div>
                )}
                {/* 共有されたノート: 印の種類(NEW・更新・コメント)で絞る。件数のある種類だけ出す */}
                {view.kind === 'shared' && !search.trim() && (activeKind || (Object.keys(shareKindCounts) as ShareKind[]).some(k => shareKindCounts[k] > 0)) && (
                  <div data-kind-bar className={`px-2 py-1.5 border-b ${border} flex flex-wrap items-center gap-1`}>
                    <button
                      data-kind-all
                      aria-pressed={!activeKind}
                      onClick={() => setKindFilter('')}
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${!activeKind ? 'border-[#0193be] bg-[#0193be] text-white' : `${border} ${hoverRow}`}`}
                    >すべて</button>
                    {(Object.keys(shareKindCounts) as ShareKind[]).filter(k => shareKindCounts[k] > 0 || activeKind === k).map(k => (
                      <button
                        key={k}
                        data-kind-filter={k}
                        aria-pressed={activeKind === k}
                        title={`${SHARE_KIND_STYLE[k].what}だけを並べます`}
                        onClick={() => setKindFilter(cur => (cur === k ? '' : k))}
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${activeKind === k ? `border-transparent ${SHARE_KIND_STYLE[k].cls}` : `${border} ${hoverRow}`}`}
                      >{SHARE_KIND_STYLE[k].label} {shareKindCounts[k]}</button>
                    ))}
                  </div>
                )}
                {loading && notes.length === 0 ? (
                  <div className={`p-4 text-sm ${muted}`}>読み込み中…</div>
                ) : visibleNotes.length === 0 ? (
                  draft ? null : <div className={`p-4 text-sm ${muted}`}>
                    {activeOwner || activeKind ? '絞り込みに一致するノートがありません。' : search.trim() ? '一致するノートがありません。' : view.kind === 'teamPinned' ? 'ピン留めしたノートはありません。ほかの人のノートを開いて、タイトルの右の ☆ を押すと、ここに並びます。' : view.kind === 'announce' ? (annQuery.trim() || annOwner ? '一致するアナウンスがありません。' : annTab === 'unread' ? 'まだ確認していないアナウンスはありません。' : annTab === 'done' ? '確認済みのアナウンスはありません。' : '自分が出したアナウンスはありません。') : view.kind === 'recent' ? 'ノートを開くと、ここに開いた順で並びます。' : view.kind === 'myShared' ? '共有しているノートはありません。ノートの公開範囲を「全員」や「特定メンバー」にすると、ここに並びます。' : view.kind === 'waiting' ? '振り分け待ちのノートはありません。' : 'ノートがありません。「＋ 新規ノート」で作成できます。'}
                  </div>
                ) : !isAnnounceView ? visibleNotes.map(n => renderNoteRow(n)) : (() => {
                  // 出した日でまとめる: 今日 / 今週 / 今月 / それ以前
                  const today = todayJst();
                  const [ty, tm, td] = today.split('-').map(Number);
                  const mon = new Date(Date.UTC(ty, tm - 1, td));
                  mon.setUTCDate(mon.getUTCDate() - ((mon.getUTCDay() + 6) % 7));
                  const weekStart = mon.toISOString().slice(0, 10);
                  const monthStart = `${today.slice(0, 8)}01`;
                  const groupOf = (n: Note) => {
                    const day = new Date(new Date(n.announcedAt ?? n.updatedAt).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
                    return day >= today ? '今日' : day >= weekStart ? '今週' : day >= monthStart ? '今月' : 'それ以前';
                  };
                  let last = '';
                  return visibleNotes.map(n => {
                    const g = groupOf(n);
                    const head = g !== last;
                    last = g;
                    return (
                      <React.Fragment key={n.id}>
                        {head && <div data-ann-group={g} className={`px-3 py-1 text-[11px] font-bold tracking-wide border-b ${border} ${surface2} ${muted}`}>{g}</div>}
                        {renderNoteRow(n)}
                      </React.Fragment>
                    );
                  });
                })()}
              </div>
             </div>
            </section>

            {/* ②' たたまれた一覧バー(PCのみ・クリックで展開) */}
            {listFolded && (
              <button
                onClick={() => setListCollapsed(false)}
                title="ノート一覧を開く"
                aria-label="ノート一覧を開く"
                className={`hidden md:flex w-9 flex-shrink-0 flex-col items-center gap-1 pt-2 border-r ${border} ${surface2} ${hoverRow} transition`}
              >
                <span className="h-8 flex items-center flex-shrink-0"><FoldArrow dir="right" className={d ? 'text-sky-300' : 'text-[#0193be]'} /></span>
                <span className={`text-xs font-semibold whitespace-nowrap flex-shrink-0 ${muted}`} style={{ writingMode: 'vertical-rl', letterSpacing: '0.15em', height: '6em' }}>
                  ノート一覧
                </span>
                <span className={`flex-shrink-0 text-[10px] font-bold rounded-full px-1.5 py-0.5 ${d ? 'bg-slate-700 text-slate-200' : 'bg-slate-200 text-slate-600'}`}>{visibleNotes.length}</span>
              </button>
            )}

            {/* ③ 本文 */}
            <section className={`${step === 'note' ? 'flex' : 'hidden'} md:flex flex-1 min-w-0 flex-col min-h-0`}>
              {renderNotePane()}
            </section>
          </div>
        )}
      </div>

      {helpOpen && <NotesHelpModal isDarkMode={d} onClose={() => setHelpOpen(false)} />}

      {historyOpen && selected && (
        <NoteHistoryModal
          note={selected}
          isDarkMode={d}
          canRestore={canEdit}
          onClose={() => setHistoryOpen(false)}
          onRestore={async v => { await api.saveNote(selected.id, { title: v.title, body: v.body }); }}
        />
      )}

      <ConfirmationModal
        isOpen={overwriteConfirm}
        onClose={() => setOverwriteConfirm(false)}
        onConfirm={() => { setOverwriteConfirm(false); void handleSaveEdit(true); }}
        title="他の人がこのノートを更新しています"
        titleClassName="text-amber-600"
        confirmLabel="上書きして保存"
        cancelLabel="編集に戻る"
      >
        <p>あなたが編集している間に、{selected?.updatedBy && selected.updatedBy !== me.name ? `${selected.updatedBy} さんが` : '他の人が'}このノートを更新しました。</p>
        <p className="mt-2 text-sm">このまま保存すると、あなたの内容で上書きされます。相手の内容は「履歴」に残るので、あとで見たり戻したりできます。</p>
      </ConfirmationModal>

      {/* 表示する共有フォルダを選ぶ */}
      {sharedPickerOpen && (
        <NoteSharedFolderPicker
          entries={sharedTopFolders.map(f => ({ folder: f, childNames: descendantFolderIds(sharedFolders, f.id).map(id => sharedFolders.find(x => x.id === id)?.name ?? ''), noteCount: sharedFolderNoteCount(f.id) }))}
          shown={api.shownFolders}
          isDarkMode={d}
          onChange={(id, place) => { api.showSharedFolder(id, place).catch((e: any) => setLocalError(e?.message ?? '共有フォルダの表示設定を保存できませんでした')); }}
          onClose={() => setSharedPickerOpen(false)}
        />
      )}

      {/* 共同フォルダに入れるとき: 公開範囲をフォルダにそろえるか */}
      {/* 共有フォルダに入れるとき: 全員が見られて、全員が編集できるようになることを確かめる */}
      {contribPut && contribPut.folder.isCommon && createPortal(
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-[90]" onClick={() => setContribPut(null)}>
          <div data-common-put className={`${d ? 'bg-[#1a2234] text-slate-200' : 'bg-white text-slate-700'} rounded-xl shadow-2xl w-full max-w-md p-5 space-y-3`} onClick={e => e.stopPropagation()}>
            <h2 className="text-lg font-bold"><NoteIcon name="folder-open" /> {mustRequest ? '共有フォルダに申請しますか?' : '共有フォルダに入れますか?'}</h2>
            {mustRequest ? (
              <>
                <p className="text-sm leading-relaxed">
                  「{contribPut.folder.name}」は共有フォルダです。<b>管理者が確認してから</b>、共有フォルダに入ります。{contribPut.target === 'draft' ? '「申請する」を押したときに、申請されます。' : 'それまで、ノートは今の場所のままです。'}
                </p>
                <p className={`text-xs leading-relaxed ${muted}`}>入ったノートは全員が見られます。入ったあとに内容を直すときも、申請になります(動かす・削除するのは管理者だけです)。</p>
              </>
            ) : (
              <>
                <p className="text-sm leading-relaxed">
                  「{contribPut.folder.name}」は共有フォルダです。入れると、このノートは<b>{api.commonRequestsAvailable ? '全員が見られる' : '全員が見られて、全員が編集できる'}</b>ようになります。
                </p>
                <p className={`text-xs leading-relaxed ${muted}`}>だれかが書き換えても、「履歴」から前の内容に戻せます。共有フォルダから出すときは、フォルダの欄で、ほかのフォルダか「フォルダなし」を選びます。</p>
              </>
            )}
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button onClick={() => setContribPut(null)} className={`px-3 py-2 rounded-lg border text-sm ${border}`}>キャンセル</button>
              <button data-common-put-ok onClick={() => confirmContribPut(true)} className="px-4 py-2 rounded-lg bg-[#0193be] text-white text-sm font-bold">{mustRequest ? (contribPut.target === 'draft' ? 'このフォルダで作る' : '申請する') : '共有フォルダに入れる'}</button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {requestsOpen && (
        <NoteCommonRequests
          isAdmin={isAdminMe}
          requests={isAdminMe ? api.pendingCommonRequests : api.myCommonRequests}
          folders={folders}
          notes={notes}
          isDarkMode={d}
          onApprove={async (req, edited) => {
            const saved = await api.approveCommonRequest(req, edited);
            // 反映で共有フォルダの中身が変わった: アナウンスするかを聞く
            if (saved) setCommonAnnounceAsk({ noteId: saved.id, what: 'approve' });
          }}
          onReject={api.rejectCommonRequest}
          onWithdraw={r => api.withdrawCommonRequest(r.id)}
          onFinish={r => api.finishCommonRequest(r.id)}
          onKeep={async r => {
            await api.addNote({ title: r.title, body: r.body, visibility: 'private' });
            if (r.status === 'pending') await api.withdrawCommonRequest(r.id);
            else await api.finishCommonRequest(r.id);
          }}
          onUploadImage={file => uploadNoteImage(file, me.name)}
          onUploadFile={uploadNoteFile}
          onClose={() => setRequestsOpen(false)}
        />
      )}
      {contribPut && !contribPut.folder.isCommon && createPortal(
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-[90]" onClick={() => setContribPut(null)}>
          <div data-contrib-put className={`${d ? 'bg-[#1a2234] text-slate-200' : 'bg-white text-slate-700'} rounded-xl shadow-2xl w-full max-w-md p-5 space-y-3`} onClick={e => e.stopPropagation()}>
            <h2 className="text-lg font-bold"><NoteIcon name="folder" /> 公開範囲をフォルダにそろえますか?</h2>
            <p className="text-sm leading-relaxed">
              「{contribPut.folder.name}」({contribPut.folder.owner} さんの共同フォルダ)は、
              <b>{VISIBILITY_LABELS[contribPut.folder.visibility]}{contribPut.folder.visibility === 'members' ? `(${sharedLabel(contribPut.folder.sharedWith)})` : ''}</b>
              に公開されています。このノートの公開範囲は、それと違います。
            </p>
            <p className={`text-xs leading-relaxed ${muted}`}>そろえないときは、フォルダを見られる人でも、このノートが見えないことがあります。</p>
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button onClick={() => setContribPut(null)} className={`px-3 py-2 rounded-lg border text-sm ${border}`}>キャンセル</button>
              <button data-contrib-put-keep onClick={() => confirmContribPut(false)} className={`px-3 py-2 rounded-lg border text-sm ${border} ${hoverRow}`}>そのまま入れる</button>
              <button data-contrib-put-align onClick={() => confirmContribPut(true)} className="px-4 py-2 rounded-lg bg-[#0193be] text-white text-sm font-bold">そろえて入れる</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* フォルダ作成・設定 */}
      {folderDlg && (
        <NoteFolderDialog
          mode={folderDlg.mode}
          owner={me.name}
          users={users}
          isDarkMode={d}
          parentName={folderDlg.mode === 'create' ? folderDlg.parent?.name : undefined}
          initialName={folderDlg.mode === 'edit' ? folderDlg.folder.name : ''}
          initialVisibility={folderDlg.mode === 'edit' ? folderDlg.folder.visibility : (folderDlg.parent?.visibility ?? 'private')}
          initialSharedWith={folderDlg.mode === 'edit' ? folderDlg.folder.sharedWith : (folderDlg.parent?.sharedWith ?? [])}
          appliesToContents={folderDlg.mode === 'edit'}
          subfolderCount={folderDlg.mode === 'edit' ? descendantFolderIds(myFolders, folderDlg.folder.id).length : 0}
          common={folderDlg.mode === 'edit' ? !!folderDlg.folder.isCommon : !!(folderDlg.common || folderDlg.parent?.isCommon)}
          initialContributors={folderDlg.mode === 'edit' ? folderDlg.folder.contributors : (folderDlg.parent?.contributors ?? [])}
          noteCount={folderDlg.mode === 'edit' ? (() => {
            const ids = new Set([folderDlg.folder.id, ...descendantFolderIds(myFolders, folderDlg.folder.id)]);
            return myNotes.filter(n => !!n.folderId && ids.has(n.folderId)).length;
          })() : 0}
          onClose={() => setFolderDlg(null)}
          onSubmit={async (name) => {
            if (folderDlg.mode === 'create') {
              // 共有フォルダ(棚のフォルダのサブフォルダも)は、いつも全員に公開
              const f = folderDlg.common || folderDlg.parent?.isCommon
                ? await api.addFolder({ name, parentId: folderDlg.parent?.id ?? null, isCommon: true })
                : await api.addFolder({ name, parentId: folderDlg.parent?.id ?? null });
              // 新規ノートの作成画面から作ったフォルダは、そのノートの行き先にする(画面は動かさない)
              if (folderDlg.forDraft) { setDraft(cur => (cur ? { ...cur, folderId: f.id } : cur)); return; }
              setView({ kind: 'folder', folderId: f.id });
              setSearch('');
            } else {
              const f = folderDlg.folder;
              if (name !== f.name) await api.renameFolder(f.id, name);
            }
          }}
        />
      )}

      <ConfirmationModal
        isOpen={!!pendingAction}
        onClose={() => setPendingAction(null)}
        onConfirm={() => {
          const fn = pendingAction;
          setPendingAction(null);
          if (!recovered) clearBackup();   // 自分で「破棄」を選んだ書きかけは、控えも消す
          setDraft(null);
          endEdit();
          setTagInput('');
          fn?.();
        }}
        title="保存していない内容があります"
        titleClassName="text-red-600"
        confirmLabel="破棄して移動"
        cancelLabel="編集に戻る"
      >
        <p>{editDirty ? 'ノートの変更はまだ保存されていません。このまま進むと、変更は破棄されます。' : '新規ノートはまだ保存されていません。このまま移動すると、入力した内容は破棄されます。'}</p>
      </ConfirmationModal>

      <ConfirmationModal
        isOpen={!!deleteNoteTarget}
        onClose={() => setDeleteNoteTarget(null)}
        onConfirm={handleDeleteNote}
        title="ノートを削除"
        titleClassName="text-red-600"
        confirmLabel="削除する"
      >
        <p>「{deleteNoteTarget?.title || '(無題)'}」を削除します。この操作は元に戻せません。</p>
        {api.expiryAvailable && deleteNoteTarget && deleteNoteTarget.visibility !== 'private' && (
          <p className="mt-2 text-sm">ほかの人が自分のフォルダに入れていた場合は、その人のところにコピーが残ります。</p>
        )}
      </ConfirmationModal>

      <ConfirmationModal
        isOpen={!!deleteFolderTarget}
        onClose={() => setDeleteFolderTarget(null)}
        onConfirm={handleDeleteFolder}
        title="フォルダを削除"
        titleClassName="text-red-600"
        confirmLabel="削除する"
      >
        <p>フォルダ「{deleteFolderTarget?.name}」を削除します。</p>
        <p className="mt-2 text-sm">中のノートは削除されません。非公開のノートは「振り分け待ち」に、共有しているノートは「自分が共有したノート」に残ります。サブフォルダがある場合は、その中のサブフォルダもまとめて削除されます。</p>
      </ConfirmationModal>

      <ConfirmationModal
        isOpen={bulkDeleteOpen}
        onClose={() => setBulkDeleteOpen(false)}
        onConfirm={handleBulkDelete}
        title={`${picked.size}件のノートを削除`}
        titleClassName="text-red-600"
        confirmLabel={`${picked.size}件を削除する`}
      >
        {(() => {
          const list = notes.filter(n => picked.has(n.id) && n.owner === me.name);
          const sharedCount = list.filter(n => n.visibility !== 'private').length;
          const announceCount = list.filter(n => n.isAnnouncement).length;
          return (
            <>
              <p>選んだ {list.length} 件のノートを削除します。<b>削除したノートは、元に戻せません。</b></p>
              <ul data-bulk-delete-list className="mt-2 text-sm list-disc pl-5 space-y-0.5">
                {list.slice(0, 6).map(n => <li key={n.id} className="truncate">{n.title || '(無題)'}</li>)}
                {list.length > 6 && <li className="list-none -ml-5">ほか {list.length - 6} 件</li>}
              </ul>
              {sharedCount > 0 && (
                <p className="mt-2 text-sm text-amber-600">
                  共有しているノートが {sharedCount} 件{announceCount > 0 ? `(うちアナウンス中 ${announceCount} 件)` : ''}含まれています。ほかの人からも見えなくなります。ほかの人が自分のフォルダに入れていた場合は、その人のところにコピーが残ります。
                </p>
              )}
            </>
          );
        })()}
      </ConfirmationModal>

      {commonAnnounceAsk && (() => {
        const target = notes.find(x => x.id === commonAnnounceAsk.noteId);
        if (!target) return null;
        const done = commonAnnounceAsk.what === 'new' ? '共有フォルダにノートを作りました。' : commonAnnounceAsk.what === 'approve' ? '申請を、共有フォルダに反映しました。' : '共有フォルダのノートを保存しました。';
        return createPortal(
          <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-[95]" onClick={e => e.stopPropagation()}>
            <div data-common-announce-ask role="dialog" aria-modal="true" className={`${d ? 'bg-[#1a2234] text-slate-200' : 'bg-white text-slate-700'} rounded-xl shadow-2xl w-full max-w-md p-5 space-y-3`}>
              <h3 className="text-base font-bold flex items-center gap-1.5"><NoteIcon name="megaphone" /> この変更をアナウンスしますか?</h3>
              <p className="text-sm">{done}</p>
              <p className="text-sm font-semibold truncate">「{target.title || '(無題)'}」</p>
              <p className={`text-xs leading-relaxed ${muted}`}>アナウンスすると、全員に通知が届き、「確認しました」の状況を見られます。誤字の直しなど、知らせるほどでない変更は「しない」でかまいません。</p>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  data-common-announce-yes
                  onClick={() => { setCommonAnnounceAsk(null); setRequestsOpen(false); setAnnounceTarget(target); }}
                  className="px-4 py-2 rounded-md text-sm font-bold text-white bg-[#0193be] hover:bg-[#017a9c]"
                >アナウンスする</button>
                <button
                  data-common-announce-no
                  autoFocus
                  onClick={() => setCommonAnnounceAsk(null)}
                  className={`px-4 py-2 rounded-md text-sm border ${border} ${hoverRow}`}
                >しない</button>
              </div>
            </div>
          </div>,
          document.body
        );
      })()}
      <ConfirmationModal
        isOpen={!!announceTarget}
        onClose={() => setAnnounceTarget(null)}
        onConfirm={handleAnnounce}
        title={announceTarget?.isAnnouncement ? '再アナウンスしますか?' : 'アナウンスしますか?'}
        confirmLabel={announceTarget?.isAnnouncement ? '再アナウンスする' : 'アナウンスする'}
      >
        {announceTarget && (
          <>
            <p>「{announceTarget.title || '(無題)'}」を、閲覧できる {getRecipients({ ...announceTarget, announcedAt: null }, users).filter(name => name !== me.name).length} 名にアナウンスします。</p>
            <p className="mt-2 text-sm">対象の方にはプッシュ通知(通知を許可している場合)とヘッダーのバッジでお知らせし、「確認しました」の状況を確認できます。</p>
            {announceTarget.isAnnouncement && <p className="mt-2 text-sm text-amber-600">再アナウンスすると、これまでの確認状況はリセットされます。</p>}
            <div className="mt-3">
              <AnnounceOptionFields
                important={announceOpts.important} due={announceOpts.due} dark={false}
                onChange={next => setAnnounceOpts(cur => ({ ...cur, ...next }))}
                expires={announceOpts.expires}
                onExpires={canExpire(announceTarget) ? (next => setAnnounceOpts(cur => ({ ...cur, expires: next }))) : undefined}
              />
            </div>
          </>
        )}
      </ConfirmationModal>
    </div>
    </>,
    document.body
  );
};

export default NotesPanel;
