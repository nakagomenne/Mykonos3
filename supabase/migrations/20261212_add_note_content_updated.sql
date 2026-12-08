-- ============================================================
-- ノートの「内容が編集された日時」を覚える
--   notes.content_updated_at  題名か本文が最後に変わった日時
--   notes.content_updated_by  そのとき編集した人
--     ・自分あてに共有されたノートが、前に開いたあとで編集されたら「更新」の印と件数を出す
--     ・ノートを開くと、印が消える
--     ・ピン留め・フォルダ・公開範囲・アナウンスなどの変更では変わらない(題名か本文が変わったときだけ)
--     ・日時は、データベースが自動で入れる(アプリを開いている端末の時計に左右されない)
--
-- 何度実行しても同じ結果になります。
-- このSQLを実行する前でも、アプリは今までどおり動きます
-- (実行すると、それ以降の編集から「更新」の印が出るようになります。実行より前の編集には付きません)。
-- ============================================================

ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS content_updated_at timestamptz;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS content_updated_by text;

-- 題名か本文が変わったときだけ、日時と編集した人を入れる
CREATE OR REPLACE FUNCTION public.notes_stamp_content_updated()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.title IS DISTINCT FROM OLD.title OR NEW.body IS DISTINCT FROM OLD.body THEN
    NEW.content_updated_at := now();
    NEW.content_updated_by := COALESCE(NEW.updated_by, NEW.owner);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notes_stamp_content_updated ON public.notes;
CREATE TRIGGER notes_stamp_content_updated
  BEFORE UPDATE ON public.notes
  FOR EACH ROW EXECUTE FUNCTION public.notes_stamp_content_updated();

-- 追加した列を、アプリからすぐ使えるようにする
NOTIFY pgrst, 'reload schema';
