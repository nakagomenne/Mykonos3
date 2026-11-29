-- ============================================================
-- 共有されたノートを「開いたか」を、人ごとに覚える
--   note_share_seen  ノートごと・人ごとに、共有されたノートを開いた日時
--     ・自分あてに共有されて、まだ開いていないノートに「NEW」の印と件数を出す
--     ・ノートを開くと記録されて、印が消える
--     ・どの端末で開いても同じ状態になる
--     ・ノートを消すと、この情報も一緒に消える
--
-- 何度実行しても同じ結果になります。
-- このSQLを実行する前でも、アプリは今までどおり動きます
-- (実行すると、「NEW」の印と件数が出るようになります。共有されたときの通知は、実行前でも出ます)。
-- ============================================================

CREATE TABLE IF NOT EXISTS public.note_share_seen (
  note_id   uuid NOT NULL REFERENCES public.notes(id) ON DELETE CASCADE,
  user_name text NOT NULL,
  seen_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (note_id, user_name)
);
CREATE INDEX IF NOT EXISTS note_share_seen_user_idx ON public.note_share_seen (user_name);

-- 権限(ほかのテーブルと同じく、アプリからの操作をすべて許可)
ALTER TABLE public.note_share_seen ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow_all_note_share_seen" ON public.note_share_seen;
CREATE POLICY "allow_all_note_share_seen" ON public.note_share_seen FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- 追加した表を、アプリからすぐ使えるようにする
NOTIFY pgrst, 'reload schema';
