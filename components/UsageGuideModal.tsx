import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { XMarkIcon } from './icons';

interface UsageGuideModalProps {
  isDarkMode?: boolean;
  onClose: () => void;
}

interface GuidePoint {
  title: string;
  body: string;
}

interface GuideChapter {
  id: string;
  icon: string;
  title: string;
  lead: string;
  image?: string;
  imageAlt?: string;
  /** 画像内の赤い丸数字(①②…)に対応する説明 */
  points?: GuidePoint[];
  tips?: string[];
}

// 画像は public/guide/ に置いたスクリーンショット(ダミーデータで撮影)。
// 画面を変更したときは、画像と説明をここで更新してください。
const IMG = (name: string) => `/guide/${name}`;

const CHAPTERS: GuideChapter[] = [
  {
    id: 'header',
    icon: '🧭',
    title: '画面の見かた(ヘッダー)',
    lead: 'まずは、画面の一番上から。よく使うボタンは、ぜんぶここに並んでいます。',
    image: IMG('01_header.png'),
    imageAlt: 'ヘッダーの画面。検索・ノート・ポスト・各種ボタン・ユーザーメニューに番号が付いています',
    points: [
      { title: '検索', body: '顧客ID・申込番号・メンバー名を入れると、案件を探せます。ノートも一緒に探せます。' },
      { title: 'ノート', body: 'メモや手順を書いて、みんなと共有できる場所です。まだ確認していない「アナウンス」があると、赤い数字が付きます。' },
      { title: 'ポスト', body: 'ひとこと(120文字まで)を投稿して、みんなのポストを見られます。「いいね」や返信もできます。' },
      { title: '管理者用メニュー', body: '管理者にだけ出ます。アラートの確認、ユーザー管理、周知事項、稼働ルールなどを扱います。' },
      { title: 'ユーザーメニュー', body: '自分の名前を押すと開きます。稼働ステータス、各種設定、この使い方ガイド、ログアウトはここです。' },
      { title: 'お知らせバー', body: '管理者からのお知らせが流れます。' },
    ],
  },
  {
    id: 'mine',
    icon: '🙋',
    title: '自分のページ(タブとプロフィール)',
    lead: 'ログインすると、「自分」のタブが開きます。自分あての案件が、ここでひと目で分かります。',
    image: IMG('02_profile.png'),
    imageAlt: 'タブとプロフィール欄の画面',
    points: [
      { title: 'タブ', body: '「自分」と「自分以外」を切り替えます。権限がある人には「回線前確」「電気契確」も出ます。赤い数字は、まだ見ていない新着の件数です。' },
      { title: 'アイコン', body: '自分のプロフィール画像です。ユーザーメニューの「アイコン変更」から変えられます。' },
      { title: 'ポスト', body: '自分が投稿したひとことです。押すと書き直せます。' },
      { title: '稼働ステータス', body: '今、依頼を受けられるかどうかです。「受付可」「一時受付不可」「当日受付不可」「非稼働」から選び、ほかのメンバーにも見えます。' },
      { title: '件数', body: '見込・見込留守・長期見込の案件が、それぞれ何件あるかです。' },
    ],
    tips: ['席を外すときは、稼働ステータスを切り替えておきましょう。ユーザーメニューの一番上から、すぐ変えられます。'],
  },
  {
    id: 'create',
    icon: '➕',
    title: '案件を作成する',
    lead: '「新規作成」を押すと、入力の画面が開きます。「*」の付いた項目を入れて、「依頼を作成」を押せば完了です。',
    image: IMG('03_form.png'),
    imageAlt: '新規作成フォームの画面',
    points: [
      { title: '顧客ID', body: '顧客IDを入れます。同じIDの案件がもうあるときは、確認のメッセージが出ます。' },
      { title: '担当者', body: 'この案件を担当するメンバーを選びます。' },
      { title: '予定日時', body: '日付と時刻を選びます。時刻の代わりに「待機中」「至急」「このあとOK」「時設なし」「入電待ち」も選べます。回線前確・電気契確の案件では、「このあとOK」の代わりに「順次」を選びます(「順次」は、当日以外の日付でも選べます)。「厳守」「詳細な時設」も付けられます。' },
      { title: 'ランク・リスト種別', body: 'ランクと、リスト種別(回線 / MF / OK / NG / 保険)を選びます。大事な案件には、★で印を付けられます。' },
      { title: '備考', body: '担当者に伝えておきたいことを書きます。' },
      { title: '依頼を作成', body: '入力できたら押します。最初からやり直したいときは、「クリア」で空に戻せます。' },
    ],
  },
  {
    id: 'list',
    icon: '📋',
    title: '案件の一覧と操作',
    lead: '自分あての案件が、日時の近い順に並びます。色と印を見れば、状況が分かります。',
    image: IMG('04_list.png'),
    imageAlt: '案件一覧の画面',
    points: [
      { title: '完了非表示', body: 'オンにすると、完了した案件を隠します。完了した案件も見たいときは、オフにします。' },
      { title: '顧客ID', body: '右のアイコンで、IDをコピーできます。「NEW」は、新しく届いた案件です。左の丸にチェックを入れると、完了になります。' },
      { title: '日時', body: '予定の日時です。「至急」は赤、「待機中」は緑、のように色で見分けられます。押すと、その場で変えられます。' },
      { title: 'ランク', body: '案件のランクです。押すと、その場で変えられます。' },
      { title: '留守', body: '留守だった回数です。電話のアイコンを押すたびに、1回ずつ増えます(9回まで)。見込ランクの案件は、対応する「留守」ランクに自動で変わります。' },
      { title: '編集', body: '種別・担当・依頼者・備考などを直せます。' },
    ],
    tips: ['一覧の行を押すと、次の「案件の詳細」が開きます。'],
  },
  {
    id: 'detail',
    icon: '🔍',
    title: '案件の詳細',
    lead: '一覧の行を押すと、案件の詳細が開きます。備考の全文や、作成した日時まで見られます。',
    image: IMG('05_detail.png'),
    imageAlt: '依頼詳細の画面',
    points: [
      { title: '顧客ID', body: '「コピー」のアイコンで、IDをコピーできます。' },
      { title: '担当・日時・ランク', body: '担当者、架電の予定日時、ランク、リスト種別が分かります。' },
    ],
  },
  {
    id: 'others',
    icon: '👥',
    title: '自分以外のメンバー・シフト・新規依頼',
    lead: '「自分以外」のタブでは、ほかのメンバーの案件を見たり、ほかのメンバーに依頼したりできます。',
    image: IMG('06_others.png'),
    imageAlt: '自分以外タブの画面',
    points: [
      { title: 'メンバー一覧', body: 'アイコンの色で、稼働ステータスが分かります(青:受付可 / 黄:一時受付不可 / 赤:当日受付不可 / 灰:非稼働)。押すと、そのメンバーの案件が見られます。' },
      { title: '新規依頼', body: 'ほかのメンバーあての案件を作ります。作り方は、「案件を作成する」と同じです。' },
      { title: 'シフト確認', body: 'カレンダーで日付を選ぶと、その日に稼働するメンバーが分かります。依頼する前に見ておくと安心です。' },
    ],
    tips: ['稼働していないメンバーに依頼しようとすると、確認のメッセージが出ることがあります。'],
  },
  {
    id: 'post',
    icon: '💬',
    title: 'ポスト(ひとこと投稿)',
    lead: 'ヘッダーの吹き出しのアイコンから開きます。ひとことを投稿したり、みんなのポストを見たりできます。',
    image: IMG('07_post.png'),
    imageAlt: 'ポストの画面',
    points: [
      { title: '投稿欄', body: '120文字まで書けます。「ポスト」を押すと投稿され、プロフィールにも出ます。「削除」で取り下げられます。' },
      { title: 'いいね', body: 'ハートを押すと「いいね」できます。もう一度押すと取り消せます。' },
      { title: '返信', body: '「返信」から、そのポストにコメントできます。' },
      { title: 'タイムライン', body: 'ポストは上書きされず、新しい順に積み重なって残ります。一番新しいポストが、プロフィールの「ひとこと」になります。自分のポストは、「削除」で消せます。' },
      { title: '画像・GIF', body: '「画像・GIF」から、1枚付けられます(画像をドラッグしても、コピーした画像を貼り付けても付きます)。GIF は動いたまま出ます(5MBまで)。' },
      { title: '投票', body: '「投票」を押すと、2〜4つの選択肢で、かんたんなアンケートを作れます。1人1票で、あとから選び直せます。' },
      { title: 'メンション', body: '本文で「@」を打つと、名前の候補が出ます。選ぶと「@名前」が入り、その人に通知が届きます(通知が届くのは、名前を呼ばれた投稿だけです。返信やいいねでは届きません)。通知は、マイメニューの通知設定にある「ミコポスの通知」でオン・オフできます。' },
    ],
    tips: ['新しいポストや返信があると、アイコンに数字が付きます。開くと消えます。'],
  },
  {
    id: 'notes',
    icon: '📓',
    title: 'ノート',
    lead: 'ヘッダーの本のアイコンから開きます。メモ、手順、みんなへの連絡などを書いて、整理できます。',
    image: IMG('08_notes.png'),
    imageAlt: 'ノート画面の編集中の様子',
    points: [
      { title: '新規ノート', body: '押すと、書く画面が開きます。書けたら「保存」を押します。保存するには、入れるフォルダを選ぶか、だれかに共有するかの、どちらかが必要です。' },
      { title: 'フォルダ・一覧', body: '左で、フォルダや「アナウンス」「共有されたノート」を切り替えます。まん中に、ノートが並びます。' },
      { title: '公開範囲・フォルダ', body: 'だれに見せるかを、非公開 / 全員 / 特定メンバーから選びます。公開範囲とフォルダは、「編集」を押さなくても変えられて、選ぶとすぐ反映されます。' },
      { title: '本文', body: '「書式・添付」から、見出し・箇条書き・表・画像などを使えます。画像は、貼り付けるだけでも入ります。' },
    ],
    tips: [
      '保存したノートは、開くと読むだけの画面になります。直すときは「編集」を押し、終わったら「保存」を押します。自動では保存されないので、気をつけてください。「キャンセル」で、直す前に戻せます。',
      'パソコンでは、ノートを開くと、フォルダの欄とノートの一覧が左はしにたたまれて、本文が広く出ます。左はしのバーを押すと、また開きます。',
      '読んでほしい連絡は、「アナウンス」で出すと、メンバーに通知が届き、だれが確認したかも分かります。',
      'アナウンスを受け取ったら、「確認しました」を押すだけです。確認したアナウンスは「確認済み」に移り、いつでも見返せます(出した日でまとまっていて、検索もできます)。',
      'もっと詳しい使い方は、ノートの画面の「？」から見られます。',
    ],
  },
  {
    id: 'menu',
    icon: '⚙️',
    title: 'ユーザーメニュー(設定)',
    lead: '右上の自分の名前を押すと開きます。自分に関する設定は、ここにまとまっています。',
    image: IMG('09_menu.png'),
    imageAlt: 'ユーザーメニューの画面',
    points: [
      { title: '稼働ステータス', body: '受付可 / 一時受付不可 / 当日受付不可 / 非稼働 を切り替えます。' },
      { title: '各種設定', body: 'スケジュール、稼働時間、パスワード、アイコンを変えられます。' },
      { title: 'ポスト・稼働ルール・バグ報告 / 要望・使い方ガイド', body: '「動きがおかしい」「こうしてほしい」は、「バグ報告 / 要望」から気軽に送ってください。' },
      { title: 'ダークモード', body: '画面を、暗い色に切り替えます。' },
      { title: '通知設定', body: 'どの通知を受け取るかを選びます。' },
      { title: 'ログアウト', body: 'ログアウトします。ほかの人も使うパソコンでは、必ずログアウトしてください。' },
    ],
  },
  {
    id: 'faq',
    icon: '❓',
    title: 'こんなときは',
    lead: '困ったら、まずここを見てください。',
    tips: [
      '表示が古い・動きがおかしい → ブラウザを読み込み直してください(キーボードの F5)。たいていは、これで直ります。',
      '案件が見つからない → 「完了非表示」がオンになっていないかを見てください。検索の欄にIDを入れても探せます。',
      '日時を間違えた → 一覧の日時を押すと、その場で直せます。',
      '直らない・こうしてほしい → ユーザーメニューの「バグ報告 / 要望」から送ってください。',
      '画面の写真は、サンプルのデータです。名前や件数は、実際の画面と違います。',
    ],
  },
];

