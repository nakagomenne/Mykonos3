// hooks/useNotes.ts
// ============================================================
// ノート機能の状態管理フック
//   - 取得 / Realtime 反映 / 楽観的更新 + デバウンス保存
//   - 未確認のアナウンスの集計
// App で1回だけ呼び出し、NotesPanel に渡す(ヘッダーのバッジ・アナウンス通知のため
// パネルを閉じていても常に動かす)
// ============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Note, NoteFolder, NoteRead, NoteVisibility, User } from '../types';
import * as svc from '../services/notesService';

export type NoteSaveState = 'idle' | 'saving' | 'saved' | 'error';

interface UseNotesOptions {
  me: User | null;
  /** メンバーの一覧(自分の案内可能商材と、入った日を知るため。商材で公開されたノートの判定に使う) */
  users?: User[];
  /** 他の人がアナウンスしたときに呼ばれる(プッシュ通知用) */
  onAnnounce?: (note: Note, isReminder?: boolean) => void;
  /** 自分が作った・編集した・コメントしたノートに、他の人がコメントしたときに呼ばれる(プッシュ通知用) */
  onComment?: (note: Note, comment: svc.NoteComment) => void;
  /** 他の人が、自分あてにノートを共有したときに呼ばれる(プッシュ通知用。アナウンスつきの共有は onAnnounce で知らせる) */
  onShared?: (note: Note) => void;
  /**
   * 共同編集の申請まわりの出来事(プッシュ通知用)
   *   request  自分が承認できるノートに、申請が入った(from = 申請した人)
   *   approved 自分の申請が承認された
   */
  onEditRequest?: (note: Note, kind: 'request' | 'approved', from?: string) => void;
  /** 自分が編集できるノート(自分が作った・編集者に入っている・前に編集した)の題名か本文を、ほかの人が編集したときに呼ばれる(プッシュ通知用) */
  onEdited?: (note: Note) => void;
}

const SAVE_DEBOUNCE_MS = 900;

/** あるフォルダの下にある全部のフォルダ(サブフォルダの、そのまたサブフォルダも)の ID */
const folderDescendants = (list: NoteFolder[], id: string): string[] => {
  const out: string[] = [];
  const walk = (pid: string) => list.forEach(f => { if (f.parentId === pid && f.id !== id && !out.includes(f.id)) { out.push(f.id); walk(f.id); } });
  walk(id);
  return out;
};

