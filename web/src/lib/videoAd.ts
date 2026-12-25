// Makes a 15 second upright video ad from a work's picture, on the phone itself. No paid service.
export interface AdInput {
  title: string;
  typeLabel: string;
  description: string;
  price: string;
  currency: string;
  coverUrl: string;
}

const W = 720;
const H = 1280;
const SECONDS = 15;
const SYMBOLS: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AUD: 'A$', CAD: 'C$' };

function loadPicture(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load the cover picture. Upload it with "Cover image".'));
    // The extra parameter avoids reusing a cached copy that was fetched without sharing permission.
    img.src = url + (url.includes('?') ? '&' : '?') + 'ad=1';
  });
}

// A few short lines from the description, skipping the title and genre lines.
export function adLines(title: string, description: string) {
  const name = title.split(':')[0].trim().toLowerCase();
  return description
    .split(/\n+|(?<=[.!?])\s+/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 15 && l.length <= 150 && !l.toLowerCase().startsWith(name) && !/^genre/i.test(l))
    .slice(0, 3);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function write(ctx: CanvasRenderingContext2D, text: string, y: number, size: number, color: string, alpha: number, weight = '600') {
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.font = `${weight} ${size}px Georgia, serif`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  const lines = wrap(ctx, text, W - 90).slice(0, 5);
  lines.forEach((l, i) => ctx.fillText(l, W / 2, y + i * size * 1.3, W - 60));
  ctx.globalAlpha = 1;
  return lines.length * size * 1.3;
}

// An original soft tune (A minor, F, C, G), so there is never a copyright claim.
function playTune(ac: AudioContext, out: AudioNode) {
  const chords = [[220, 261.63, 329.63], [174.61, 220, 261.63], [261.63, 329.63, 392], [196, 246.94, 293.66]];
  const note = (freq: number, at: number, length: number, level: number, type: OscillatorType) => {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + Math.min(0.4, length / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + length);
  };
  const bar = SECONDS / chords.length;
  chords.forEach((chord, i) => {
    const at = ac.currentTime + i * bar;
    chord.forEach((f) => note(f, at, bar + 0.3, 0.08, 'sine'));
    note(chord[0] / 2, at, bar, 0.12, 'triangle');
    [0, 1, 2, 1, 2, 1].forEach((n, step) => note(chord[n] * 2, at + (step * bar) / 6, 0.7, 0.07, 'triangle'));
  });
}

export async function makeVideoAd(input: AdInput, song?: File | null): Promise<Blob> {
  const mimeType = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4']
    .find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t));
  if (!mimeType) throw new Error('This phone cannot make MP4 video. Update "Android System WebView" in the Play Store.');

  const img = await loadPicture(input.coverUrl);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Blurred, darkened copy of the picture as the background (drawn once).
  const back = document.createElement('canvas');
  back.width = W;
  back.height = H;
  const bg = back.getContext('2d')!;
  const fill = Math.max(W / img.width, H / img.height) * 1.15;
  bg.filter = 'blur(28px) brightness(0.35)';
  bg.drawImage(img, (W - img.width * fill) / 2, (H - img.height * fill) / 2, img.width * fill, img.height * fill);

  const lines = adLines(input.title, input.description);
  const price = input.price ? `${SYMBOLS[input.currency] || input.currency + ' '}${input.price.replace(/\.00$/, '')}` : '';

  const draw = (t: number) => {
    ctx.drawImage(back, 0, 0);
    const fit = Math.min(520 / img.width, 700 / img.height) * (1 + 0.07 * (t / SECONDS));
    const w = img.width * fit;
    const h = img.height * fit;
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 40;
    ctx.drawImage(img, (W - w) / 2, 470 - h / 2, w, h);
    ctx.shadowBlur = 0;

    // Fades text in and out between two moments.
    const fade = (from: number, to: number) => Math.min((t - from) / 0.6, (to - t) / 0.4);
    if (t < 4) {
      write(ctx, `NEW ${input.typeLabel.toUpperCase()}`, 915, 30, '#fbbf24', fade(0.2, 4));
      write(ctx, input.title, 985, 50, '#ffffff', fade(0.4, 4), '700');
    } else if (t < 11) {
      const each = 7 / Math.max(1, lines.length);
      const i = Math.min(lines.length - 1, Math.floor((t - 4) / each));
      write(ctx, lines[i] || input.title, 940, 38, '#ffffff', fade(4 + i * each, 4 + (i + 1) * each), '500');
    } else {
      const a = (t - 11) / 0.6;
      const used = write(ctx, input.title, 915, 40, '#ffffff', a, '700');
      if (price) write(ctx, price, 965 + used, 70, '#fbbf24', a, '700');
      write(ctx, 'Get yours today • Link in description', 1190, 30, '#ffffff', a, '500');
    }
  };

  const ac = new AudioContext();
  const sound = ac.createMediaStreamDestination();
  const master = ac.createGain();
  master.connect(sound);
  let video: MediaStream | null = null;
  try {
    await ac.resume();
    let music: AudioBufferSourceNode | null = null;
    if (song) {
      music = ac.createBufferSource();
      try {
        music.buffer = await ac.decodeAudioData(await song.arrayBuffer());
      } catch {
        throw new Error('Could not read that song. Try an MP3 or M4A file.');
      }
      music.loop = true;
      music.connect(master);
    }
    draw(0);
    video = canvas.captureStream(30);
    const recorder = new MediaRecorder(new MediaStream([...video.getVideoTracks(), ...sound.stream.getAudioTracks()]), {
      mimeType, videoBitsPerSecond: 3_500_000, audioBitsPerSecond: 128_000,
    });
    const parts: Blob[] = [];
    recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };

    master.gain.setValueAtTime(1, ac.currentTime + SECONDS - 1.5);
    master.gain.linearRampToValueAtTime(0.0001, ac.currentTime + SECONDS);
    if (music) music.start(); else playTune(ac, master);
    recorder.start();

    const started = performance.now();
    await new Promise<void>((resolve, reject) => {
      const timer = setInterval(() => {
        const t = (performance.now() - started) / 1000;
        if (document.hidden) {
          clearInterval(timer);
          reject(new Error('Keep the app open while the video is being made.'));
        } else if (t >= SECONDS) {
          clearInterval(timer);
          resolve();
        } else draw(t);
      }, 33);
    });
    await new Promise<void>((resolve) => { recorder.onstop = () => resolve(); recorder.stop(); });
    return new Blob(parts, { type: 'video/mp4' });
  } finally {
    video?.getTracks().forEach((t) => t.stop());
    void ac.close();
  }
}
