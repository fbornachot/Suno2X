export const SCENES = [
  ['resonance', 'Liquid Resonance V2'],
  ['nebula', 'Plasma Nebula'],
  ['storm', 'Plasma Storm'],
  ['stardust', 'Liquid Stardust'],
  ['vortex', 'Liquid Vortex'],
] as const;

export const PALETTES = [
  ['Ion', '#19dcff', '#6060ff', '#ff398f'],
  ['Solaire', '#ff4727', '#ff8420', '#ffdd75'],
  ['Boréale', '#65ffd7', '#00baad', '#706aff'],
  ['Iris', '#ad51ff', '#ed267f', '#ffb254'],
  ['Opale', '#8ac4ff', '#c6d9fc', '#dbfaff'],
] as const;

export type Scene = typeof SCENES[number][0];
export type ColorMode = 'fixed' | 'evolving' | 'musical' | 'explosive';

export interface AmbienceSettings {
  scene: Scene;
  colorMode: ColorMode;
  palette: number;
  variation: number;
  gain: number;
  speed: number;
  density: number;
  glow: number;
  showViz: boolean;
  profile: 'ambient' | 'pop' | 'rock';
  focus: { x: number; y: number };
  emitter: { x: number; y: number };
  medium: number;
  source: 'fixed' | 'multiple' | 'moving';
  shape: 'none' | 'circle' | 'ellipse';
  radius: number;
  protection: number;
  swell: number;
  shock: number;
  depth: number;
  shine: number;
  fine: number;
}

export const DEFAULT_AMBIENCE: AmbienceSettings = {
  scene: 'nebula', colorMode: 'musical', palette: 0, variation: 0, gain: 1,
  speed: 1, density: 1, glow: 1, showViz: false, profile: 'pop',
  focus: { x: .5, y: .5 }, emitter: { x: .5, y: .5 },
  medium: 1, source: 'fixed', shape: 'ellipse', radius: .23, protection: .9,
  swell: 1, shock: 1, depth: 1, shine: 1, fine: 1,
};

