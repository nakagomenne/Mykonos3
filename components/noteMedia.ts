import { Node, mergeAttributes } from '@tiptap/core';

// ────────────────────────────────────────────────────────────
// ノート本文に入れる「音声」と「動画(外部リンクの埋め込み)」
//  - 音声: Storage に置いたファイルを、ノートの中で再生する
//  - 動画: YouTube / Google ドライブ / Vimeo のリンクを、ノートの中で再生する
//          (動画そのものは Mykonos に保存しない = 容量を使わない)
// ────────────────────────────────────────────────────────────

/** 動画のリンクを、埋め込み用の URL に直す。対応していないリンクは null */
export function toVideoEmbedUrl(input: string): string | null {
  let url: URL;
  try { url = new URL(input.trim()); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.replace(/^www\.|^m\./, '');
  const id = (s: string | null | undefined) => (s && /^[\w-]{6,80}$/.test(s) ? s : null);

  // YouTube: watch?v=ID / youtu.be/ID / shorts/ID / live/ID / embed/ID
  if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'youtu.be') {
    const parts = url.pathname.split('/').filter(Boolean);
    const vid = host === 'youtu.be'
      ? id(parts[0])
      : id(url.searchParams.get('v')) ?? (['shorts', 'live', 'embed'].includes(parts[0]) ? id(parts[1]) : null);
    if (!vid) return null;
    const t = parseInt((url.searchParams.get('t') ?? url.searchParams.get('start') ?? '').replace(/s$/, ''), 10);
    return `https://www.youtube-nocookie.com/embed/${vid}${t > 0 ? `?start=${t}` : ''}`;
  }
  // Google ドライブ: /file/d/ID/view など、または open?id=ID
  if (host === 'drive.google.com') {
    const m = url.pathname.match(/\/file\/d\/([\w-]+)/);
    const fid = id(m?.[1]) ?? id(url.searchParams.get('id'));
    return fid ? `https://drive.google.com/file/d/${fid}/preview` : null;
  }
  // Vimeo: vimeo.com/123456 / player.vimeo.com/video/123456
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = url.pathname.match(/\/(\d{6,12})(?:\/|$)/);
    return m ? `https://player.vimeo.com/video/${m[1]}` : null;
  }
  return null;
}

/** 本文に保存されている埋め込み URL が、こちらで作った形のものか(それ以外は表示しない) */
function isSafeEmbedUrl(src: string | null | undefined): src is string {
  return !!src && (
    /^https:\/\/www\.youtube-nocookie\.com\/embed\/[\w-]+(\?start=\d+)?$/.test(src) ||
    /^https:\/\/drive\.google\.com\/file\/d\/[\w-]+\/preview$/.test(src) ||
    /^https:\/\/player\.vimeo\.com\/video\/\d+$/.test(src)
  );
}

function isSafeMediaUrl(src: string | null | undefined): src is string {
  return !!src && /^https:\/\//i.test(src);
}

/** 貼り付けただけで動画として入れるリンクか(YouTube・Vimeo。ドライブは動画以外もあるのでボタンから) */
export function isAutoEmbedVideoUrl(text: string): boolean {
  const t = text.trim();
  if (!/^https?:\/\/\S+$/.test(t)) return false;
  const embed = toVideoEmbedUrl(t);
  return !!embed && !embed.startsWith('https://drive.google.com/');
}

const AUDIO_EXTS = new Set(['mp3', 'm4a', 'wav', 'aac', 'ogg', 'oga', 'opus', 'flac', 'weba', 'amr', 'wma']);

/** 音声ファイルか(種類の申告、または拡張子で判定) */
export function isAudioFile(file: { type: string; name: string }): boolean {
  if (file.type.startsWith('audio/')) return true;
  const ext = (file.name.split('.').pop() ?? '').toLowerCase();
  return AUDIO_EXTS.has(ext);
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    noteAudio: { setNoteAudio: (attrs: { src: string; name: string }) => ReturnType };
    noteVideo: { setNoteVideo: (attrs: { src: string }) => ReturnType };
  }
}

