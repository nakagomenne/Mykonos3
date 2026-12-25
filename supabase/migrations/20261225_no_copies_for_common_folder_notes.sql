-- ============================================================
-- 共有フォルダのノートは、削除されてもコピーを残さない
--
-- これまで: ノートが削除されると、そのノートを自分のフォルダに入れていた人や、
--           入っていたフォルダの持ち主に、コピーを1つずつ残していた。
-- これから: 共有フォルダ(全員が見られるフォルダ)に入っているノートは、コピーを残さない。
--           それ以外のノートは、今までどおりコピーを残す。
--
-- 何度実行しても同じ結果になります。データは消しません(動き方だけを変えます)。
-- ============================================================

CREATE OR REPLACE FUNCTION public.notes_keep_copies_on_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  info jsonb;
BEGIN
  -- 「自分だけ」のノートは、ほかの人には見えていないので、コピーを残さない
  IF OLD.visibility = 'private' THEN
    RETURN OLD;
  END IF;

  -- 共有フォルダに入っているノートは、コピーを残さない
  IF OLD.folder_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.note_folders cf WHERE cf.id = OLD.folder_id AND cf.is_common IS TRUE
  ) THEN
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

NOTIFY pgrst, 'reload schema';
