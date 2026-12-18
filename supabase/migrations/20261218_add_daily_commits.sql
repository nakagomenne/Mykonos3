-- ============================================================
-- 当日コミット(その日に獲得する、と本人が決める件数)を入れられるようにする
--   users.takes_commit  コミットを取るメンバーの印(管理者メニューのユーザー管理でチェックを入れる)
--     true のメンバーは、その日に初めて開いた時に、当日コミットを入れる画面が出る
--   daily_commits  メンバーごと・日ごとの当日コミット
--     main_commit / sub_commit    今のコミット(主商材 1〜20、副商材 1〜40)
--     first_main  / first_sub     その日に最初に入れたコミット(変わらない)
--       今のコミットが最初より多ければ「上方修正」、少なければ「下方修正」として扱う
--     updated_by                  最後に入れた・直した人
--
-- 何度実行しても同じ結果になります。
-- このSQLを実行する前でも、アプリは今までどおり動きます
-- (実行すると、ユーザー管理の「コミット取得」のチェックと、当日コミットの入力が使えるようになります)。
-- ============================================================

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS takes_commit boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.daily_commits (
  user_name   text NOT NULL,
  commit_date date NOT NULL,
  main_commit integer NOT NULL CHECK (main_commit BETWEEN 1 AND 20),
  sub_commit  integer NOT NULL CHECK (sub_commit  BETWEEN 1 AND 40),
  first_main  integer NOT NULL CHECK (first_main  BETWEEN 1 AND 20),
  first_sub   integer NOT NULL CHECK (first_sub   BETWEEN 1 AND 40),
  updated_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_name, commit_date)
);
CREATE INDEX IF NOT EXISTS daily_commits_date_idx ON public.daily_commits (commit_date);

-- 権限(ほかのテーブルと同じく、アプリからの操作をすべて許可)
ALTER TABLE public.daily_commits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow_all_daily_commits" ON public.daily_commits;
CREATE POLICY "allow_all_daily_commits" ON public.daily_commits FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- ほかの人が入れた・直したコミットが、開いている画面にもすぐ出るようにする
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'daily_commits'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.daily_commits;
  END IF;
END $$;

-- 追加した欄と表を、アプリからすぐ使えるようにする
NOTIFY pgrst, 'reload schema';
