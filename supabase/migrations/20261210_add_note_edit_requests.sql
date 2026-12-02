-- ============================================================
-- ノートの「共同編集の申請」と、人ごとの共同編集
--   notes.editors        このノートを編集できる人(名前の一覧)。申請を承認された人が入る
--                        (「共同編集」をオンにすると、今までどおり見られる人みんなが編集できる。
--                          こちらは、オンにしていないノートで、決まった人だけに編集を許すための欄)
--   note_edit_requests   「編集させてほしい」という申請(ノートごと・人ごとに1つ)
--     ・見るだけの人が申請する
--     ・作った人か、すでに編集できる人が承認すると、その人が notes.editors に入り、申請は消える
--     ・見送ると、申請だけが消える
--     ・ノートを消すと、申請も一緒に消える
--
-- 何度実行しても同じ結果になります。
-- このSQLを実行する前でも、アプリは今までどおり動きます
-- (実行すると、ノートに「共同編集を申請」のボタンが出るようになります)。
-- ============================================================

ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS editors text[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS public.note_edit_requests (
  note_id    uuid NOT NULL REFERENCES public.notes(id) ON DELETE CASCADE,
  user_name  text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (note_id, user_name)
);

-- 権限(ほかのテーブルと同じく、アプリからの操作をすべて許可)
ALTER TABLE public.note_edit_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow_all_note_edit_requests" ON public.note_edit_requests;
CREATE POLICY "allow_all_note_edit_requests" ON public.note_edit_requests FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- Realtime (申請が入ったこと・承認されたことを、すぐ画面に出すため)
ALTER TABLE public.note_edit_requests REPLICA IDENTITY FULL;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.note_edit_requests;
EXCEPTION WHEN duplicate_object THEN
  NULL; -- すでに登録済み
END $$;

-- 追加した欄・表を、アプリからすぐ使えるようにする
NOTIFY pgrst, 'reload schema';
