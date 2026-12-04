-- ============================================================
-- 共有されたノートの「後で確認」を、人ごとに覚える
--   note_check_later  ノートごと・人ごとに、「後で確認」を付けた日時
--     ・アナウンスなしで共有されたノートに「後で確認」のボタンを出す
--     ・押すと、解除するまで「まだ開いていないノート」と同じ扱いになる(印と件数が出る)
--     ・ノートを開いても消えない。もう一度ボタンを押すと解除される
--     ・どの端末で開いても同じ状態になる
--     ・ノートを消すと、この情報も一緒に消える
--
-- 何度実行しても同じ結果になります。
-- このSQLを実行する前でも、アプリは今までどおり動きます
-- (実行すると、ノートに「後で確認」のボタンが出るようになります)。
-- ============================================================

CREATE TABLE IF NOT EXISTS public.note_check_later (
  note_id    uuid NOT NULL REFERENCES public.notes(id) ON DELETE CASCADE,
  user_name  text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (note_id, user_name)
);
CREATE INDEX IF NOT EXISTS note_check_later_user_idx ON public.note_check_later (user_name);

-- 権限(ほかのテーブルと同じく、アプリからの操作をすべて許可)
ALTER TABLE public.note_check_later ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow_all_note_check_later" ON public.note_check_later;
CREATE POLICY "allow_all_note_check_later" ON public.note_check_later FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- 追加した表を、アプリからすぐ使えるようにする
NOTIFY pgrst, 'reload schema';