const UsageGuideModal: React.FC<UsageGuideModalProps> = ({ isDarkMode = false, onClose }) => {
  const d = isDarkMode;
  const [activeId, setActiveId] = useState(CHAPTERS[0].id);
  const [zoom, setZoom] = useState<{ src: string; alt: string } | null>(null);
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const lockScrollSpy = useRef(false);

  // Esc で閉じる(拡大中は拡大だけ閉じる)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (zoom) setZoom(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoom, onClose]);

  // 背景のスクロールを止める
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const goTo = (id: string) => {
    setActiveId(id);
    const el = sectionRefs.current[id];
    const box = scrollRef.current;
    if (el && box) {
      lockScrollSpy.current = true;
      box.scrollTo({ top: el.offsetTop - 8, behavior: 'smooth' });
      window.setTimeout(() => { lockScrollSpy.current = false; }, 600);
    }
  };

  // スクロール位置に合わせて目次の選択を更新
  const onScroll = () => {
    if (lockScrollSpy.current) return;
    const box = scrollRef.current;
    if (!box) return;
    const y = box.scrollTop + 40;
    let cur = CHAPTERS[0].id;
    for (const c of CHAPTERS) {
      const el = sectionRefs.current[c.id];
      if (el && el.offsetTop <= y) cur = c.id;
    }
    setActiveId(cur);
  };

  const border = d ? 'border-slate-700' : 'border-slate-200';
  const muted = d ? 'text-slate-300' : 'text-slate-600';

  return createPortal(
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-2 sm:p-4 z-[210]" onClick={onClose} role="dialog" aria-modal="true" aria-label="使い方ガイド">
      <div
        className={`${d ? 'bg-[#1a2234] text-slate-200' : 'bg-white text-slate-700'} rounded-xl shadow-2xl w-full max-w-5xl h-[92vh] flex flex-col overflow-hidden`}
        onClick={e => e.stopPropagation()}
      >
        <div className="px-4 py-3 flex items-center justify-between bg-[#0193be] text-white flex-shrink-0">
          <h2 className="text-lg font-bold">📖 Mykonos 使い方ガイド</h2>
          <button onClick={onClose} aria-label="閉じる" className="p-1 rounded-full hover:bg-white/20">
            <XMarkIcon className="w-6 h-6" />
          </button>
        </div>

        {/* スマホ: 横スクロールの目次 */}
        <div className={`md:hidden flex gap-2 overflow-x-auto px-3 py-2 border-b ${border} flex-shrink-0`}>
          {CHAPTERS.map(c => (
            <button
              key={c.id}
              onClick={() => goTo(c.id)}
              className={`whitespace-nowrap text-xs font-bold px-3 py-1.5 rounded-full border transition-colors ${
                activeId === c.id
                  ? 'bg-[#0193be] text-white border-[#0193be]'
                  : d ? 'border-slate-600 text-slate-300' : 'border-slate-300 text-slate-600'
              }`}
            >
              {c.icon} {c.title.replace(/\(.*\)/, '')}
            </button>
          ))}
        </div>

        <div className="flex flex-1 min-h-0">
          {/* PC: 左の目次 */}
          <nav className={`hidden md:block w-60 flex-shrink-0 border-r ${border} overflow-y-auto py-3 ${d ? 'bg-[#151c2b]' : 'bg-slate-50'}`}>
            <div className={`px-4 pb-2 text-[11px] font-bold tracking-wider ${d ? 'text-slate-400' : 'text-slate-500'}`}>もくじ</div>
            {CHAPTERS.map((c, i) => (
              <button
                key={c.id}
                onClick={() => goTo(c.id)}
                className={`w-full text-left px-4 py-2 text-sm flex items-start gap-2 transition-colors border-l-4 ${
                  activeId === c.id
                    ? d ? 'bg-slate-700/60 border-[#0193be] font-bold text-white' : 'bg-[#0193be]/10 border-[#0193be] font-bold text-[#017a9c]'
                    : d ? 'border-transparent hover:bg-slate-700/40' : 'border-transparent hover:bg-slate-100'
                }`}
              >
                <span className="flex-shrink-0">{c.icon}</span>
                <span><span className={`text-xs mr-1 ${d ? 'text-slate-400' : 'text-slate-400'}`}>{i + 1}.</span>{c.title}</span>
              </button>
            ))}
          </nav>

          {/* 本文 */}
          <div ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto px-4 sm:px-8 py-5 relative scroll-smooth">
            <p className={`text-sm ${muted} mb-6 leading-relaxed`}>
              Mykonos(ミコノス)は、案件の依頼と管理、メンバーとの連絡を、ひとつにまとめたツールです。
              はじめての人も、画面の写真を見ながら読めば大丈夫。全部を読まなくても、左のもくじから、知りたい所だけ開けます。写真の<span className="inline-block mx-1 px-1.5 rounded-full bg-red-500 text-white text-xs font-bold">1</span>のような赤い数字は、下の説明の番号と同じです。写真を押すと、大きく見られます。
            </p>

            {CHAPTERS.map((c, i) => (
              <section
                key={c.id}
                ref={el => { sectionRefs.current[c.id] = el; }}
                className={`pb-8 mb-8 ${i < CHAPTERS.length - 1 ? `border-b ${border}` : ''}`}
              >
                <h3 className={`text-lg font-bold mb-1 flex items-center gap-2 ${d ? 'text-white' : 'text-slate-800'}`}>
                  <span className="text-xl">{c.icon}</span>
                  <span><span className="text-[#0193be] mr-1">{i + 1}.</span>{c.title}</span>
                </h3>
                <p className={`text-sm ${muted} mb-3 leading-relaxed`}>{c.lead}</p>

                {c.image && !failed[c.id] && (
                  <button
                    type="button"
                    onClick={() => setZoom({ src: c.image!, alt: c.imageAlt || c.title })}
                    className={`block w-full rounded-lg overflow-hidden border ${border} mb-4 cursor-zoom-in bg-slate-100 group relative`}
                    aria-label={`${c.title}の画像を拡大`}
                  >
                    <img
                      src={c.image}
                      alt={c.imageAlt || c.title}
                      loading="lazy"
                      className="w-full h-auto block"
                      onError={() => setFailed(f => ({ ...f, [c.id]: true }))}
                    />
                    <span className="absolute right-2 bottom-2 text-[11px] font-bold bg-black/60 text-white px-2 py-0.5 rounded-full opacity-90">🔍 拡大</span>
                  </button>
                )}
                {c.image && failed[c.id] && (
                  <div className={`rounded-lg border border-dashed ${border} p-4 mb-4 text-xs ${muted}`}>画像を読み込めませんでした。</div>
                )}

                {c.points && (
                  <ol className="space-y-2.5 mb-3">
                    {c.points.map((pt, idx) => (
                      <li key={pt.title} className="flex gap-3">
                        <span className="flex-shrink-0 w-6 h-6 rounded-full bg-red-500 text-white text-xs font-bold flex items-center justify-center mt-0.5" aria-label={`番号${idx + 1}`}>{idx + 1}</span>
                        <div className="text-sm leading-relaxed">
                          <span className={`font-bold ${d ? 'text-white' : 'text-slate-800'}`}>{pt.title}</span>
                          <span className={`${muted}`}> — {pt.body}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}

                {c.tips && c.tips.length > 0 && (
                  <ul className={`rounded-lg px-4 py-3 space-y-1.5 text-sm leading-relaxed ${d ? 'bg-amber-400/10 text-amber-100' : 'bg-amber-50 text-amber-900'}`}>
                    {c.tips.map(t => (
                      <li key={t} className="flex gap-2"><span className="flex-shrink-0">💡</span><span>{t}</span></li>
                    ))}
                  </ul>
                )}
              </section>
            ))}

            <div className="h-24" />
          </div>
        </div>

        <div className={`px-4 py-3 border-t ${border} flex items-center justify-between flex-shrink-0`}>
          <span className={`text-xs ${d ? 'text-slate-400' : 'text-slate-500'}`}>※ 写真はサンプルデータです</span>
          <button onClick={onClose} className="px-5 py-2 rounded-md text-sm font-bold text-white bg-[#0193be] hover:bg-[#017a9c]">閉じる</button>
        </div>
      </div>

      {zoom && (
        <div
          className="fixed inset-0 z-[220] bg-black/85 flex items-center justify-center p-2 cursor-zoom-out"
          onClick={e => { e.stopPropagation(); setZoom(null); }}
        >
          <button className="absolute top-3 right-3 text-white p-2 rounded-full bg-black/50 hover:bg-black/70" aria-label="拡大を閉じる">
            <XMarkIcon className="w-6 h-6" />
          </button>
          <img src={zoom.src} alt={zoom.alt} className="max-w-full max-h-full object-contain rounded shadow-2xl" />
        </div>
      )}
    </div>,
    document.body
  );
};

export default UsageGuideModal;
