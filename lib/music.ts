/**
 * NHẠC NỀN.
 *
 * Trình duyệt chặn tự phát âm thanh cho tới khi người dùng chạm / nhấn lần đầu, nên `start()` phải được
 * gọi ngay trong sự kiện chạm/nhấn đó.
 *   1. Ưu tiên file `public/music.mp3` — bài nhạc bạn tự chọn (bạn cần có quyền dùng bài đó công khai).
 *   2. Không có file → tự chơi giai điệu "Jingle Bells" (James Lord Pierpont, 1857 — đã thuộc phạm vi công
 *      cộng) bằng Web Audio: tiếng hộp nhạc + bass "bùm-chát" + chuông xe trượt tuyết, tổng hợp hoàn toàn
 *      bằng code, không cần file âm thanh.
 */

/**
 * Giây bắt đầu phát trong file `public/music.mp3` — đoạn "the lights on the strings go blink".
 * Đo bằng nhận dạng giọng hát + năng lượng dải giọng: giọng vào câu này ở ~2,2 s (chữ "on" ở 2,88 s,
 * ba chữ "blink" ở 3,7–4,7 s) → bắt đầu sớm 0,1 s cho khỏi mất âm đầu. Hết bài sẽ quay lại đúng đoạn này.
 * Thử nhanh không cần sửa code: thêm `?from=45` vào URL (45 = số giây).
 */
export const MUSIC_FROM_SECONDS = 2.1;
/** Thời gian tăng âm lúc bắt đầu (ngắn để câu hát đầu tiên nghe rõ ngay). */
const FADE_IN_SECONDS = 0.4;

type Note = [midi: number, beats: number];

// Điệp khúc "Jingle Bells" (Đô trưởng). Mỗi dòng 16 phách.
const LINE_A: Note[] = [[64, 1], [64, 1], [64, 2], [64, 1], [64, 1], [64, 2], [64, 1], [67, 1], [60, 1.5], [62, 0.5], [64, 4]];
const LINE_B: Note[] = [[65, 1], [65, 1], [65, 1.5], [65, 0.5], [65, 1], [64, 1], [64, 1], [64, 0.5], [64, 0.5], [64, 1], [62, 1], [62, 1], [64, 1], [62, 2], [67, 2]];
const LINE_D: Note[] = [[65, 1], [65, 1], [65, 1.5], [65, 0.5], [65, 1], [64, 1], [64, 1], [64, 0.5], [64, 0.5], [67, 1], [67, 1], [65, 1], [62, 1], [60, 4]];
const MELODY: Note[] = [...LINE_A, ...LINE_B, ...LINE_A, ...LINE_D];
/** hợp âm theo từng ô nhịp (4 phách): nốt gốc + nốt bậc 5 cho bass "bùm-chát" */
const BARS: Array<[number, number]> = [
  [48, 55], [48, 55], [48, 55], [48, 55],
  [53, 48], [48, 55], [50, 57], [55, 50],
  [48, 55], [48, 55], [48, 55], [48, 55],
  [53, 48], [48, 55], [55, 50], [48, 55],
];
const BPM = 132;
const LOOP_BEATS = 64 + 2; // nghỉ 2 phách giữa hai lần lặp

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

interface Event {
  beat: number;
  kind: 'bell' | 'bass' | 'sleigh';
  midi: number;
}

function buildScore(): Event[] {
  const ev: Event[] = [];
  let b = 0;
  for (const [m, d] of MELODY) {
    ev.push({ beat: b, kind: 'bell', midi: m + 12 }); // lên 1 quãng tám cho giống hộp nhạc
    b += d;
  }
  BARS.forEach(([root, fifth], i) => {
    ev.push({ beat: i * 4, kind: 'bass', midi: root });
    ev.push({ beat: i * 4 + 2, kind: 'bass', midi: fifth });
  });
  for (let q = 0; q < 64; q++) ev.push({ beat: q, kind: 'sleigh', midi: 0 });
  return ev.sort((a, c) => a.beat - c.beat);
}

export class BackgroundMusic {
  private audio: HTMLAudioElement | null = null;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private score = buildScore();
  private cursor = 0;
  private loopStart = 0;
  private playing = false;
  private fileMissing = false;
  private pending: Promise<boolean> | null = null;
  private disposed = false;

