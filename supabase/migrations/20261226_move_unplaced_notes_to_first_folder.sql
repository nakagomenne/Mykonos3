-- ============================================================
-- 行き先の無いノートを、「初期フォルダ」へ入れる(1回だけの引っ越し)
--
-- 対象: フォルダに入っておらず、公開範囲が「非公開」のノート
--       (フォルダに入っておらず、共有しているノートは動かさない。
--        それは「チームノート」の「自分が共有したノート」に並ぶ)
-- やること:
--   1. 対象のノートを持っている人に、「初期フォルダ」を1つずつ作る
--      (同じ名前のフォルダをもう持っている人には、作らずにそれを使う)
--   2. 対象のノートを、その「初期フォルダ」に入れる
--
-- ノートの中身・更新日・公開範囲は変えません。ノートは1件も消しません。
-- 「初期フォルダ」は、ふつうのフォルダです(名前を変える・削除する、が自由にできます)。
-- 何度実行しても同じ結果になります。
-- ============================================================

-- 1. 「初期フォルダ」を作る(対象のノートがある人のうち、まだ持っていない人にだけ)
INSERT INTO public.note_folders (owner, name)
SELECT DISTINCT n.owner, '初期フォルダ'
FROM public.notes n
WHERE n.folder_id IS NULL
  AND n.visibility = 'private'
  AND NOT EXISTS (
    SELECT 1 FROM public.note_folders f
    WHERE f.owner = n.owner AND f.name = '初期フォルダ' AND f.parent_id IS NULL AND f.is_common IS NOT TRUE
  );

-- 2. 対象のノートを、その人の「初期フォルダ」に入れる(更新日は変えない)
UPDATE public.notes n
SET folder_id = (
  SELECT f.id FROM public.note_folders f
  WHERE f.owner = n.owner AND f.name = '初期フォルダ' AND f.parent_id IS NULL AND f.is_common IS NOT TRUE
  ORDER BY f.created_at
  LIMIT 1
)
WHERE n.folder_id IS NULL
  AND n.visibility = 'private';

-- 3. 確かめる: 残った「行き先の無いノート」の数(0 なら成功)と、作った「初期フォルダ」の数
SELECT
  (SELECT count(*) FROM public.notes WHERE folder_id IS NULL AND visibility = 'private') AS "残った行き先の無いノート",
  (SELECT count(*) FROM public.note_folders WHERE name = '初期フォルダ' AND parent_id IS NULL AND is_common IS NOT TRUE) AS "初期フォルダの数";
