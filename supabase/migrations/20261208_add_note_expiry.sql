-- ============================================================
-- ノートの「自動で削除する日」と、削除されたときに残すコピー
--   notes.expires_on      自動で削除する日(この日を過ぎると、自動で削除する)。決めていなければ NULL
--   notes.deleted_source  「元のノートが削除されたので、自動で残したコピー」の印
--                         (作った人・削除された日時・期限切れで消えたか)。ふつうのノートは NULL
--
-- しくみ:
--   ・ノートが削除されるとき(期限切れでも、手で消しても)、
--     そのノートを自分のフォルダに入れていた、作った人以外の人に、コピーを1つずつ残す
--       - 共有されたノートを「自分のフォルダに入れる」で入れていた人
--       - 自分の共同フォルダに、ほかの人がノートを入れていた場合の、フォルダの持ち主
--   ・コピーは、その人のノートになる(同じフォルダに入る・公開範囲は「自分だけ」)
--   ・削除の時点で、その人が見られないノート(「自分だけ」に戻されていた など)は、コピーを残さない
--   ・コピーは、データベースが自動で作る(だれの画面で消しても、同じように残る)
--
-- 何度実行しても同じ結果になります。
-- このSQLを実行する前でも、アプリは今までどおり動きます
-- (実行すると、ノートに「自動削除」の欄が出るようになります)。
-- ============================================================

ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS expires_on date;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS deleted_source jsonb;
CREATE INDEX IF NOT EXISTS idx_notes_expires_on ON public.notes(expires_on) WHERE expires_on IS NOT NULL;

CREATE OR REPLACE FUNCTION public.notes_keep_copies_on_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  info jsonb;
BEGIN
  -- 「自分だけ」のノートは、ほかの人には見えていないので、コピーを残さない
  IF OLD.visibility = 'private' THEN
    RETURN OLD;
  END IF;

  info := jsonb_build_object(
    'owner', OLD.owner,
    'deletedAt', now(),
    'expired', (OLD.expires_on IS NOT NULL AND OLD.expires_on < (now() AT TIME ZONE 'Asia/Tokyo')::date)
  );

  INSERT INTO public.notes (owner, folder_id, title, body, visibility, shared_with, pinned, tags, updated_by, deleted_source)
  SELECT t.user_name, t.folder_id, OLD.title, OLD.body, 'private', '{}'::text[], false, OLD.tags, t.user_name, info
  FROM (
    SELECT DISTINCT ON (x.user_name) x.user_name, x.folder_id
    FROM (
      -- 「自分のフォルダに入れる」で入れていた人
      SELECT p.user_name, p.folder_id, 0 AS pri
      FROM public.note_placements p
      JOIN public.note_folders f ON f.id = p.folder_id AND f.owner = p.user_name
      WHERE p.note_id = OLD.id
      UNION ALL
      -- ほかの人の共同フォルダに入っていた場合の、フォルダの持ち主
      SELECT f.owner, f.id, 1 AS pri
      FROM public.note_folders f
      WHERE f.id = OLD.folder_id
    ) x
    WHERE x.user_name <> OLD.owner
    ORDER BY x.user_name, x.pri
  ) t
  WHERE OLD.visibility IN ('public', 'admin')
     OR t.user_name = ANY (OLD.shared_with)
     OR EXISTS (SELECT 1 FROM unnest(OLD.shared_with) AS s WHERE s LIKE '@group:%');

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS notes_keep_copies_on_delete ON public.notes;
CREATE TRIGGER notes_keep_copies_on_delete
  BEFORE DELETE ON public.notes
  FOR EACH ROW EXECUTE FUNCTION public.notes_keep_copies_on_delete();

-- 追加した欄を、アプリからすぐ使えるようにする
NOTIFY pgrst, 'reload schema';
