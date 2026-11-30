-- ============================================================
-- Mikopos の返信に、返信できるようにする
--   mikopos_replies.parent_reply_id  どの返信あての返信か(ポストへのふつうの返信は NULL)
--
-- ・相手の返信が削除されたときは、その下の返信は消えずに、ポストへのふつうの返信として残ります
--
-- 何度実行しても同じ結果になります。
-- このSQLを実行する前でも、アプリは今までどおり動きます
-- (実行すると、返信の横に「返信」のボタンが出るようになります)。
-- ============================================================

ALTER TABLE public.mikopos_replies
  ADD COLUMN IF NOT EXISTS parent_reply_id uuid REFERENCES public.mikopos_replies(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS mikopos_replies_parent_idx ON public.mikopos_replies (parent_reply_id) WHERE parent_reply_id IS NOT NULL;

-- 追加した欄を、アプリからすぐ使えるようにする
NOTIFY pgrst, 'reload schema';