/** 音声: 再生バー + ファイル名 */
export const NoteAudio = Node.create({
  name: 'noteAudio',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      src: { default: null, rendered: false },
      name: { default: '', rendered: false },
    };
  },

  parseHTML() {
    return [{
      tag: 'div[data-note-audio]',
      getAttrs: el => {
        const node = el as HTMLElement;
        const src = node.querySelector('audio')?.getAttribute('src');
        if (!isSafeMediaUrl(src)) return false;
        return { src, name: node.getAttribute('data-name') ?? '' };
      },
    }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const { src, name } = node.attrs as { src: string | null; name: string };
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-note-audio': '', 'data-name': name, class: 'note-audio' }),
      ['div', { class: 'note-audio-name' }, name || '音声'],
      ['audio', { controls: 'true', preload: 'metadata', src: isSafeMediaUrl(src) ? src : '' }],
    ];
  },

  /**
   * 画面に出す形。保存される HTML(renderHTML)と同じ並びに、編集中だけ「名前を変える」ボタンを足す。
   *  - ボタン(または名前のダブルクリック)で、名前がその場で入力欄に変わる
   *  - Enter か、欄の外を押すと確定。Esc でやめる。空にしたときは、元の名前のまま
   *  - 変わるのはノートに出す名前だけ(置いてある音声ファイルそのものは変えない)
   */
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let current = node;
      let input: HTMLInputElement | null = null;

      const dom = document.createElement('div');
      dom.className = 'note-audio';
      dom.setAttribute('data-note-audio', '');
      const head = document.createElement('div');
      head.className = 'note-audio-head';
      const nameEl = document.createElement('div');
      nameEl.className = 'note-audio-name';
      const renameBtn = document.createElement('button');
      renameBtn.type = 'button';
      renameBtn.className = 'note-audio-rename';
      renameBtn.title = '音声の名前を変えます';
      renameBtn.setAttribute('aria-label', '音声の名前を変える');
      renameBtn.contentEditable = 'false';
      renameBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg><span>名前を変える</span>';
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.preload = 'metadata';
      head.append(nameEl, renameBtn);
      dom.append(head, audio);

      const paint = () => {
        const { src, name } = current.attrs as { src: string | null; name: string };
        dom.setAttribute('data-name', name);
        nameEl.textContent = name || '音声';
        const safe = isSafeMediaUrl(src) ? (src as string) : '';
        // 同じ音声のときは入れ直さない(再生中に、頭に戻ってしまうため)
        if (audio.getAttribute('src') !== safe) audio.setAttribute('src', safe);
      };
      paint();

      const finish = (save: boolean) => {
        if (!input) return;
        const el = input;
        input = null;
        const next = el.value.trim().slice(0, 120);
        el.remove();
        nameEl.style.display = '';
        renameBtn.style.display = '';
        if (!save || !next || next === current.attrs.name || !editor.isEditable) return;
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (typeof pos !== 'number') return;
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, name: next }));
      };
      const start = () => {
        if (input || !editor.isEditable) return;
        const el = document.createElement('input');
        el.type = 'text';
        el.className = 'note-audio-name-input';
        el.value = (current.attrs.name as string) || '';
        el.maxLength = 120;
        el.placeholder = '音声の名前';
        el.setAttribute('aria-label', '音声の名前');
        el.addEventListener('keydown', e => {
          if (e.isComposing) return; // 日本語の変換を確定する Enter では、確定しない
          if (e.key === 'Enter') { e.preventDefault(); finish(true); editor.commands.focus(); }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); editor.commands.focus(); }
        });
        el.addEventListener('blur', () => finish(true));
        input = el;
        nameEl.style.display = 'none';
        renameBtn.style.display = 'none';
        head.prepend(el);
        el.focus();
        // 拡張子(.mp3 など)の手前までを選んでおく(名前だけをすぐ打ち直せるように)
        const dot = el.value.lastIndexOf('.');
        el.setSelectionRange(0, dot > 0 ? dot : el.value.length);
      };
      // 音声のかたまりは、全体が「つかんで動かせる」設定になっている(本文の中で並べ替えるため)。
      // そのままだと、再生位置のスライダーをドラッグしたときに、かたまりごと動かす操作に取られて飛ばせない。
      // 再生バーの上にいるあいだ・押しているあいだは「つかんで動かせる」を外し、離れたら戻す
      // (かたまりを動かすときは、名前のあたりをつかむ)
      const setDraggable = (on: boolean) => { if (dom.draggable !== on) dom.draggable = on; };
      audio.addEventListener('pointerenter', () => setDraggable(false));
      audio.addEventListener('pointerleave', e => { if (!(e as PointerEvent).buttons) setDraggable(true); });
      dom.addEventListener('pointerdown', e => setDraggable(!audio.contains(e.target as globalThis.Node)), true);
      audio.addEventListener('pointerup', e => { if (!audio.matches(':hover')) setDraggable(true); void e; });
      // 念のため: 再生バーからは、かたまりのドラッグを始めさせない
      dom.addEventListener('dragstart', e => { if (audio.contains(e.target as globalThis.Node)) e.preventDefault(); });
      renameBtn.addEventListener('mousedown', e => e.preventDefault());
      renameBtn.addEventListener('click', e => { e.preventDefault(); start(); });
      nameEl.addEventListener('dblclick', e => { if (editor.isEditable) { e.preventDefault(); start(); } });

      return {
        dom,
        update: updated => {
          if (updated.type !== current.type) return false;
          current = updated;
          paint();
          return true;
        },
        // 名前の入力欄とボタンの操作は、本文の編集(選択・ドラッグ・キー操作)に渡さない。
        // 再生バーの操作も渡さない: 渡すと、押した瞬間に音声のかたまりごと「つかんで動かす」状態になり、
        // 再生位置のスライダーをドラッグしても動かせなくなる(かたまりを動かすときは、名前のあたりをつかむ)
        stopEvent: event => {
          const t = event.target as globalThis.Node | null;
          return !!t && ((!!input && input.contains(t)) || renameBtn.contains(t) || audio.contains(t));
        },
        ignoreMutation: () => true,
        destroy: () => { input = null; },
      };
    };
  },

  addCommands() {
    return {
      setNoteAudio: attrs => ({ commands }) => commands.insertContent({ type: this.name, attrs }),
    };
  },
});

/** 動画: 外部サービスのプレーヤーを埋め込む */
export const NoteVideo = Node.create({
  name: 'noteVideo',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return { src: { default: null, rendered: false } };
  },

  parseHTML() {
    return [{
      tag: 'div[data-note-video]',
      getAttrs: el => {
        const src = (el as HTMLElement).querySelector('iframe')?.getAttribute('src');
        return isSafeEmbedUrl(src) ? { src } : false;
      },
    }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const src = node.attrs.src as string | null;
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-note-video': '', class: 'note-video' }),
      ['iframe', {
        src: isSafeEmbedUrl(src) ? src : 'about:blank',
        allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
        allowfullscreen: 'true',
        loading: 'lazy',
        referrerpolicy: 'strict-origin-when-cross-origin',
        title: '動画',
      }],
    ];
  },

  addCommands() {
    return {
      setNoteVideo: attrs => ({ commands }) => commands.insertContent({ type: this.name, attrs }),
    };
  },
});