  constructor(
    private readonly url = '/music.mp3',
    private readonly volume = 0.5,
    /** giây bắt đầu phát (và quay lại khi hết bài) */
    private readonly from = MUSIC_FROM_SECONDS,
  ) {
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  /**
   * Thử phát nhạc. Trả về true nếu THẬT SỰ đang có tiếng.
   * Gọi được nhiều lần: lúc vừa mở trang (có thể bị trình duyệt chặn → false), rồi gọi lại
   * NGAY TRONG sự kiện chạm/nhấn của người dùng (khi đó trình duyệt cho phép).
   */
  start(): Promise<boolean> {
    if (this.disposed) return Promise.resolve(false);
    if (this.playing) return Promise.resolve(true);
    this.unlock(); // phải chạy đồng bộ trong cử chỉ người dùng (Safari iOS)
    if (!this.pending) this.pending = this.attempt().finally(() => (this.pending = null));
    return this.pending;
  }

  /** Tạo / đánh thức AudioContext. Ngoài cử chỉ người dùng nó sẽ ở trạng thái "suspended". */
  private unlock(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) this.ctx = new Ctx();
    }
    void this.ctx?.resume().catch(() => undefined);
  }

  private makeAudio(): HTMLAudioElement {
    const a = new Audio();
    const from = Math.max(0, this.from);
    // "#t=giây" (media fragment): trình duyệt bắt đầu phát ngay tại giây đó, không bị nghe đoạn đầu
    a.src = from > 0 ? `${this.url}#t=${from}` : this.url;
    a.preload = 'auto';
    a.volume = 0;
    // hết bài → quay lại đúng đoạn đã chọn (không quay về 0:00)
    a.addEventListener('ended', () => {
      a.currentTime = from;
      void a.play().catch(() => undefined);
    });
    return a;
  }

  private async attempt(): Promise<boolean> {
    // 1) file nhạc của bạn (public/music.mp3)
    if (!this.fileMissing) {
      const a = this.audio ?? (this.audio = this.makeAudio());
      try {
        await a.play(); // gọi đồng bộ ngay trong cử chỉ người dùng
        if (this.disposed) {
          a.pause();
          return false;
        }
        this.playing = true;
        const t0 = performance.now();
        const fade = () => {
          const k = Math.min(1, (performance.now() - t0) / (FADE_IN_SECONDS * 1000));
          a.volume = this.volume * k;
          if (k < 1 && !this.disposed) requestAnimationFrame(fade);
        };
        fade();
        return true;
      } catch (e) {
        if ((e as DOMException).name === 'NotAllowedError') return false; // bị chặn → chờ người dùng chạm
        this.fileMissing = true; // không có file → dùng nhạc tổng hợp
        this.audio = null;
      }
    }
    // 2) không có file → tự chơi Jingle Bells bằng Web Audio
    const ctx = this.ctx;
    if (!ctx) return false;
    if (ctx.state !== 'running') {
      await Promise.race([ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 400))]);
    }
    if (ctx.state !== 'running' || this.disposed) return false;
    this.startSynth();
    this.playing = true;
    return true;
  }

  private startSynth(): void {
    const ctx = this.ctx;
    if (!ctx || this.disposed) return;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0, ctx.currentTime);
    master.gain.linearRampToValueAtTime(this.volume * 0.55, ctx.currentTime + 2.5);
    // tiếng vọng nhẹ cho lung linh: delay có phản hồi
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.27;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.28;
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    master.connect(ctx.destination);
    master.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(ctx.destination);
    this.master = master;

    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;

    this.loopStart = ctx.currentTime + 0.1;
    this.cursor = 0;
    // bộ hẹn giờ "nhìn trước": cứ 25 ms xếp lịch các nốt sẽ vang trong 0.25 s tới
    this.timer = setInterval(() => this.schedule(), 25);
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const spb = 60 / BPM;
    const horizon = ctx.currentTime + 0.25;
    for (;;) {
      if (this.cursor >= this.score.length) {
        this.cursor = 0;
        this.loopStart += LOOP_BEATS * spb;
      }
      const e = this.score[this.cursor];
      const t = this.loopStart + e.beat * spb;
      if (t > horizon) break;
      if (t >= ctx.currentTime - 0.05) this.play(e, Math.max(t, ctx.currentTime));
      this.cursor++;
    }
  }

  private play(e: Event, t: number): void {
    const ctx = this.ctx!;
    const out = this.master!;
    if (e.kind === 'sleigh') {
      // chuông xe trượt tuyết: tiếng ồn trắng lọc cao, tắt rất nhanh
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.playbackRate.value = 0.9 + Math.random() * 0.2;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 6500;
      const g = ctx.createGain();
      const accent = e.beat % 2 === 0 ? 0.05 : 0.03;
      g.gain.setValueAtTime(accent, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      src.connect(hp).connect(g).connect(out);
      src.start(t, Math.random() * 0.5, 0.15);
      return;
    }
    const f = hz(e.midi);
    const bell = e.kind === 'bell';
    const dur = bell ? 1.4 : 0.55;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(bell ? 0.22 : 0.16, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    env.connect(out);
    // hộp nhạc: âm cơ bản + bội âm 2 và 3 (bội âm cao tắt nhanh hơn)
    const partials: Array<[number, number, OscillatorType]> = bell
      ? [
          [1, 1, 'sine'],
          [2, 0.35, 'sine'],
          [3, 0.12, 'triangle'],
        ]
      : [[1, 1, 'triangle']];
    for (const [mul, amp, type] of partials) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f * mul;
      const g = ctx.createGain();
      g.gain.setValueAtTime(amp, t);
      if (mul > 1) g.gain.exponentialRampToValueAtTime(0.0001, t + dur / mul);
      o.connect(g).connect(env);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }

  private onVisibility = () => {
    // chuyển tab → tạm dừng nhạc; quay lại → phát tiếp
    if (document.hidden) {
      this.audio?.pause();
      void this.ctx?.suspend();
    } else if (this.playing && !this.disposed) {
      void this.audio?.play().catch(() => undefined);
      void this.ctx?.resume();
    }
  };

  dispose(): void {
    this.disposed = true;
    document.removeEventListener('visibilitychange', this.onVisibility);
    if (this.timer) clearInterval(this.timer);
    this.audio?.pause();
    this.audio = null;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }
}
