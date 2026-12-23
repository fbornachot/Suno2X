import { BlobSource, CanvasSink, Input, MP4 } from 'mediabunny';

type Frame = HTMLCanvasElement | OffscreenCanvas;

export interface BackgroundVideo {
  file: File;
  start: number;
  duration: number;
  width: number;
  height: number;
  poster: Frame;
}

export function loopTimestamp(elapsed: number, speed: number, start: number, duration: number) {
  const offset = (Math.max(0, elapsed) * speed) % duration;
  // Keep an exact loop boundary on the first frame despite floating-point rounding.
  return start + (Math.min(offset, duration - offset) < 1e-8 ? 0 : offset);
}

function openInput(file: File) {
  return new Input({ source: new BlobSource(file), formats: [MP4] });
}

function sinkSize(width: number, height: number, maxEdge: number) {
  const edge = Math.min(maxEdge, Math.max(width, height));
  return width >= height ? { width: edge } : { height: edge };
}

export async function inspectBackgroundVideo(file: File): Promise<BackgroundVideo> {
  const input = openInput(file);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('Ce MP4 ne contient pas de piste vidéo.');
    if (!(await track.canDecode())) {
      throw new Error('Ce navigateur ne peut pas décoder cette vidéo. Essaie un MP4 H.264.');
    }
    const [first, end, width, height] = await Promise.all([
      track.getFirstTimestamp(), track.computeDuration(), track.getDisplayWidth(), track.getDisplayHeight(),
    ]);
    const start = Math.max(0, first);
    if (!Number.isFinite(end) || end <= start || !width || !height) {
      throw new Error('La piste vidéo est vide ou illisible.');
    }
    const frame = await new CanvasSink(track, sinkSize(width, height, 720)).getCanvas(start);
    if (!frame) throw new Error('Impossible de lire la première image du MP4.');
    return { file, start, duration: end - start, width, height, poster: frame.canvas };
  } finally {
    input.dispose();
  }
}

/** Reuses three canvases and decodes sequentially until a loop or a seek. */
export function createBackgroundReader(source: BackgroundVideo, maxEdge: number) {
  const input = openInput(source.file);
  const sink = input.getPrimaryVideoTrack().then(track => {
    if (!track) throw new Error('La piste vidéo est introuvable.');
    return new CanvasSink(track, { ...sinkSize(source.width, source.height, maxEdge), poolSize: 3 });
  });
  type Sample = NonNullable<Awaited<ReturnType<CanvasSink['getCanvas']>>>;
  let iterator: ReturnType<CanvasSink['canvases']> | undefined;
  let frame: Sample | undefined;
  let next: Sample | undefined;
  let finished = false;
  let closed = false;
  let previousTime = -Infinity;

  return {
    async frameAt(time: number, seekThreshold = Infinity): Promise<Frame> {
      const decoder = await sink;
      if (!iterator || time < previousTime - 1e-8 || time - previousTime > seekThreshold) {
        await iterator?.return();
        iterator = decoder.canvases(time, source.start + source.duration);
        frame = next = undefined;
        finished = false;
      }
      previousTime = time;
      while (!finished && (!next || next.timestamp <= time + 1e-8)) {
        if (next) frame = next;
        const result = await iterator.next();
        finished = !!result.done;
        next = result.done ? undefined : result.value;
      }
      const selected = frame ?? next;
      if (!selected) {
        // A seek into the final frame can exhaust the iterator without yielding a sample.
        const last = await decoder.getCanvas(time);
        if (!last) throw new Error('Impossible de décoder une image du fond vidéo.');
        frame = last;
        return last.canvas;
      }
      return selected.canvas;
    },
    close() {
      if (closed) return;
      closed = true;
      input.dispose();
      void iterator?.return().catch(() => {});
    },
  };
}