export function useNotes({ me, users, onAnnounce, onComment, onShared, onEditRequest, onEdited }: UseNotesOptions) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [folders, setFolders] = useState<NoteFolder[]>([]);
  const [reads, setReads] = useState<NoteRead[]>([]);
  /** 確認済みの情報を1回は読み込み終えたか(読み込み前に「未確認」と誤って出さないため) */
  const [readsLoaded, setReadsLoaded] = useState(false);
  /** ノートの一覧を1回は読み込み終えたか */
  const notesLoadedRef = useRef(false);
  const [loading, setLoading] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<NoteSaveState>('idle');

  const meName = me?.name ?? '';
  const meIsAdmin = !!(me?.isAdmin || me?.isSuperAdmin);
  // 自分の最新の登録内容(案内可能商材・入った日)。メンバーの一覧にまだ無いときは、ログイン時の内容を使う
  const meData = useMemo(() => users?.find(u => u.name === meName) ?? me, [users, meName, me]);
  const meProductsKey = [...(meData?.availableProducts ?? [])].sort().join('\n');
  const meCreatedAt = meData?.createdAt;
  const meIsLinePre = !!meData?.isLinePrechecker;
  const meIsElec = !!meData?.isElecChecker;
  const viewer = useMemo(
    () => (meName ? { name: meName, isAdmin: meIsAdmin, isSuperAdmin: false, availableProducts: meProductsKey ? meProductsKey.split('\n') : [], isLinePrechecker: meIsLinePre, isElecChecker: meIsElec } : null),
    [meName, meIsAdmin, meProductsKey, meIsLinePre, meIsElec]
  );
  const viewerRef = useRef(viewer);
  useEffect(() => { viewerRef.current = viewer; }, [viewer]);

  const notesRef = useRef<Note[]>([]);
  useEffect(() => { notesRef.current = notes; }, [notes]);
  const foldersRef = useRef<NoteFolder[]>([]);
  useEffect(() => { foldersRef.current = folders; }, [folders]);
  /**
   * 共有フォルダを直接変えられない人か(申請の仕組みが使えて、管理者でない)。
   * このときは、共有フォルダのノートの保存・削除・移動を止める(画面側は、代わりに「申請」を出す)
   */
  const commonLockedRef = useRef(false);
  const isCommonFolderId = (id: string | null | undefined) => !!id && foldersRef.current.some(f => f.id === id && !!f.isCommon);
  /** この変更が、共有フォルダの決まりで止められるか(ピン留めだけの変更は、自分の目印なので通す) */
  const commonBlocked = (noteId: string | null, patch?: svc.NotePatch): boolean => {
    if (!commonLockedRef.current) return false;
    if (patch && isCommonFolderId(patch.folderId)) return true;
    const note = noteId ? notesRef.current.find(n => n.id === noteId) : undefined;
    if (!note || !isCommonFolderId(note.folderId)) return false;
    if (patch && Object.keys(patch).every(k => k === 'pinned')) return false;
    return true;
  };
  const readsRef = useRef<NoteRead[]>([]);
  useEffect(() => { readsRef.current = reads; }, [reads]);
  const onEditRequestRef = useRef(onEditRequest);
  useEffect(() => { onEditRequestRef.current = onEditRequest; }, [onEditRequest]);
  const onAnnounceRef = useRef(onAnnounce);
  useEffect(() => { onAnnounceRef.current = onAnnounce; }, [onAnnounce]);
  const onCommentRef = useRef(onComment);
  useEffect(() => { onCommentRef.current = onComment; }, [onComment]);
  const onSharedRef = useRef(onShared);
  const onEditedRef = useRef(onEdited);
  useEffect(() => { onEditedRef.current = onEdited; }, [onEdited]);
  /** 自分が編集したことのあるノートのID(下の editedNoteIds と同じ中身。通知の判定用) */
  const editedIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => { onSharedRef.current = onShared; }, [onShared]);

  // 保存待ちの変更 / 保存中のノート(自分の編集を Realtime のエコーで上書きしないため)
  const pending = useRef(new Map<string, svc.NotePatch>());
  const timers = useRef(new Map<string, number>());
  const inflight = useRef(new Set<string>());

  // ── 取得 ──────────────────────────────────────────────
  const load = useCallback(async () => {
    const v = viewerRef.current;
    if (!v) return;
    try {
      const [f, fetched] = await Promise.all([svc.fetchFolders(v), svc.fetchNotes(v)]);
      // 自動で削除する日を過ぎたノートは、まだデータベースに残っていても出さない
      const today = svc.todayJst();
      const n = fetched.filter(x => !svc.isNoteExpired(x, today));
      setFolders(f);
      setNotes(n);
      notesLoadedRef.current = true;
      // アナウンスが1件も無ければ、確認済みの情報を取りに行く必要がないので「読み込み済み」にする
      if (!n.some(x => x.isAnnouncement)) setReadsLoaded(true);
      setUnavailable(false);
      setError(null);
    } catch (e: any) {
      if (e instanceof svc.NotesUnavailableError) setUnavailable(true);
      else setError(e?.message ?? 'ノートの取得に失敗しました');
    }
  }, []);

  const loadFolders = useCallback(async () => {
    const v = viewerRef.current;
    if (!v) return;
    try { setFolders(await svc.fetchFolders(v)); } catch { /* 次回の load で回復 */ }
  }, []);

  const loadReads = useCallback(async () => {
    const ids = notesRef.current.filter(n => n.isAnnouncement).map(n => n.id);
    if (ids.length === 0) {
      setReads([]);
      // ノートの一覧がまだ届いていないときは「読み込み済み」にしない(未確認を誤って出さないため)
      if (notesLoadedRef.current) setReadsLoaded(true);
      return;
    }
    try { setReads(await svc.fetchNoteReads(ids)); } catch { /* 既読は補助情報なので無視 */ }
    setReadsLoaded(true);
  }, []);

  useEffect(() => {
    if (!viewer) {
      setNotes([]); setFolders([]); setReads([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    load().finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [viewer, load]);

  // アナウンスノートの集合が変わったら既読を取り直す
  const announcedKey = useMemo(
    () => notes.filter(n => n.isAnnouncement).map(n => `${n.id}:${n.announcedAt ?? ''}`).sort().join(','),
    [notes]
  );
  useEffect(() => { void loadReads(); }, [announcedKey, loadReads]);

  // ── Realtime ──────────────────────────────────────────
  useEffect(() => {
    if (!viewer || unavailable) return;
    let readTimer: number | undefined;
    let folderTimer: number | undefined;
    const unsubscribe = svc.subscribeToNotes({
      onNote: (event, row, oldRow) => {
        const v = viewerRef.current;
        if (!v) return;
        if (event === 'DELETE') {
          const id = oldRow?.id;
          if (id) setNotes(prev => prev.filter(n => n.id !== id));
          return;
        }
        if (!row) return;
        const prev = notesRef.current.find(n => n.id === row.id);
        const note = svc.rowToNote(row);
        // 大きい本文は Realtime で省略されることがあるため、前回の値を引き継ぐ
        if (row.body === undefined && prev) note.body = prev.body;
        if (row.source_snapshot === undefined && prev) note.sourceSnapshot = prev.sourceSnapshot;

        if (!svc.canView(note, v)) {
          setNotes(p => p.filter(n => n.id !== note.id));
          return;
        }
        // 自分の申請が承認されたのを検知(それまで入っていなかった「編集できる人」に、自分が入ったとき)
        if (prev && note.owner !== v.name && !prev.editors.includes(v.name) && note.editors.includes(v.name)) {
          onEditRequestRef.current?.(note, 'approved');
        }
        // 他の人のアナウンスを検知(再アナウンスは announced_at が変わる)
        if (
          note.isAnnouncement && note.owner !== v.name && note.announcedAt &&
          note.announcedAt !== prev?.announcedAt &&
          note.updatedBy !== v.name   // 自分が(共同編集者として)出したアナウンスは、自分には知らせない
        ) {
          onAnnounceRef.current?.(note);
        }
        // 他の人が、自分あてに共有したのを検知(それまで自分あてでなかったノートが、自分あてになったとき)。
        // アナウンスつきの共有は、上のアナウンスの通知で知らせる。一覧を読み込み終える前は、前の状態が分からないので出さない
        if (
          notesLoadedRef.current && !note.isAnnouncement &&
          svc.isSharedToPerson(note, v) && !(prev && svc.isSharedToPerson(prev, v))
        ) {
          onSharedRef.current?.(note);
        }
        // 共同編集の通知: 自分が編集できるノートの題名か本文を、ほかの人が編集したとき
        // (全員公開の共同編集ノートは、自分が編集したことのあるものだけ。読むだけの人には「更新」の印だけ出す)
        if (prev && note.contentUpdatedAt && note.contentUpdatedAt !== prev.contentUpdatedAt) {
          if (note.contentUpdatedBy === v.name) {
            if (!editedIdsRef.current.has(note.id)) setEditedNoteIds(s => new Set(s).add(note.id));
          } else if (note.contentUpdatedBy && svc.canEditNote(note, v) && (
            note.owner === v.name || note.editors.includes(v.name) || editedIdsRef.current.has(note.id)
            || (note.allowEdit && svc.isSharedToPerson(note, v))
          )) {
            onEditedRef.current?.(note);
          }
        }
        // 自分が編集中のノートは、エコーで古い内容に戻さない
        if (pending.current.has(note.id) || inflight.current.has(note.id)) return;
        setNotes(p => (p.some(n => n.id === note.id)
          ? p.map(n => (n.id === note.id ? note : n))
          : [note, ...p]));
        // 知らせに本文が入っておらず、手元にも無いとき(長いノートを、あとから共有されたとき)は、本文を取り直す。
        // そのままにすると、本文が空のノートとして出てしまう
        if (row.body === undefined && !prev) {
          const id = note.id;
          void svc.fetchNoteBody(id).then(got => {
            if (!got) return;
            setNotes(p => p.map(n => (n.id === id && !n.body ? { ...n, body: got.body, sourceSnapshot: n.sourceSnapshot ?? got.sourceSnapshot } : n)));
          }).catch(() => { /* 取り直せなくても、読み込み直せば出る */ });
        }
      },
      onFolder: () => {
        window.clearTimeout(folderTimer);
        folderTimer = window.setTimeout(() => { void loadFolders(); }, 300);
      },
      onRead: () => {
        window.clearTimeout(readTimer);
        readTimer = window.setTimeout(() => { void loadReads(); }, 300);
      },
    });
    return () => {
      window.clearTimeout(readTimer);
      window.clearTimeout(folderTimer);
      unsubscribe();
    };
  }, [viewer, unavailable, loadFolders, loadReads]);

  // ── 保存(楽観的更新 + デバウンス) ───────────────────────
  const flush = useCallback(async (id: string) => {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    const patch = pending.current.get(id);
    const v = viewerRef.current;
    if (!patch || !v) return;
    pending.current.delete(id);
    inflight.current.add(id);
    try {
      await svc.updateNote(id, patch, v.name);
      setSaveState(pending.current.size > 0 || inflight.current.size > 1 ? 'saving' : 'saved');
      setError(null);
    } catch (e: any) {
      // 失敗した変更は戻して再試行できるようにする
      pending.current.set(id, { ...patch, ...pending.current.get(id) });
      setSaveState('error');
      setError(e?.message ?? 'ノートの保存に失敗しました');
    } finally {
      inflight.current.delete(id);
    }
  }, []);

  const flushAll = useCallback(async () => {
    await Promise.all(Array.from(pending.current.keys()).map(id => flush(id)));
  }, [flush]);

  /** 「保存」ボタン用: 変更をまとめて保存する(完了を待ち、失敗したら例外を投げる。自動保存はしない) */
  const saveNote = useCallback(async (id: string, patch: svc.NotePatch) => {
    const v = viewerRef.current;
    if (!v) return;
    if (commonBlocked(id, patch)) throw new Error(svc.COMMON_LOCK_MESSAGE);
    await flush(id); // ピン留めなど、先に送信待ちの変更があれば先に送る
    inflight.current.add(id);
    try {
      // タイトル・本文を書き換えるときは、保存前の内容を履歴に残す(前の版に戻せるように)
      const prev = notesRef.current.find(n => n.id === id);
      const contentChanged = !!prev && (
        (patch.title !== undefined && patch.title !== prev.title) ||
        (patch.body !== undefined && patch.body !== prev.body));
      if (prev && contentChanged && (prev.title || prev.body)) await svc.saveNoteVersion(prev);
      const updated = await svc.updateNote(id, patch, v.name);
      setNotes(prev => prev.map(n => (n.id === id ? updated : n)));
      setSaveState('saved');
      setError(null);
    } finally {
      inflight.current.delete(id);
    }
  }, [flush]);

  const editNote = useCallback((id: string, patch: svc.NotePatch, opts?: { immediate?: boolean }) => {
    const v = viewerRef.current;
    if (!v) return;
    if (commonBlocked(id, patch)) { setError(svc.COMMON_LOCK_MESSAGE); return; }
    setNotes(prev => prev.map(n => {
      if (n.id !== id) return n;
      const next: Note = { ...n, ...patch, updatedAt: new Date().toISOString(), updatedBy: v.name };
      if (patch.visibility === 'private') next.isAnnouncement = false;
      return next;
    }));
    pending.current.set(id, { ...pending.current.get(id), ...patch });
    setSaveState('saving');
    window.clearTimeout(timers.current.get(id));
    if (opts?.immediate) {
      void flush(id);
    } else {
      timers.current.set(id, window.setTimeout(() => { void flush(id); }, SAVE_DEBOUNCE_MS));
    }
  }, [flush]);

  // ページを離れる直前に、保存待ちがあれば送信(ベストエフォート)
  useEffect(() => {
    const handler = () => { void flushAll(); };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [flushAll]);

  // ── ノート操作 ────────────────────────────────────────
  const addNote = useCallback(async (params: Omit<svc.NewNoteParams, 'owner'>): Promise<Note> => {
    const v = viewerRef.current;
    if (!v) throw new Error('ログインしていません');
    if (commonLockedRef.current && isCommonFolderId(params.folderId)) throw new Error(svc.COMMON_LOCK_MESSAGE);
    const note = await svc.createNote({ ...params, owner: v.name });
    setNotes(prev => (prev.some(n => n.id === note.id) ? prev : [note, ...prev]));
    return note;
  }, []);

  const removeNote = useCallback(async (id: string) => {
    if (commonBlocked(id)) throw new Error('共有フォルダのノートを削除できるのは管理者だけです');
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    pending.current.delete(id);
    await svc.deleteNote(id);
    setNotes(prev => prev.filter(n => n.id !== id));
  }, []);

  const copyToMine = useCallback(async (note: Note): Promise<Note> => {
    const v = viewerRef.current;
    if (!v) throw new Error('ログインしていません');
    const created = await svc.copyNoteToMine(note, v.name);
    setNotes(prev => [created, ...prev]);
    return created;
  }, []);

  const announce = useCallback(async (id: string, opts: svc.AnnounceOptions = {}) => {
    const v = viewerRef.current;
    if (!v) return;
    await flush(id); // 直前の編集内容を保存してからアナウンス
    const updated = await svc.announceNote(id, v.name, opts);
    setReads(prev => prev.filter(r => r.noteId !== id));
    setNotes(prev => prev.map(n => (n.id === id ? { ...updated, body: n.body } : n)));
    // 共同編集者がアナウンスしたときは、出した本人を「確認済み」にしておく(自分で出したお知らせを、自分で確認し直さなくてよいように)
    if (updated.owner !== v.name) {
      try {
        const r = await svc.markNoteRead(id, v.name);
        setReads(prev => [...prev.filter(x => !(x.noteId === id && x.userName === v.name)), r]);
      } catch { /* 記録できなくても、アナウンスは出ている(あとで「確認しました」を押せる) */ }
    }
  }, [flush]);

  const unannounce = useCallback(async (id: string) => {
    const v = viewerRef.current;
    if (!v) return;
    const updated = await svc.unannounceNote(id, v.name);
    setNotes(prev => prev.map(n => (n.id === id ? { ...updated, body: n.body } : n)));
  }, []);

  const markRead = useCallback(async (noteId: string) => {
    const v = viewerRef.current;
    if (!v) return;
    const r = await svc.markNoteRead(noteId, v.name);
    setReads(prev => [...prev.filter(x => !(x.noteId === noteId && x.userName === v.name)), r]);
  }, []);

  /** 確認済みにして、アナウンスの一覧から非表示にする(未確認なら確認も同時に記録) */
  const hideAnnouncement = useCallback(async (noteId: string) => {
    const v = viewerRef.current;
    if (!v) return;
    const already = readsRef.current.some(x => x.noteId === noteId && x.userName === v.name);
    const r = already
      ? await svc.setNoteReadHidden(noteId, v.name, true)
      : await svc.markNoteRead(noteId, v.name, true);
    setReads(prev => [...prev.filter(x => !(x.noteId === noteId && x.userName === v.name)), r]);
  }, []);

  /** 非表示にしたアナウンスを、アナウンスの一覧に戻す */
  const unhideAnnouncement = useCallback(async (noteId: string) => {
    const v = viewerRef.current;
    if (!v) return;
    const r = await svc.setNoteReadHidden(noteId, v.name, false);
    setReads(prev => [...prev.filter(x => !(x.noteId === noteId && x.userName === v.name)), r]);
  }, []);

  // ── フォルダ操作 ──────────────────────────────────────
  const addFolder = useCallback(async (params: {
    name: string; parentId: string | null; visibility?: NoteVisibility; sharedWith?: string[]; contributors?: string[]; isCommon?: boolean;
  }): Promise<NoteFolder> => {
    const v = viewerRef.current;
    if (!v) throw new Error('ログインしていません');
    const folder = await svc.createFolder({ owner: v.name, ...params });
    setFolders(prev => [...prev, folder]);
    return folder;
  }, []);

  const renameFolder = useCallback(async (id: string, name: string) => {
    await svc.renameFolder(id, name);
    setFolders(prev => prev.map(f => (f.id === id ? { ...f, name } : f)));
  }, []);

  const setFolderVisibility = useCallback(async (id: string, visibility: NoteVisibility, sharedWith: string[]) => {
    const childIds = folderDescendants(folders, id);
    await svc.updateFolderVisibility(id, childIds, visibility, sharedWith);
    await load();
  }, [folders, load]);

  /** フォルダ(サブフォルダを含む)の中の自分のノートの公開範囲を、まとめて同じ設定にする */
  const setNotesVisibilityInFolder = useCallback(async (id: string, visibility: NoteVisibility, sharedWith: string[]) => {
    const v = viewerRef.current;
    if (!v) throw new Error('ログインしていません');
    const childIds = folderDescendants(folders.filter(f => f.owner === v.name), id);
    await svc.updateNotesVisibilityInFolders([id, ...childIds], v.name, visibility, sharedWith);
    await load();
  }, [folders, load]);

  const removeFolder = useCallback(async (id: string) => {
    await svc.deleteFolder(id);
    await load();
  }, [load]);

  // ── 共同フォルダ(持ち主のほかに、ノートを入れられる人を決める) ──
  /** 「ノートを入れられる人」の欄があるか(SQL 未実行なら false。このときは、設定の欄を出さない) */
  const [contributorsAvailable, setContributorsAvailable] = useState(false);
  useEffect(() => {
    if (!viewer || unavailable) { setContributorsAvailable(false); return; }
    let cancelled = false;
    void svc.fetchFolderContributorsAvailable().then(ok => { if (!cancelled) setContributorsAvailable(ok); });
    return () => { cancelled = true; };
  }, [viewer, unavailable]);
  // ── 共有フォルダ(全員が同じフォルダを見て、知識をためる場所) ──
  /** 共有フォルダの欄があるか(SQL 未実行なら false。このときは、共有フォルダを出さない) */
  const [commonAvailable, setCommonAvailable] = useState(false);
  useEffect(() => {
    if (!viewer || unavailable) { setCommonAvailable(false); return; }
    let cancelled = false;
    void svc.fetchCommonFoldersAvailable().then(ok => { if (!cancelled) setCommonAvailable(ok); });
    return () => { cancelled = true; };
  }, [viewer, unavailable]);
  // ── 自動で削除する日(時限つきのノート) ───────────────────
  /** 「自動で削除する日」の欄があるか(SQL 未実行なら false。このときは、設定の欄を出さない) */
  const [expiryAvailable, setExpiryAvailable] = useState(false);
  useEffect(() => {
    if (!viewer || unavailable) { setExpiryAvailable(false); return; }
    let cancelled = false;
    void svc.fetchNoteExpiryAvailable().then(ok => { if (!cancelled) setExpiryAvailable(ok); });
    return () => { cancelled = true; };
  }, [viewer, unavailable]);
  // 期限を過ぎたノートを削除する(開いたときと、開いたまま日付が変わったとき)
  useEffect(() => {
    if (!viewer || unavailable || !expiryAvailable) return;
    let sweptOn = '';
    const sweep = () => {
      const today = svc.todayJst();
      if (today === sweptOn) return;
      sweptOn = today;
      setNotes(prev => (prev.some(n => svc.isNoteExpired(n, today)) ? prev.filter(n => !svc.isNoteExpired(n, today)) : prev));
      void svc.sweepExpiredNotes();
    };
    sweep();
    const timer = window.setInterval(sweep, 60 * 1000);
    return () => window.clearInterval(timer);
  }, [viewer, unavailable, expiryAvailable]);

  /** フォルダ(サブフォルダにも同じ設定)の「ノートを入れられる人」を変える */
  const setFolderContributors = useCallback(async (id: string, contributors: string[]) => {
    const childIds = folderDescendants(folders, id);
    await svc.updateFolderContributors([id, ...childIds], contributors);
    await load();
  }, [folders, load]);
  /** 自分のフォルダに入っている、ほかの人のノートを、フォルダから外す */
  const ejectNote = useCallback(async (noteId: string) => {
    await svc.removeNoteFromFolder(noteId);
    setNotes(prev => prev.map(n => (n.id === noteId ? { ...n, folderId: null } : n)));
  }, []);

  // ── 共有されたノートを、自分のフォルダに入れる(人ごとの置き場所。原本は動かさない) ──
  const [placements, setPlacements] = useState<Record<string, string>>({});
  /** 置き場所を保存するテーブルがあるか(SQL 未実行なら false。このときは、入れる欄を出さない) */
  const [placementsAvailable, setPlacementsAvailable] = useState(false);
  const loadPlacements = useCallback(async () => {
    const name = viewerRef.current?.name;
    if (!name) return;
    try {
      const map = await svc.fetchNotePlacements(name);
      if (viewerRef.current?.name !== name) return;
      setPlacementsAvailable(map !== null);
      setPlacements(map ?? {});
    } catch { /* 通信の失敗は、前の内容を残す */ }
  }, []);
  useEffect(() => {
    if (!viewer || unavailable) { setPlacements({}); setPlacementsAvailable(false); return; }
    void loadPlacements();
  }, [viewer, unavailable, loadPlacements]);
  const placeNote = useCallback(async (noteId: string, folderId: string | null) => {
    const name = viewerRef.current?.name;
    if (!name) return;
    setPlacements(prev => {
      const next = { ...prev };
      if (folderId) next[noteId] = folderId; else delete next[noteId];
      return next;
    });
    try {
      await svc.setNotePlacement(noteId, name, folderId);
    } catch (e) {
      await loadPlacements();
      throw e;
    }
  }, [loadPlacements]);

  // ── 共有されたフォルダのうち、ふだん表示するもの(人ごと) ──
  //    保存先のテーブルがあればアカウントごと、無ければ(SQL 未実行)このブラウザにだけ覚える
  //    値は置き場所('shared' = シェアノート / 'mine' = マイノート)。入っていないフォルダは、表示しない。
  //    ブラウザにも毎回覚えておく(テーブルや、置き場所の欄がまだ無いときに使う)
  const [shownFolders, setShownFolders] = useState<Map<string, svc.SharedFolderPlace>>(() => new Map());
  const shownFoldersInDb = useRef(false);
  const shownFoldersKey = (name: string) => `mikonote_shown_shared_folders:${name}`;
  /** ブラウザに覚えた内容(前の形式 = IDの一覧 は、すべてシェアノート扱い) */
  const readLocalShown = (name: string): Map<string, svc.SharedFolderPlace> => {
    const map = new Map<string, svc.SharedFolderPlace>();
    try {
      const raw = JSON.parse(localStorage.getItem(shownFoldersKey(name)) ?? 'null');
      if (Array.isArray(raw)) raw.forEach(id => { if (typeof id === 'string') map.set(id, 'shared'); });
      else if (raw && typeof raw === 'object') Object.entries(raw).forEach(([id, p]) => map.set(id, p === 'mine' ? 'mine' : 'shared'));
    } catch { /* 読めなければ、何も選んでいない扱い */ }
    return map;
  };
  const loadShownFolders = useCallback(async () => {
    const name = viewerRef.current?.name;
    if (!name) return;
    try {
      const rows = await svc.fetchShownSharedFolders(name);
      if (viewerRef.current?.name !== name) return;
      shownFoldersInDb.current = rows !== null;
      const local = readLocalShown(name);
      if (rows === null) { setShownFolders(local); return; }
      // 置き場所の欄がまだ無いフォルダは、ブラウザに覚えた置き場所を使う(無ければシェアノート)
      setShownFolders(new Map(Object.entries(rows).map(([id, place]) => [id, place ?? local.get(id) ?? 'shared'])));
    } catch { /* 通信の失敗は、前の内容を残す */ }
  }, []);
  useEffect(() => {
    if (!viewer || unavailable) { setShownFolders(new Map()); return; }
    void loadShownFolders();
  }, [viewer, unavailable, loadShownFolders]);
  /** 共有フォルダを表示する(place = 置き場所) / 表示しない(place = null) */
  const showSharedFolder = useCallback(async (folderId: string, place: svc.SharedFolderPlace | null) => {
    const name = viewerRef.current?.name;
    if (!name) return;
    setShownFolders(prev => {
      const next = new Map(prev);
      if (place) next.set(folderId, place); else next.delete(folderId);
      try { localStorage.setItem(shownFoldersKey(name), JSON.stringify(Object.fromEntries(next))); } catch { /* 覚えられなくても、この場の切り替えはできる */ }
      return next;
    });
    if (!shownFoldersInDb.current) return;
    try {
      await svc.setSharedFolderShown(folderId, name, place);
    } catch (e) {
      await loadShownFolders();
      throw e;
    }
  }, [loadShownFolders]);

  // ── ノートとフォルダを、自分の好きな順に並べる(人ごと) ──
  //    保存先のテーブルがあればアカウントごと、無ければ(SQL 未実行)このブラウザにだけ覚える
  const [orders, setOrders] = useState<svc.NoteUserOrders>({ notes: [], folders: [] });
  const ordersRef = useRef(orders);
  useEffect(() => { ordersRef.current = orders; }, [orders]);
  const ordersInDb = useRef(false);
  const ordersKey = (name: string) => `mikonote_orders:${name}`;
  const loadOrders = useCallback(async () => {
    const name = viewerRef.current?.name;
    if (!name) return;
    try {
      const fromDb = await svc.fetchUserOrders(name);
      if (viewerRef.current?.name !== name) return;
      ordersInDb.current = fromDb !== null;
      if (fromDb !== null) { setOrders(fromDb); return; }
      let local: any = null;
      try { local = JSON.parse(localStorage.getItem(ordersKey(name)) ?? 'null'); } catch { /* 読めなければ、並べていない扱い */ }
      const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
      setOrders({ notes: ids(local?.notes), folders: ids(local?.folders) });
    } catch { /* 通信の失敗は、前の内容を残す */ }
  }, []);
  useEffect(() => {
    if (!viewer || unavailable) { setOrders({ notes: [], folders: [] }); return; }
    void loadOrders();
  }, [viewer, unavailable, loadOrders]);
  /** 並べた順を保存する(kind: ノート / フォルダ。ids: 並べた順のIDの一覧) */
  const saveOrder = useCallback(async (kind: 'notes' | 'folders', ids: string[]) => {
    const name = viewerRef.current?.name;
    if (!name) return;
    const next = { ...ordersRef.current, [kind]: ids };
    ordersRef.current = next;
    setOrders(next);
    if (!ordersInDb.current) {
      try { localStorage.setItem(ordersKey(name), JSON.stringify(next)); } catch { /* 覚えられなくても、この場の並び替えはできる */ }
      return;
    }
    try {
      await svc.saveUserOrders(name, next);
    } catch (e) {
      await loadOrders();
      throw e;
    }
  }, [loadOrders]);

  // ── 共有フォルダの並び順(全員共通) ──
  //    人ごとの並び順と同じテーブルに、共通の1行として持つ。テーブルが無いときは使わない(人ごとの並びのまま)
  const [commonOrders, setCommonOrders] = useState<svc.NoteUserOrders>({ notes: [], folders: [] });
  const commonOrdersRef = useRef(commonOrders);
  useEffect(() => { commonOrdersRef.current = commonOrders; }, [commonOrders]);
  const [commonOrdersAvailable, setCommonOrdersAvailable] = useState(false);
  const reloadCommonOrders = useCallback(async () => {
    if (!viewerRef.current?.name) return;
    try {
      const fromDb = await svc.fetchUserOrders(svc.COMMON_ORDER_OWNER);
      setCommonOrdersAvailable(fromDb !== null);
      if (fromDb === null) return;
      // 中身が同じなら、作り直さない(並べ替えの途中で画面が動かないように)
      const cur = commonOrdersRef.current;
      if (JSON.stringify(cur) !== JSON.stringify(fromDb)) setCommonOrders(fromDb);
    } catch { /* 通信の失敗は、前の内容を残す */ }
  }, []);
  useEffect(() => {
    if (!viewer || unavailable) { setCommonOrders({ notes: [], folders: [] }); setCommonOrdersAvailable(false); return; }
    void reloadCommonOrders();
  }, [viewer, unavailable, reloadCommonOrders]);
  /** 共有フォルダの並び順を保存する(全員の画面に効く) */
  const saveCommonOrder = useCallback(async (kind: 'notes' | 'folders', ids: string[]) => {
    if (!viewerRef.current?.name) return;
    const next = { ...commonOrdersRef.current, [kind]: ids };
    commonOrdersRef.current = next;
    setCommonOrders(next);
    try {
      await svc.saveUserOrders(svc.COMMON_ORDER_OWNER, next);
    } catch (e) {
      await reloadCommonOrders();
      throw e;
    }
  }, [reloadCommonOrders]);

  // ── コメントの数と、まだ見ていないコメント ───────────────
  const [commentMeta, setCommentMeta] = useState<svc.NoteCommentMeta[]>([]);
  /** 自分が各ノートのコメントを最後に見た日時 */
  const [commentSeen, setCommentSeen] = useState<Record<string, string>>({});
  /** 「どこまで見たか」を覚えるテーブルがあるか(SQL 未実行なら false。このときは「まだ見ていない」の印を出さない) */
  const [commentSeenAvailable, setCommentSeenAvailable] = useState(false);
  /** 「どこまで見たか」を1回は読み込み終えたか(読み込み前に、全部を「まだ見ていない」と出さないため) */
  const [commentSeenLoaded, setCommentSeenLoaded] = useState(false);
  /** 自分が編集したことのあるノート */
  const [editedNoteIds, setEditedNoteIds] = useState<Set<string>>(new Set());
  useEffect(() => { editedIdsRef.current = editedNoteIds; }, [editedNoteIds]);
  const commentMetaRef = useRef<svc.NoteCommentMeta[]>([]);
  useEffect(() => { commentMetaRef.current = commentMeta; }, [commentMeta]);
  const commentSeenAvailableRef = useRef(false);
  useEffect(() => { commentSeenAvailableRef.current = commentSeenAvailable; }, [commentSeenAvailable]);

  const loadCommentMeta = useCallback(async () => {
    try { setCommentMeta(await svc.fetchNoteCommentMeta()); } catch { /* 件数は補助情報なので、取れなくても続ける */ }
  }, []);
  useEffect(() => {
    if (!viewer || unavailable) {
      setCommentMeta([]); setCommentSeen({}); setCommentSeenAvailable(false); setCommentSeenLoaded(false); setEditedNoteIds(new Set());
      return;
    }
    const name = viewer.name;
    let stopped = false;
    void loadCommentMeta();
    svc.fetchNoteCommentSeen(name)
      .then(map => { if (stopped) return; setCommentSeenAvailable(map !== null); setCommentSeen(map ?? {}); setCommentSeenLoaded(true); })
      .catch(() => {});
    svc.fetchMyEditedNoteIds(name).then(ids => { if (!stopped) setEditedNoteIds(ids); }).catch(() => {});
    return () => { stopped = true; };
  }, [viewer, unavailable, loadCommentMeta]);

  /**
   * ノートごとのコメントの数 / 自分が「気にかける」ノート / まだ見ていないコメントの数。
   * 気にかけるノート = 自分が作った・自分が編集した・自分がコメントしたノートと、
   * 共同編集の相手に選ばれているノート(共同編集がオンで、名前や商材で自分あてに共有されているもの。全員公開は含めない)
   * (通知と「まだ見ていない」の印の対象)
   */
  const commentInfo = useMemo(() => {
    const counts: Record<string, number> = {};
    const commented = new Set<string>();
    for (const m of commentMeta) {
      counts[m.noteId] = (counts[m.noteId] ?? 0) + 1;
      if (m.author === meName) commented.add(m.noteId);
    }
    const watching = new Set<string>();
    for (const n of notes) {
      if (n.owner === meName || n.updatedBy === meName || commented.has(n.id) || editedNoteIds.has(n.id)
        || (n.allowEdit && !!viewer && svc.isSharedToPerson(n, viewer)) || n.editors.includes(meName)) watching.add(n.id);
    }
    const unseen: Record<string, number> = {};
    if (commentSeenAvailable && commentSeenLoaded) {
      for (const m of commentMeta) {
        if (m.author === meName || !watching.has(m.noteId)) continue;
        const seen = commentSeen[m.noteId];
        if (!seen || Date.parse(m.createdAt) > Date.parse(seen)) unseen[m.noteId] = (unseen[m.noteId] ?? 0) + 1;
      }
    }
    return { counts, watching, unseen };
  }, [commentMeta, commentSeen, commentSeenAvailable, commentSeenLoaded, editedNoteIds, notes, meName, viewer]);
  const watchingRef = useRef(commentInfo.watching);
  useEffect(() => { watchingRef.current = commentInfo.watching; }, [commentInfo]);

  /** このノートのコメントを「ここまで見た」と記録する(latest: いま画面に出ている一番新しいコメントの日時) */
  const markCommentsSeen = useCallback(async (noteId: string, latest?: string) => {
    const name = viewerRef.current?.name;
    if (!name || !commentSeenAvailableRef.current) return;
    // 端末の時計が少し遅れていても、いま見えているコメントは「見た」ことにする
    let t = Date.now();
    const l = latest ? Date.parse(latest) : NaN;
    if (!Number.isNaN(l)) t = Math.max(t, l);
    for (const m of commentMetaRef.current) {
      if (m.noteId !== noteId) continue;
      const c = Date.parse(m.createdAt);
      if (!Number.isNaN(c)) t = Math.max(t, c);
    }
    const iso = new Date(t).toISOString();
    setCommentSeen(prev => ({ ...prev, [noteId]: iso }));
    try { await svc.markNoteCommentsSeen(noteId, name, iso); } catch { /* 記録できなくても、表示は続ける */ }
  }, []);

  // ── 共有されて、まだ開いていないノート(「NEW」の印) ───────
  /** 自分が開いたことのある共有ノートと、最後に開いた日時(ノートのID → 日時) */
  const [shareSeenAt, setShareSeenAt] = useState<Record<string, string>>({});
  const shareSeen = useMemo(() => new Set(Object.keys(shareSeenAt)), [shareSeenAt]);
  /** 「開いたか」を覚えるテーブルがあるか(SQL 未実行なら false。このときは「NEW」の印を出さない) */
  const [shareSeenAvailable, setShareSeenAvailable] = useState(false);
  /** 「開いたか」を1回は読み込み終えたか(読み込み前に、全部を「NEW」と出さないため) */
  const [shareSeenLoaded, setShareSeenLoaded] = useState(false);
  const shareSeenAvailableRef = useRef(false);
  useEffect(() => { shareSeenAvailableRef.current = shareSeenAvailable; }, [shareSeenAvailable]);
  const shareSeenAtRef = useRef(shareSeenAt);
  useEffect(() => { shareSeenAtRef.current = shareSeenAt; }, [shareSeenAt]);
  useEffect(() => {
    if (!viewer || unavailable) {
      setShareSeenAt({}); setShareSeenAvailable(false); setShareSeenLoaded(false);
      return;
    }
    let stopped = false;
    svc.fetchNoteShareSeen(viewer.name)
      .then(map => { if (stopped) return; setShareSeenAvailable(map !== null); setShareSeenAt(map ?? {}); setShareSeenLoaded(true); })
      .catch(() => {});
    return () => { stopped = true; };
  }, [viewer, unavailable]);

  /**
   * 自分あてに共有されて、まだ開いていないノート。
   * 全員公開・管理者公開のノートは数えない。この機能を入れる前や、自分が入る前に共有されたものも数えない
   */
  const newShares = useMemo(() => {
    if (!viewer || !shareSeenAvailable || !shareSeenLoaded) return [] as Note[];
    let since = Date.parse(svc.NOTE_SHARE_NEW_SINCE);
    const joined = meCreatedAt ? Date.parse(meCreatedAt) : NaN;
    if (Number.isFinite(joined)) since = Math.max(since, joined);
    return notes.filter(n => {
      if (!svc.isSharedToPerson(n, viewer) || shareSeen.has(n.id)) return false;
      const shared = Date.parse(n.sharedAt ?? n.createdAt);
      return Number.isFinite(shared) && shared > since;
    });
  }, [notes, viewer, shareSeen, shareSeenAvailable, shareSeenLoaded, meCreatedAt]);
  const newShareIds = useMemo(() => new Set(newShares.map(n => n.id)), [newShares]);

  /**
   * 自分あてに共有されたノートと、自分が編集に関わるノート(自分が作った・編集者に入っている・前に編集した)のうち、
   * 前に開いたあとで、ほかの人が題名か本文を編集したもの(「更新」の印)。
   *  - まだ開いていないノート(「NEW」)は、そちらの印だけにする
   *  - 自分で編集した分・自分が入る前の編集は数えない
   *  - ピン留め・フォルダ・公開範囲などの変更は「編集」に数えない(データベースが、題名か本文が変わったときだけ日時を入れる)
   */
  const editedShares = useMemo(() => {
    if (!viewer || !shareSeenAvailable || !shareSeenLoaded) return [] as Note[];
    const joined = meCreatedAt ? Date.parse(meCreatedAt) : NaN;
    return notes.filter(n => {
      if (!n.contentUpdatedAt || !n.contentUpdatedBy || n.contentUpdatedBy === viewer.name) return false;
      const involved = n.owner === viewer.name || n.editors.includes(viewer.name) || editedNoteIds.has(n.id);
      if (!(involved || svc.isSharedToPerson(n, viewer)) || newShareIds.has(n.id)) return false;
      const edited = Date.parse(n.contentUpdatedAt);
      if (!Number.isFinite(edited)) return false;
      if (Number.isFinite(joined) && edited <= joined) return false;
      const seen = Date.parse(shareSeenAt[n.id] ?? '');
      return !Number.isFinite(seen) || edited > seen;
    });
  }, [notes, viewer, shareSeenAt, shareSeenAvailable, shareSeenLoaded, meCreatedAt, newShareIds, editedNoteIds]);
  const editedShareIds = useMemo(() => new Set(editedShares.map(n => n.id)), [editedShares]);

  /** 共有されたノートを「開いた」と記録する(「NEW」「更新」の印が消える) */
  const markShareSeen = useCallback(async (noteId: string) => {
    const name = viewerRef.current?.name;
    if (!name || !shareSeenAvailableRef.current) return;
    // 開いた日時。端末の時計がずれていても印が残らないように、編集された日時より前にはしない
    let at = Date.now();
    const edited = Date.parse(notesRef.current.find(n => n.id === noteId)?.contentUpdatedAt ?? '');
    if (Number.isFinite(edited)) at = Math.max(at, edited);
    const prev = Date.parse(shareSeenAtRef.current[noteId] ?? '');
    // すでに開いた記録があって、そのあと編集されていなければ、何もしない
    if (noteId in shareSeenAtRef.current && !(Number.isFinite(edited) && (!Number.isFinite(prev) || edited > prev))) return;
    const iso = new Date(at).toISOString();
    setShareSeenAt(p => ({ ...p, [noteId]: iso }));
    try { await svc.markNoteShareSeen(noteId, name, iso); } catch { /* 記録できなくても、表示は続ける */ }
  }, []);

  /**
   * ノートを「開いた」と記録する(自分のノートも、人のノートも)。「最近開いたノート」の並びに使う。
   * 記録先は「NEW」「更新」の印と同じ(note_share_seen の「最後に開いた日時」)。開いた日時が新しくなるだけなので、印の動きは変わらない。
   * 人ごとにデータベースへ覚えるので、席(端末)を移っても同じ並びになる
   */
  const markOpened = useCallback(async (noteId: string) => {
    const name = viewerRef.current?.name;
    if (!name || !shareSeenAvailableRef.current) return;
    let at = Date.now();
    const edited = Date.parse(notesRef.current.find(n => n.id === noteId)?.contentUpdatedAt ?? '');
    if (Number.isFinite(edited)) at = Math.max(at, edited);
    // 開き直すたびに書き込まないように、1分以内の記録があれば何もしない
    const prev = Date.parse(shareSeenAtRef.current[noteId] ?? '');
    if (Number.isFinite(prev) && at - prev < 60_000) return;
    const iso = new Date(at).toISOString();
    setShareSeenAt(p => ({ ...p, [noteId]: iso }));
    try { await svc.markNoteShareSeen(noteId, name, iso); } catch { /* 記録できなくても、表示は続ける */ }
  }, []);

  // ── 「あとで読む」(共有されたノートに自分で付ける印。解除するまで、まだ開いていないノートと同じ扱い) ──
  const [laterIdsRaw, setLaterIdsRaw] = useState<Set<string>>(new Set());
  /** 「あとで読む」を覚えるテーブルがあるか(SQL 未実行なら false。このときはボタンを出さない) */
  const [laterAvailable, setLaterAvailable] = useState(false);
  useEffect(() => {
    if (!viewer || unavailable) { setLaterIdsRaw(new Set()); setLaterAvailable(false); return; }
    let stopped = false;
    svc.fetchNoteCheckLater(viewer.name)
      .then(set => { if (stopped) return; setLaterAvailable(set !== null); setLaterIdsRaw(set ?? new Set()); })
      .catch(() => {});
    return () => { stopped = true; };
  }, [viewer, unavailable]);
  /** 「あとで読む」を付けているノート(いま見られる、ほかの人のノートだけ) */
  const laterIds = useMemo(
    () => new Set(notes.filter(n => laterIdsRaw.has(n.id) && n.owner !== meName).map(n => n.id)),
    [notes, laterIdsRaw, meName]
  );
  const setLater = useCallback(async (noteId: string, on: boolean) => {
    const name = viewerRef.current?.name;
    if (!name) return;
    await svc.setNoteCheckLater(noteId, name, on);
    setLaterIdsRaw(prev => { const next = new Set(prev); if (on) next.add(noteId); else next.delete(noteId); return next; });
  }, []);

  // ── コメントの通知 ─────────────────────────────────────
  useEffect(() => {
    if (!viewer || unavailable) return;
    let metaTimer: number | undefined;
    const unsubscribe = svc.subscribeToNoteComments((event, row) => {
      // 件数と「まだ見ていない」の印を、少し待ってから取り直す
      window.clearTimeout(metaTimer);
      metaTimer = window.setTimeout(() => { void loadCommentMeta(); }, 400);
      if (event !== 'INSERT' || !row) return;
      const v = viewerRef.current;
      if (!v) return;
      const comment = svc.rowToNoteComment(row);
      if (comment.author === v.name) return;
      // 自分が見られるノートのときだけ
      const note = notesRef.current.find(n => n.id === comment.noteId);
      if (!note) return;
      // 自分が作った・編集した・コメントしたノートなら知らせる
      if (note.owner === v.name || watchingRef.current.has(note.id)) { onCommentRef.current?.(note, comment); return; }
      // 手元の情報が古いかもしれないので、自分もコメントしたノートかどうかは取り直して確かめる
      svc.fetchNoteComments(comment.noteId)
        .then(list => { if (list.some(c => c.author === v.name)) onCommentRef.current?.(note, comment); })
        .catch(() => {});
    });
    return () => { window.clearTimeout(metaTimer); unsubscribe(); };
  }, [viewer, unavailable, loadCommentMeta]);

  // ── アナウンスの再通知 ─────────────────────────────────
  const remindRef = useRef<{ send: (noteId: string) => Promise<void> } | null>(null);
  useEffect(() => {
    if (!viewer || unavailable) return;
    const sub = svc.subscribeToAnnounceReminders(noteId => {
      const v = viewerRef.current;
      if (!v) return;
      // 自分が見られて、まだ確認していないアナウンスのときだけ知らせる
      const note = notesRef.current.find(n => n.id === noteId);
      if (!note || !note.isAnnouncement || note.owner === v.name) return;
      if (readsRef.current.some(r => r.noteId === noteId && r.userName === v.name)) return;
      onAnnounceRef.current?.(note, true);
    });
    remindRef.current = sub;
    return () => { remindRef.current = null; sub.unsubscribe(); };
  }, [viewer, unavailable]);

  /** まだ確認していない人にだけ、もう一度通知する(確認状況はリセットしない) */
  const remindUnread = useCallback(async (id: string) => {
    if (!remindRef.current) throw new Error('再通知を送れませんでした。少し待ってから、もう一度お試しください');
    await remindRef.current.send(id);
  }, []);

  // ── 集計 ─────────────────────────────────────────────
  const myReadIds = useMemo(
    () => new Set(reads.filter(r => r.userName === meName).map(r => r.noteId)),
    [reads, meName]
  );
  /** 自分が「確認済みにして非表示」にしたアナウンスのID */
  const myHiddenIds = useMemo(
    () => new Set(reads.filter(r => r.userName === meName && r.hidden).map(r => r.noteId)),
    [reads, meName]
  );
  /** 自分宛ての、まだ「確認しました」を押していないアナウンス */
  const unreadAnnouncements = useMemo(
    // 自分が入る前に出たアナウンスは、読めるが「未確認」には数えない
    () => notes.filter(n => n.isAnnouncement && n.owner !== meName && !myReadIds.has(n.id)
      && !svc.joinedAfterAnnounce(n, { name: meName, createdAt: meCreatedAt })),
    [notes, meName, myReadIds, meCreatedAt]
  );

  /** ヘッダーの数字に足す件数(未確認のアナウンスとして、すでに数えているノートは除く) */
  const newShareBadgeCount = useMemo(() => {
    const announced = new Set(unreadAnnouncements.map(n => n.id));
    // まだ開いていない共有ノート + 編集された共有ノート + 「あとで読む」を付けているノート(同じノートは1件と数える)
    const ids = new Set(newShares.map(n => n.id));
    editedShares.forEach(n => ids.add(n.id));
    laterIds.forEach(id => ids.add(id));
    let count = 0;
    ids.forEach(id => { if (!announced.has(id)) count += 1; });
    return count;
  }, [newShares, editedShares, laterIds, unreadAnnouncements]);

  // ── 共同編集の申請 ─────────────────────────────────────
  const [editRequests, setEditRequests] = useState<svc.NoteEditRequest[]>([]);
  /** 申請の仕組みがあるか(SQL 未実行なら false。このときは、申請のボタンを出さない) */
  const [editRequestsAvailable, setEditRequestsAvailable] = useState(false);
  const loadEditRequests = useCallback(async () => {
    try {
      const list = await svc.fetchNoteEditRequests();
      setEditRequestsAvailable(list !== null);
      setEditRequests(list ?? []);
    } catch { /* 通信の失敗などは、前の内容を残して次の機会に取り直す */ }
  }, []);
  useEffect(() => {
    if (!viewer || unavailable) { setEditRequests([]); setEditRequestsAvailable(false); return; }
    void loadEditRequests();
  }, [viewer?.name, unavailable, loadEditRequests]);
  useEffect(() => {
    if (!viewer || unavailable || !editRequestsAvailable) return;
    let timer: number | undefined;
    const unsubscribe = svc.subscribeToNoteEditRequests((event, row) => {
      try {
        const v = viewerRef.current;
        if (event === 'INSERT' && row && v) {
          const req = svc.rowToEditRequest(row);
          const note = notesRef.current.find(n => n.id === req.noteId);
          if (note && req.userName !== v.name && svc.canEditNote(note, v)) onEditRequestRef.current?.(note, 'request', req.userName);
        }
      } catch { /* 通知に失敗しても、一覧の更新は続ける */ }
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { void loadEditRequests(); }, 250);
    });
    return () => { window.clearTimeout(timer); unsubscribe(); };
  }, [viewer?.name, unavailable, editRequestsAvailable, loadEditRequests]);

  /** 自分が承認できる申請(自分が作った・編集できるノートに、ほかの人から入っている申請) */
  const pendingEditRequests = useMemo(() => {
    if (!viewer) return [] as svc.NoteEditRequest[];
    const byId = new Map(notes.map(n => [n.id, n] as const));
    return editRequests.filter(r => {
      const n = byId.get(r.noteId);
      // すでに編集できる人の申請(承認の直後など)は、数えない
      return !!n && r.userName !== viewer.name && svc.canEditNote(n, viewer) && !n.editors.includes(r.userName) && !n.allowEdit;
    });
  }, [editRequests, notes, viewer]);
  /** 自分が申請中のノート */
  const myEditRequestIds = useMemo(
    () => new Set(editRequests.filter(r => r.userName === meName).map(r => r.noteId)),
    [editRequests, meName]
  );

  const requestEdit = useCallback(async (noteId: string) => {
    const v = viewerRef.current;
    if (!v) return;
    const r = await svc.requestNoteEdit(noteId, v.name);
    setEditRequests(prev => [...prev.filter(x => !(x.noteId === noteId && x.userName === v.name)), r]);
  }, []);
  /** 申請を消す(本人の取り消し・見送り) */
  const dropEditRequest = useCallback(async (noteId: string, userName: string) => {
    await svc.deleteNoteEditRequest(noteId, userName);
    setEditRequests(prev => prev.filter(x => !(x.noteId === noteId && x.userName === userName)));
  }, []);
  /** 人ごとの共同編集者を足す / 外す(足すときは、その人の申請も片付ける) */
  const setEditor = useCallback(async (noteId: string, userName: string, on: boolean) => {
    const editors = await svc.setNoteEditor(noteId, userName, on);
    setNotes(prev => prev.map(n => (n.id === noteId ? { ...n, editors } : n)));
    if (on) {
      try { await svc.deleteNoteEditRequest(noteId, userName); } catch { /* 申請が残っても、編集できる人の申請は数えない */ }
      setEditRequests(prev => prev.filter(x => !(x.noteId === noteId && x.userName === userName)));
    }
  }, []);

  // ── 共有フォルダへの申請 ──────────────────────────────
  // 管理者以外は、共有フォルダに「新しく作る・自分のノートを入れる・直す」を申請する。管理者が 反映・修正・却下 を選ぶ
  const [commonRequests, setCommonRequests] = useState<svc.NoteCommonRequest[]>([]);
  const [commonRequestsAvailable, setCommonRequestsAvailable] = useState(false);
  const loadCommonRequests = useCallback(async () => {
    try {
      const list = await svc.fetchCommonRequests();
      setCommonRequestsAvailable(list !== null);
      setCommonRequests(list ?? []);
    } catch { /* 取れないあいだは、前の内容のまま */ }
  }, []);
  useEffect(() => {
    if (!viewer || unavailable) { setCommonRequests([]); setCommonRequestsAvailable(false); return; }
    void loadCommonRequests();
    // 申請と結果は、30秒ごとに取り直す(管理者には新しい申請が、申請した人には結果が届く)
    const timer = window.setInterval(() => { void loadCommonRequests(); }, 30 * 1000);
    return () => window.clearInterval(timer);
  }, [viewer?.name, unavailable, loadCommonRequests]);
  // 管理者かどうかは、メンバーの一覧の最新の内容で見る(画面側の判定と同じ)
  const meIsAdminNow = !!(meData?.isAdmin || meData?.isSuperAdmin);
  commonLockedRef.current = commonRequestsAvailable && !meIsAdminNow;
  /** 管理者が見る、確認待ちの申請(古い順) */
  const pendingCommonRequests = useMemo(
    () => commonRequests.filter(r => r.status === 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [commonRequests]);
  /** 自分が出した申請のうち、まだ片づけていないもの(新しい順) */
  const myCommonRequests = useMemo(
    () => commonRequests.filter(r => r.requester === meName && !r.requesterDone),
    [commonRequests, meName]);
  /** ノートのアイコンに足す数: 管理者は確認待ちの件数、ほかの人は結果が出てまだ見ていない件数 */
  const commonRequestBadge = !commonRequestsAvailable ? 0
    : meIsAdminNow ? pendingCommonRequests.length
    : myCommonRequests.filter(r => r.status !== 'pending').length;

  /** 申請する(同じノートへの自分の確認待ちの申請があれば、新しい内容に置き換える) */
  const requestCommon = useCallback(async (params: {
    kind: svc.CommonRequestKind; noteId?: string | null; folderId?: string | null; title: string; body: string;
  }) => {
    const v = viewerRef.current;
    if (!v) throw new Error('ログインしていません');
    if (params.noteId) {
      const old = commonRequestsRef.current.filter(r => r.status === 'pending' && r.requester === v.name && r.noteId === params.noteId);
      for (const r of old) { try { await svc.deleteCommonRequest(r.id); } catch { /* 残っても、あとで取り下げられる */ } }
    }
    await svc.createCommonRequest({ ...params, requester: v.name });
    await loadCommonRequests();
  }, [loadCommonRequests]);
  const commonRequestsRef = useRef<svc.NoteCommonRequest[]>([]);
  useEffect(() => { commonRequestsRef.current = commonRequests; }, [commonRequests]);

  /** 申請を反映する(管理者)。edited を渡すと、その内容に直してから反映する */
  const approveCommonRequest = useCallback(async (req: svc.NoteCommonRequest, edited?: { title: string; body: string }) => {
    const v = viewerRef.current;
    if (!v) throw new Error('ログインしていません');
    const title = edited ? edited.title : req.title;
    const body = edited ? edited.body : req.body;
    const modified = !!edited && (edited.title !== req.title || edited.body !== req.body);
    if (req.kind !== 'edit' && !isCommonFolderId(req.folderId)) throw new Error('入れる先の共有フォルダが見つかりません(削除されたかもしれません)。却下して、申請し直してもらってください');
    const decided = await svc.decideCommonRequest(req.id, { status: 'approved', reviewer: v.name, modified, title, body });
    if (!decided) { await loadCommonRequests(); throw new Error('この申請は、ほかの管理者がすでに対応しました'); }
    let saved: Note;
    try {
      if (req.kind === 'new') {
        saved = await svc.createNote({ owner: req.requester, title, body, folderId: req.folderId, ...svc.COMMON_NOTE_SHARE });
      } else {
        const prev = req.noteId ? await svc.fetchNoteById(req.noteId) : null;
        if (!prev) throw new Error('もとのノートが見つかりません(削除されたかもしれません)');
        if ((prev.title !== title || prev.body !== body) && (prev.title || prev.body)) await svc.saveNoteVersion(prev);
        saved = await svc.updateNote(prev.id, req.kind === 'add'
          ? { title, body, folderId: req.folderId, ...svc.COMMON_NOTE_SHARE }
          : { title, body }, v.name);
      }
      setNotes(prev => (prev.some(n => n.id === saved.id) ? prev.map(n => (n.id === saved.id ? saved : n)) : [saved, ...prev]));
    } catch (e) {
      await svc.reopenCommonRequest(req.id);
      await loadCommonRequests();
      throw e;
    }
    await loadCommonRequests();
    // 反映してできた(直した)ノート。呼び出した側で「アナウンスしますか?」を聞くのに使う
    return saved;
  }, [loadCommonRequests]);

  /** 申請を却下する(管理者)。理由は、申請した人に見える */
  const rejectCommonRequest = useCallback(async (req: svc.NoteCommonRequest, reason: string) => {
    const v = viewerRef.current;
    if (!v) throw new Error('ログインしていません');
    const decided = await svc.decideCommonRequest(req.id, { status: 'rejected', reviewer: v.name, reviewNote: reason });
    await loadCommonRequests();
    if (!decided) throw new Error('この申請は、ほかの管理者がすでに対応しました');
  }, [loadCommonRequests]);

  /** 申請を取り下げる(申請した人。確認待ちのあいだだけ) */
  const withdrawCommonRequest = useCallback(async (id: string) => {
    await svc.deleteCommonRequest(id);
    await loadCommonRequests();
  }, [loadCommonRequests]);

  /** 結果を見た申請を、一覧から片づける(申請した人) */
  const finishCommonRequest = useCallback(async (id: string) => {
    await svc.setCommonRequestDone(id);
    await loadCommonRequests();
  }, [loadCommonRequests]);

  return {
    commonRequests, commonRequestsAvailable, pendingCommonRequests, myCommonRequests, commonRequestBadge,
    requestCommon, approveCommonRequest, rejectCommonRequest, withdrawCommonRequest, finishCommonRequest, reloadCommonRequests: loadCommonRequests,
    editRequestsAvailable, pendingEditRequests, myEditRequestIds, requestEdit, dropEditRequest, setEditor,
    notes, folders, reads, loading, unavailable, error, saveState,
    myReadIds, myHiddenIds, unreadAnnouncements, readsLoaded,
    newShares, newShareIds, editedShares, editedShareIds, newShareBadgeCount, markShareSeen, markOpened, openedAt: shareSeenAt, openedAvailable: shareSeenAvailable && shareSeenLoaded,
    laterIds, laterAvailable, setLater,
    reload: load, flushAll, clearError: () => setError(null),
    editNote, saveNote, addNote, removeNote, copyToMine, announce, unannounce, remindUnread, markRead, hideAnnouncement, unhideAnnouncement,
    addFolder, renameFolder, setFolderVisibility, setNotesVisibilityInFolder, removeFolder,
    contributorsAvailable, setFolderContributors, ejectNote, commonAvailable,
    expiryAvailable,
    placements, placementsAvailable, placeNote,
    shownFolders, showSharedFolder,
    orders, saveOrder,
    commonOrders, commonOrdersAvailable, saveCommonOrder, reloadCommonOrders,
    commentInfo, commentSeen, commentSeenAvailable, commentSeenLoaded, markCommentsSeen, reloadCommentMeta: loadCommentMeta,
  };
}

export type NotesApi = ReturnType<typeof useNotes>;
