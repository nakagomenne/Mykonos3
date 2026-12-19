// 当日コミット(今日の分)を読み、入れる・直すための hook
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CommitUnavailableError,
  DailyCommit,
  adminSetDailyCommit,
  commitToday,
  createDailyCommit,
  fetchDailyCommits,
  subscribeDailyCommits,
} from '../services/commitService';

export interface DailyCommitsState {
  /** 当日コミットを保存する表があるか(SQL 未実行なら false) */
  available: boolean;
  /** 今日の分を読み終えたか */
  loaded: boolean;
  /** 今日の日付 "YYYY-MM-DD"(日付が変わると更新される) */
  date: string;
  /** 今日の、全員の当日コミット */
  commits: DailyCommit[];
  /** 本人が、今日の最初のコミットを入れる */
  submitMine: (main: number, sub: number | null) => Promise<void>;
  /** 管理者が、メンバーの今日のコミットを入れる・直す */
  adminSet: (userName: string, main: number, sub: number | null, asFix?: boolean) => Promise<void>;
}

const upsertLocal = (list: DailyCommit[], item: DailyCommit): DailyCommit[] =>
  [...list.filter(c => !(c.userName === item.userName && c.date === item.date)), item];

/** @param userName ログイン中のメンバーの名前(未ログインなら null。null の間は何も読まない) */
export function useDailyCommits(userName: string | null): DailyCommitsState {
  const [available, setAvailable] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [date, setDate] = useState(() => commitToday());
  const [commits, setCommits] = useState<DailyCommit[]>([]);
  const dateRef = useRef(date);
  dateRef.current = date;

  // 日付が変わったら、今日の分に切り替える(画面を開いたまま翌日になった時)
  useEffect(() => {
    const check = () => {
      const today = commitToday();
      if (today !== dateRef.current) { setLoaded(false); setCommits([]); setDate(today); }
    };
    const timer = window.setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, []);

  const load = useCallback(async (forDate: string) => {
    try {
      const list = await fetchDailyCommits(forDate);
      if (dateRef.current !== forDate) return;   // 読んでいる間に日付が変わった
      setCommits(list);
      setAvailable(true);
      setLoaded(true);
    } catch (err) {
      if (err instanceof CommitUnavailableError) { setAvailable(false); setLoaded(true); return; }
      console.error('当日コミットの取得に失敗しました:', err);
    }
  }, []);

  useEffect(() => {
    if (!userName) return;
    load(date);
    const unsubscribe = subscribeDailyCommits(() => { load(dateRef.current); });
    return unsubscribe;
  }, [userName, date, load]);

  const submitMine = useCallback(async (main: number, sub: number | null) => {
    if (!userName) return;
    const saved = await createDailyCommit(userName, dateRef.current, main, sub, userName);
    setCommits(prev => upsertLocal(prev, saved));
  }, [userName]);

  const adminSet = useCallback(async (target: string, main: number, sub: number | null, asFix = false) => {
    if (!userName) return;
    const saved = await adminSetDailyCommit(target, dateRef.current, main, sub, userName, asFix);
    setCommits(prev => upsertLocal(prev, saved));
  }, [userName]);

  return { available, loaded, date, commits, submitMine, adminSet };
}
