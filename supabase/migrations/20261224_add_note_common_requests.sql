-- ============================================================
-- 共有フォルダへの申請(管理者が確認してから、共有フォルダに反映する)
--   note_common_requests  申請1件につき1行
--     kind   new  = 共有フォルダに新しいノートを作りたい
--            add  = 自分のノートを共有フォルダに入れたい
--            edit = 共有フォルダのノートを直したい
--     status pending = 確認待ち / approved = 反映した / rejected = 却下した
--
-- 何度実行しても同じ結果になります。
-- このSQLを実行する前は、アプリは今までどおり動きます
-- (共有フォルダのノートは、全員がそのまま作れて直せます)。
-- 実行すると、管理者以外は「申請」になり、管理者が 反映・修正・却下 を選びます。
-- ============================================================

CREATE TABLE IF NOT EXISTS public.note_common_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind           text NOT NULL CHECK (kind IN ('new', 'add', 'edit')),
  note_id        uuid,
  folder_id      uuid,
  title          text NOT NULL DEFAULT '',
  body           text NOT NULL DEFAULT '',
  requester      text NOT NULL,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewer       text,
  review_note    text,
  reviewed_at    timestamptz,
  modified       boolean NOT NULL DEFAULT false,
  requester_done boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS note_common_requests_status_idx ON public.note_common_requests (status, created_at);

-- 権限(ほかのテーブルと同じく、アプリからの操作をすべて許可)
ALTER TABLE public.note_common_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow_all_note_common_requests" ON public.note_common_requests;
CREATE POLICY "allow_all_note_common_requests" ON public.note_common_requests FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

NOTIFY pgrst, 'reload schema';
