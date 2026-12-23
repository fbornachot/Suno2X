import { DEFAULT_AMBIENCE, PALETTES, SCENES, type AmbienceSettings } from './settings';

const KEY = 'suno2x:ambience:v1';
const range = (id: string, label: string, min = 0, max = 180) => `
  <label class="field_component">
    <span class="field_label">${label} <output></output></span>
    <input id="${id}" type="range" class="field_range" min="${min}" max="${max}">
  </label>`;
const option = (value: string | number, label: string) => `<option value="${value}">${label}</option>`;

export function setupAmbienceControls(canvas: HTMLCanvasElement, changed: () => void) {
  const panel = document.getElementById('ambience-settings')!;
  const selector = document.querySelector<HTMLSelectElement>('#background-mode')!;
  document.getElementById('ambience-options')!.insertAdjacentHTML('beforeend', SCENES.map(([value, name]) => option(value, name)).join(''));
  panel.innerHTML = `
    <div class="field_row">
      <label class="field_component"><span class="field_label">Couleurs</span>
        <select id="ambience-color-mode" class="field_input">
          ${option('fixed', 'Fixe')}${option('evolving', 'Évolutif')}${option('musical', 'Musical')}${option('explosive', 'Explosif')}
        </select>
      </label>
      <label class="field_component"><span class="field_label">Palette</span>
        <select id="ambience-palette" class="field_input">${PALETTES.map(([name], index) => option(index, name)).join('')}</select>
      </label>
    </div>
    ${range('ambience-gain', 'Réactivité', 0, 200)}
    <div class="ambience-buttons">
      <button type="button" class="button is-secondary is-small" id="ambience-previous" aria-label="Variation précédente">←</button>
      <button type="button" class="button is-secondary is-small" id="ambience-vary">Varier</button>
    </div>
    <label class="toggle_component"><input type="checkbox" id="ambience-viz"><span class="toggle_switch"></span>Afficher le vumètre</label>
    <details>
      <summary>Réglages de la scène</summary>
      <div id="ambience-world">
        ${range('ambience-speed', 'Vitesse', 20, 200)}
        ${range('ambience-density', 'Particules', 0, 200)}
        ${range('ambience-glow', 'Lumière', 25, 200)}
      </div>
      <div id="ambience-photo">
        <div class="field_row">
          <label class="field_component"><span class="field_label">Matière</span>
            <select id="ambience-medium" class="field_input">${option(0,'Eau')}${option(1,'Verre')}${option(2,'Métal')}</select>
          </label>
          <label class="field_component"><span class="field_label">Profil</span>
            <select id="ambience-profile" class="field_input">${option('ambient','Ambient')}${option('pop','Pop')}${option('rock','Rock')}</select>
          </label>
        </div>
        <label class="field_component"><span class="field_label">Source des ondes</span>
          <select id="ambience-source" class="field_input">${option('fixed','Fixe')}${option('multiple','Multiple')}${option('moving','Mobile')}</select>
        </label>
        <p class="text-size-tiny">Touche l’aperçu pour placer la source des ondes.</p>
        <button type="button" class="button is-link" id="ambience-center">Recentrer la source</button>
        <div id="ambience-protection">
          <label class="field_component"><span class="field_label">Protection du sujet</span>
            <select id="ambience-shape" class="field_input">${option('none','Aucune')}${option('circle','Cercle')}${option('ellipse','Ellipse')}</select>
          </label>
          <div id="ambience-focus">
            <img id="ambience-thumbnail" alt="Zone protégée de l’illustration. Touche ou utilise les flèches." tabindex="0">
            <span aria-hidden="true"></span>
          </div>
          ${range('ambience-protect', 'Protection', 0, 100)}
          ${range('ambience-radius', 'Rayon', 8, 48)}
        </div>
        ${range('ambience-swell', 'Ondulation continue')}
        ${range('ambience-shock', 'Ondes de choc')}
        ${range('ambience-depth', 'Profondeur')}
        ${range('ambience-shine', 'Reflets colorés')}
        ${range('ambience-fine', 'Rides fines')}
      </div>
      <button type="button" class="button is-link" id="ambience-reset">Rétablir les réglages</button>
    </details>`;
  const byId = <T extends HTMLElement>(id: string) => document.getElementById('ambience-' + id) as T;
  let settings = structuredClone(DEFAULT_AMBIENCE);
  let thumbnailUrl = '';
  const ranges = {
    gain: 'gain', speed: 'speed', density: 'density', glow: 'glow', protection: 'protect',
    radius: 'radius', swell: 'swell', shock: 'shock', depth: 'depth', shine: 'shine', fine: 'fine',
  } as const;
  const selects = { colorMode: 'color-mode', palette: 'palette', profile: 'profile', source: 'source', shape: 'shape', medium: 'medium' } as const;
  const startsWith = <K extends object>(o: K) => Object.keys(o) as (keyof K)[];

  function restore() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (!saved) return;
      if ([...SCENES.map(scene => scene[0]), 'media'].includes(saved.mode)) selector.value = saved.mode;
      for (const key of startsWith(ranges)) {
        const input = byId<HTMLInputElement>(ranges[key]);
        const value = saved.settings?.[key];
        if (typeof value === 'number' && value * 100 >= Number(input.min) && value * 100 <= Number(input.max)) settings[key] = value;
      }
      for (const key of startsWith(selects)) {
        const value = saved.settings?.[key];
        const control = byId<HTMLSelectElement>(selects[key]);
        if (typeof value === typeof DEFAULT_AMBIENCE[key] &&
            Array.from(control.options).some(option => option.value === String(value))) {
          Object.assign(settings, { [key]: value });
        }
      }
      const variation = saved.settings?.variation;
      if (Number.isSafeInteger(variation) && variation >= 0 && variation < 10_000) settings.variation = variation;
      settings.showViz = saved.settings?.showViz === true;
      for (const key of ['focus', 'emitter'] as const) {
        const point = saved.settings?.[key];
        if (point && [point.x, point.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) settings[key] = point;
      }
    } catch { /* Stockage local indisponible. */ }
  }

  function refresh() {
    const scene = SCENES.find(([id]) => id === selector.value)?.[0];
    const resonance = scene === 'resonance';
    if (scene) settings.scene = scene;
    panel.hidden = !scene;
    byId('world').hidden = resonance;
    byId('photo').hidden = !resonance;
    byId('protection').hidden = !thumbnailUrl;
    canvas.classList.toggle('ambience-source', resonance);
    byId<HTMLButtonElement>('previous').disabled = settings.variation === 0;
    byId<HTMLInputElement>('viz').checked = settings.showViz;
    for (const key of startsWith(selects)) byId<HTMLSelectElement>(selects[key]).value = String(settings[key]);
    for (const key of startsWith(ranges)) {
      const input = byId<HTMLInputElement>(ranges[key]);
      input.value = String(Math.round(settings[key] * 100));
      input.labels?.[0]?.querySelector('output')?.replaceChildren(input.value + ' %');
    }
    const pin = byId('focus').querySelector('span')!;
    pin.style.left = settings.focus.x * 100 + '%';
    pin.style.top = (1 - settings.focus.y) * 100 + '%';
    for (const name of ['protect', 'radius']) byId<HTMLInputElement>(name).disabled = settings.shape === 'none';
  }

  function update() {
    refresh();
    try { localStorage.setItem(KEY, JSON.stringify({ mode: selector.value, settings })); } catch { /* Best effort. */ }
    changed();
  }

  selector.onchange = update;
  for (const key of startsWith(ranges)) {
    const input = byId<HTMLInputElement>(ranges[key]);
    input.oninput = () => {
      settings[key] = input.valueAsNumber / 100;
      input.labels?.[0]?.querySelector('output')?.replaceChildren(input.value + ' %');
      try { localStorage.setItem(KEY, JSON.stringify({ mode: selector.value, settings })); } catch { /* Best effort. */ }
      changed();
    };
  }
  for (const key of startsWith(selects)) {
    const select = byId<HTMLSelectElement>(selects[key]);
    select.onchange = () => {
      Object.assign(settings, { [key]: typeof DEFAULT_AMBIENCE[key] === 'number' ? Number(select.value) : select.value });
      update();
    };
  }
  byId('center').onclick = () => { settings.emitter = { x: .5, y: .5 }; update(); };
  byId('vary').onclick = () => { settings.variation = (settings.variation + 1) % 10_000; update(); };
  byId('previous').onclick = () => { settings.variation = Math.max(0, settings.variation - 1); update(); };
  byId('reset').onclick = () => { settings = structuredClone(DEFAULT_AMBIENCE); update(); };
  byId<HTMLInputElement>('viz').onchange = e => { settings.showViz = (e.target as HTMLInputElement).checked; update(); };

  function point(event: MouseEvent, element: HTMLElement) {
    const rect = element.getBoundingClientRect();
    const clamp = (x: number) => Math.min(1, Math.max(0, x));
    return { x: clamp((event.clientX - rect.left) / rect.width), y: clamp(1 - (event.clientY - rect.top) / rect.height) };
  }
  canvas.addEventListener('click', event => {
    if (selector.value === 'resonance') { settings.emitter = point(event, canvas); update(); }
  });
  const image = byId<HTMLImageElement>('thumbnail');
  image.onclick = event => { settings.focus = point(event, image); update(); };
  image.onkeydown = event => {
    const moves: Record<string, [number, number]> = { ArrowLeft: [-.025, 0], ArrowRight: [.025, 0], ArrowUp: [0, .025], ArrowDown: [0, -.025] };
    const delta = moves[event.key];
    if (!delta) return;
    event.preventDefault();
    settings.focus = { x: Math.min(1, Math.max(0, settings.focus.x + delta[0])), y: Math.min(1, Math.max(0, settings.focus.y + delta[1])) };
    update();
  };
  restore();
  refresh();
  return {
    active: () => selector.value !== 'media',
    current: () => selector.value === 'media' ? null : settings,
    snapshot: () => selector.value === 'media' ? null : structuredClone(settings),
    useMedia: () => { selector.value = 'media'; update(); },
    recommend(hasCover: boolean) {
      selector.value = hasCover ? 'resonance' : 'nebula';
      update();
    },
    setThumbnail(url: string) {
      if (thumbnailUrl === url) return;
      thumbnailUrl = url;
      if (url) image.src = url;
      else image.removeAttribute('src');
      refresh();
    },
  };
}

