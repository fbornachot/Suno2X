import type { StudioSettings } from './hook';

interface Options {
  state: { studio: StudioSettings; audioKey: string; clipStart: number; clipEnd: number; artist: string; exporting: boolean };
  audio: HTMLAudioElement;
  canvas: HTMLCanvasElement;
  invalidate: () => void;
  sizeCanvas: () => void;
  applyClip: (start: number, end: number) => void;
  updateClipBand: () => void;
  stopWorker: () => void;
}
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const time = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const range = (key: string, label: string, min: number, max: number) => `<label class="field_component"><span class="field_label">${label}<output id="${key}-out"></output></span><input class="field_range" data-studio="${key}" id="${key}" type="range" min="${min}" max="${max}" /></label>`;

export function setupStudio(o: Options) {
  const sidebar = document.querySelector<HTMLElement>('.app_sidebar')!;
  const imagePanel = $('step-image').closest('section')!;
  const stylePanel = $('step-style').closest('section')!;
  const exportPanel = $('step-export').closest('section')!;
  const clipPanel = document.createElement('section');
  clipPanel.className = 'panel_component';
  clipPanel.setAttribute('aria-labelledby', 'step-clip');
  clipPanel.innerHTML = '<h2 class="panel_title" id="step-clip"><span class="panel_step">2</span>Extrait</h2><p class="text-size-small text-color-muted">Choisis le passage avant de caler les paroles.</p>';
  const clipRow = $('clip-start').closest('.field_row')!;
  clipPanel.append(clipRow, $('premium-input').closest('.toggle_group')!, $('clip-notice'));
  clipPanel.insertAdjacentHTML('beforeend', '<button type="button" class="button is-secondary is-small" id="clip-apply">Appliquer Début / Fin</button><div class="button_row" aria-label="Durée de l’extrait"><button class="button is-secondary is-small" data-length="15">15 s</button><button class="button is-secondary is-small" data-length="30">30 s</button><button class="button is-secondary is-small" data-length="60">60 s</button><span class="text-size-tiny text-color-muted">Durée libre : règle Début / Fin</span></div><label class="field_component"><span class="field_label">Fin de vidéo</span><select class="field_input" data-studio="ending" id="ending"><option value="fade">Fondu de sortie</option><option value="loop">Boucle · sans fondu</option></select></label><p class="text-size-tiny text-color-muted">Pour une boucle fluide, choisis deux points compatibles musicalement.</p>');
  $('step-audio').closest('section')!.after(clipPanel);
  stylePanel.before(imagePanel);
  $('step-image').innerHTML = '<span class="panel_step">4</span>Pochette & composition';
  $('step-style').innerHTML = 'Visualiseur & couleurs';
  $('classic-visual-settings').insertAdjacentHTML('beforeend', `<details><summary>Recadrer le visuel</summary>${range('focalX', 'Point focal horizontal', 0, 100)}${range('focalY', 'Point focal vertical', 0, 100)}</details>`);
  $('step-lyrics').closest('section')!.insertAdjacentHTML('beforeend', `<details><summary>Placement des paroles</summary>${range('lyricSize', 'Taille (%)', 60, 150)}${range('lyricY', 'Position verticale (%)', 20, 80)}</details>`);
  const hook = document.createElement('section');
  hook.className = 'panel_component hook_panel';
  hook.setAttribute('aria-labelledby', 'step-hook');
  hook.innerHTML = `<h2 class="panel_title" id="step-hook">Visual hook <span class="studio_badge">Sans le son</span></h2>
    <p class="text-size-small text-color-muted">Une accroche propre à ce morceau, visible dès la première image. Elle s’efface après 2,6 s pour laisser place aux paroles.</p>
    <label class="field_component"><span class="field_label">Accroche en anglais · 1 à 4 mots conseillés</span><input class="field_input hook_input" id="hookText" data-studio="hookText" maxlength="80" placeholder="e.g. PASS IT ON" autocomplete="off" /></label>
    <p class="text-size-tiny text-color-muted" id="hook-help">Laisse vide pour désactiver. Les paroles restent intactes.</p>
    <div class="field_row"><label class="field_component"><span class="field_label">Mouvement</span><select class="field_input" data-studio="hookEffect" id="hookEffect"><option value="pass">Pass · lumière traversante</option><option value="pulse">Pulse · expansion</option><option value="echo">Echo · dédoublement</option></select></label><label class="field_component"><span class="field_label">Contraste</span><select class="field_input" data-studio="hookContrast" id="hookContrast"><option value="outline">Contour sombre</option><option value="plate">Fond sombre</option></select></label></div>
    ${range('hookSize', 'Taille (%)', 60, 150)}${range('hookY', 'Position verticale (%)', 20, 80)}
    <label class="toggle_component"><input type="checkbox" data-studio="hookRepeat" id="hookRepeat" /><span class="toggle_switch"></span>Rappeler sur les accents d’énergie</label>
    <p class="text-size-tiny text-color-muted">Couleurs de la palette ci-dessous, extraite de la pochette en mode AUTO. Les rappels sont espacés et ne remplacent pas une détection des temps musicaux.</p>
    <button type="button" class="button is-secondary" id="hook-replay">Voir les premières secondes</button>`;
  stylePanel.before(hook);
  const nav = document.createElement('nav');
  nav.className = 'studio_nav';
  nav.setAttribute('aria-label', 'Étapes de création');
  for (const [id, text] of [['audio', '1 Morceau'], ['clip', '2 Extrait'], ['lyrics', '3 Paroles'], ['image', '4 Style'], ['export', '5 Export']]) {
    const a = document.createElement('a'); a.href = `#step-${id}`; a.textContent = text; nav.append(a);
  }
  document.querySelector('.app_layout')!.before(nav);
  const sticky = document.querySelector<HTMLElement>('.preview_sticky')!;
  sticky.insertAdjacentHTML('afterbegin', `<div class="studio_tabs" role="group" aria-label="Vue de l’aperçu"><button class="button is-secondary is-small" id="view-edit" aria-pressed="true">Édition</button><button class="button is-secondary is-small" id="view-feed" aria-pressed="false">Fil X · muet</button><button class="button is-secondary is-small" id="view-export" aria-pressed="false" disabled>MP4 exporté</button></div><p id="stale-output" class="notice_component text-size-small" role="status" hidden>À régénérer · les réglages ont changé depuis cet export.</p>`);
  const stage = $('preview-stage');
  const video = $<HTMLVideoElement>('export-video');
  video.hidden = true;
  stage.append(video);
  stage.insertAdjacentHTML('beforeend', `<article class="feed_card" id="feed-card" hidden><div class="feed_identity"><span class="feed_avatar">♪</span><div><strong id="feed-artist">Ton artiste</strong><span class="text-size-tiny text-color-muted"> · Aperçu du post</span></div></div><p id="feed-copy" class="feed_copy"></p><div class="feed_media"><canvas id="feed-canvas" aria-label="Vidéo à l’échelle d’un fil mobile"></canvas><span class="feed_muted">Son coupé</span></div></article>`);
  const post = document.createElement('div'); post.id = 'post-editor'; post.hidden = true;
  post.innerHTML = `<label class="field_component"><span class="field_label">Texte du post · complément de la vidéo</span><textarea id="post-text" rows="3" class="field_input" placeholder="Écris la première phrase qui donnera envie de regarder…"></textarea></label><p class="text-size-tiny text-color-muted">Simulation indicative : la coupure du texte dépend de X, de l’écran et du compte. Rien n’est publié.</p>`;
  stage.after(post);
  const transport = document.querySelector<HTMLElement>('.transport_component')!;
  transport.insertAdjacentHTML('beforebegin', `<div class="studio_transport"><label>Lecture <select class="field_input" id="preview-mode"><option value="clip">Extrait</option><option value="full">Morceau entier</option></select></label><label><input id="loop-clip" type="checkbox" checked /> En boucle</label><button class="button is-secondary is-small" id="first-frame">Première image</button></div><p id="clip-summary" class="text-size-tiny text-color-muted"></p>`);
  let view = 'edit';
  let stale = false;
  let savedMute = false;
  function showView(next: string) {
    if (view !== 'feed' && next === 'feed') savedMute = o.audio.muted;
    view = next;
    o.audio.muted = next === 'feed' ? true : savedMute;
    if (next === 'export') o.audio.pause(); else video.pause();
    o.canvas.hidden = next !== 'edit';
    video.hidden = next !== 'export';
    $('feed-card').hidden = next !== 'feed'; post.hidden = next !== 'feed';
    stage.classList.toggle('is-feed', next === 'feed');
    $('export-result').hidden = next !== 'export' || !video.src;
    transport.hidden = next === 'export';
    document.querySelector<HTMLElement>('.studio_transport')!.hidden = next === 'export';
    $('clip-summary').hidden = next === 'export';
    $('preview-empty').hidden = !!o.audio.src || next !== 'edit';
    for (const name of ['edit', 'feed', 'export']) $(`view-${name}`).setAttribute('aria-pressed', String(next === name));
    o.sizeCanvas(); o.invalidate();
  }
  for (const name of ['edit', 'feed', 'export']) $(`view-${name}`).addEventListener('click', () => showView(name));
  function markChanged() { if (video.src) { stale = true; $('stale-output').hidden = false; } }
  sidebar.addEventListener('input', markChanged);
  sidebar.addEventListener('change', markChanged);
  sidebar.addEventListener('click', e => { if ((e.target as HTMLElement).closest('[role=radio],#palette-group button,[data-offset],[data-length],#clip-here-btn,#tap-btn,#tap-undo-btn')) markChanged(); });
  function refresh() {
    document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-studio]').forEach(el => {
      const key = el.dataset.studio as keyof StudioSettings;
      const value = o.state.studio[key];
      if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = !!value; else el.value = String(value);
      const out = $(`${key}-out`); if (out) out.textContent = String(value);
    });
    try { $<HTMLTextAreaElement>('post-text').value = localStorage.getItem(`suno2x:post:${o.state.audioKey}`) || ''; } catch { /* optional */ }
    refreshPost(); markChanged();
  }
  document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-studio]').forEach(el => el.addEventListener('input', () => {
    const key = el.dataset.studio as keyof StudioSettings;
    const value = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el instanceof HTMLInputElement && el.type === 'range' ? Number(el.value) : el.value;
    (o.state.studio as unknown as Record<string, unknown>)[key] = value;
    const out = $(`${key}-out`); if (out) out.textContent = String(value);
    const words = o.state.studio.hookText.trim().split(/\s+/).filter(Boolean).length;
    $('hook-help').textContent = words > 4 ? `${words} mots : une accroche plus courte restera plus lisible dans le fil.` : 'Laisse vide pour désactiver. Les paroles restent intactes.';
    try { localStorage.setItem(`suno2x:studio:${o.state.audioKey}`, JSON.stringify(o.state.studio)); } catch { /* optional */ }
    o.invalidate();
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-length]').forEach(b => b.addEventListener('click', () => o.applyClip(o.state.clipStart, o.state.clipStart + Number(b.dataset.length))));
  $('preview-mode').addEventListener('change', () => { o.audio.currentTime = o.state.clipStart; o.updateClipBand(); o.invalidate(); });
  $('hook-replay').addEventListener('click', () => { showView('edit'); o.audio.currentTime = o.state.clipStart; if (o.audio.src) void o.audio.play(); });
  $('first-frame').addEventListener('click', () => { o.audio.pause(); o.audio.currentTime = o.state.clipStart; o.invalidate(); });
  function refreshPost() {
    $('feed-copy').textContent = $<HTMLTextAreaElement>('post-text').value || 'Ton texte de post apparaîtra ici, au-dessus de la vidéo.';
    $('feed-artist').textContent = o.state.artist || 'Ton artiste';
  }
  $('post-text').addEventListener('input', () => { refreshPost(); try { localStorage.setItem(`suno2x:post:${o.state.audioKey}`, $<HTMLTextAreaElement>('post-text').value); } catch { /* optional */ } });
  for (const id of ['export-status', 'auto-status', 'audio-meta', 'sync-status']) $(id).setAttribute('aria-live', 'polite');
  document.addEventListener('keydown', e => {
    const target = (e.target as HTMLElement).closest<HTMLButtonElement>('[role="radio"]');
    if (!target || !['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const radios = [...target.parentElement!.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const index = (radios.indexOf(target) + (['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : -1) + radios.length) % radios.length;
    e.preventDefault(); radios[index].focus(); radios[index].click();
  });
  refresh();
  return {
    refresh, markChanged,
    clipMode: () => $<HTMLSelectElement>('preview-mode').value === 'clip',
    loopClip: () => $<HTMLInputElement>('loop-clip').checked,
    refreshClip: () => { $('clip-summary').textContent = `Extrait ${time(o.state.clipStart)} → ${time(o.state.clipEnd)} · durée ${time(o.state.clipEnd - o.state.clipStart)}`; markChanged(); },
    drawFeed: (source: HTMLCanvasElement) => {
      if (view !== 'feed') return;
      const c = $<HTMLCanvasElement>('feed-canvas');
      if (c.width !== source.width || c.height !== source.height) { c.width = source.width; c.height = source.height; }
      c.getContext('2d')!.drawImage(source, 0, 0); refreshPost();
    },
    exported: () => { stale = false; $('stale-output').hidden = true; $<HTMLButtonElement>('view-export').disabled = false; showView('export'); },
    setBusy: (busy: boolean) => {
      sidebar.inert = busy;
      sidebar.classList.toggle('is-busy', busy);
      if (busy) o.stopWorker();
      if (!busy && stale) $('stale-output').hidden = false;
    },
  };
}
