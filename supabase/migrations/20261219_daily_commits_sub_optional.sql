-- ============================================================
-- 当日コミット：副商材を入れなくても保存できるようにする
--   主商材のコミットが入っていれば「入力済み」として扱う。副商材は空のままでもよい。
--   daily_commits.sub_commit / first_sub を、空(NULL)でも入るようにする
--
-- 何度実行しても同じ結果になります。
-- このSQLを実行する前でも、主商材と副商材の両方を選べば今までどおり保存できます
-- (実行すると、主商材だけで保存できるようになります)。
-- ============================================================

ALTER TABLE public.daily_commits ALTER COLUMN sub_commit DROP NOT NULL;
ALTER TABLE public.daily_commits ALTER COLUMN first_sub  DROP NOT NULL;

NOTIFY pgrst, 'reload schema';
