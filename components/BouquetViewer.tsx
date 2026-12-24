'use client';

import { useEffect, useRef, useState } from 'react';
import { BouquetScene, type Quality, type SceneStats } from '@/lib/bouquet/scene';
import { BackgroundMusic } from '@/lib/music';
import styles from './BouquetViewer.module.css';

/**
 * Các sự kiện trình duyệt coi là "người dùng đã tương tác" (được phép phát âm thanh).
 * Trên màn hình cảm ứng, lúc nhấn xuống chưa tính — phải là lúc nhấc tay (pointerup / touchend).
 */
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;

/**
 * Chọn mật độ hạt theo thiết bị, ƯU TIÊN NÉT: máy tính dùng mức Cao (~1,4 triệu hạt);
 * điện thoại dùng mức Vừa (~0,8 triệu — màn nhỏ đã đủ dày, tránh tốn bộ nhớ khiến tab bị đóng).
 * Cả hai đều render đủ độ phân giải gốc của màn hình (xem MAX_PIXEL_RATIO trong scene.ts).
 */
function pickQuality(params: URLSearchParams): Quality {
  const q = params.get('q');
  if (q === 'low' || q === 'medium' || q === 'high') return q;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const small = Math.min(window.innerWidth, window.innerHeight) < 720;
  return coarse || small ? 'medium' : 'high';
}

function GiftIcon({ size }: { size: number }) {
  return (
    <svg className={styles.gift} viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <path d="M12 8C10.2 4.4 6.4 4.2 6.6 6.4 6.8 8 10 8 12 8Z" fill="#ffb9d6" stroke="#fff" strokeWidth="1.3" />
      <path d="M12 8c1.8-3.6 5.6-3.8 5.4-1.6C17.2 8 14 8 12 8Z" fill="#ffb9d6" stroke="#fff" strokeWidth="1.3" />
      <rect x="3" y="8" width="18" height="4.2" rx="1.2" fill="#ff8fbf" stroke="#fff" strokeWidth="1.3" />
      <rect x="4.6" y="12.2" width="14.8" height="8.8" rx="1.2" fill="#f7a8cb" stroke="#fff" strokeWidth="1.3" />
      <path d="M12 8v13" stroke="#fff" strokeWidth="2" />
    </svg>
  );
}

/** Chữ nhảy tung tăng: mỗi ký tự nảy lệch nhịp nhau. */
function HopText({ text }: { text: string }) {
  return (
    <>
      {Array.from(text.normalize('NFC')).map((ch, i) => (
        <span key={i} className={styles.hop} style={{ animationDelay: `${i * 0.11}s` }}>
          {ch === ' ' ? '\u00a0' : ch}
        </span>
      ))}
    </>
  );
}

/**
 * Giao diện: bó hoa + nhạc nền + MỘT nút "Ú òa" (hiện khi bó hoa lắp ráp xong).
 *
 * Nhạc: vừa mở trang là thử phát ngay. Nếu trình duyệt chặn tự phát tiếng (thường gặp trên điện thoại khi
 * người xem chưa chạm vào trang lần nào) thì hiện màn "Mở quà đi hihi 😊": chạm một cái là nhạc và hiệu ứng
 * bó hoa bắt đầu CÙNG LÚC, nên người xem nghe nhạc ngay từ giây đầu tiên.
 *
 * Tham số URL (chỉ dùng khi kiểm thử):
 *   ?q=low|medium|high  ?bg=studio  ?t=8  ?freeze  ?rotate=1  ?photo=1  ?hud=1  ?debug  ?from=45  ?gate=0
 */
export default function BouquetViewer() {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<BouquetScene | null>(null);
  const musicRef = useRef<BackgroundMusic | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** wait = đang chuẩn bị, tap = cần chạm để mở quà (trình duyệt chặn tự phát tiếng), open = đang chạy */
  const [gate, setGate] = useState<'wait' | 'tap' | 'open'>('wait');
  const [hint, setHint] = useState(() => !new URLSearchParams(window.location.search).has('freeze'));
  /** số lần xem lại — để hiện lại dòng gợi ý và đếm giờ ẩn từ đầu */
  const [replays, setReplays] = useState(0);
  const [assembled, setAssembled] = useState(false);
  const [photoOn, setPhotoOn] = useState(false);
  const [stats, setStats] = useState<SceneStats | null>(null);
  const [showHud] = useState(() => new URLSearchParams(window.location.search).get('hud') === '1');

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const params = new URLSearchParams(window.location.search);
    const testMode = params.has('freeze') || params.has('t') || params.get('gate') === '0';
    let scene: BouquetScene;
    try {
      scene = new BouquetScene(host, {
        onStats: params.get('hud') === '1' ? setStats : undefined,
        startTime: Number(params.get('t')) || 0,
        freeze: params.has('freeze'),
        backdrop: params.get('bg') === 'studio' ? 'studio' : 'night',
        autoRotate: params.get('rotate') === '1',
        holdStart: !testMode,
        onAssembled: () => {
          setAssembled(scene.hasPortrait);
          if (scene.hasPortrait && params.get('photo') === '1') scene.setPortraitVisible(true);
        },
        onPortrait: setPhotoOn,
        // xem lại từ đầu → ẩn nút "Ú òa", nút sẽ hiện lại khi bó hoa dựng xong (onAssembled)
        onReplay: () => {
          setAssembled(false);
          setHint(true);
          setReplays((n) => n + 1);
        },
      });
    } catch (e) {
      console.error(e);
      setError('Thiết bị hoặc trình duyệt này không hỗ trợ WebGL2.');
      return;
    }
    sceneRef.current = scene;
    if (params.has('debug')) (window as unknown as { bouquet?: BouquetScene }).bouquet = scene;

    const from = Number(params.get('from'));
    const music = new BackgroundMusic('/music.mp3', 0.5, Number.isFinite(from) && from > 0 ? from : undefined);
    musicRef.current = music;
    // mọi lần chạm / nhấn sau này cũng thử bật lại nhạc (nếu lúc đầu bị chặn)
    const onGesture = () => void music.start();
    for (const g of GESTURES) window.addEventListener(g, onGesture, { capture: true, passive: true });

    let alive = true;
    let built = false;
    let musicOk: boolean | null = testMode ? false : null;
    // bó hoa dựng xong + biết nhạc phát được hay không → chạy luôn, hoặc hiện màn "Mở quà đi hihi 😊"
    const decide = () => {
      if (!alive || !built || musicOk === null) return;
      if (testMode || musicOk) {
        scene.begin();
        setGate('open');
      } else {
        setGate('tap');
      }
    };
    scene.build(pickQuality(params)).then(
      () => {
        if (!alive) return;
        built = true;
        setBusy(false);
        decide();
      },
      (e: unknown) => {
        console.error(e);
        if (alive) setError('Không dựng được bó hoa.');
      },
    );
    if (!testMode) {
      // thử phát nhạc NGAY khi mở trang
      void music.start().then((ok) => {
        musicOk = ok;
        decide();
      });
    }
    return () => {
      alive = false;
      for (const g of GESTURES) window.removeEventListener(g, onGesture, { capture: true });
      music.dispose();
      musicRef.current = null;
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (gate !== 'open') return;
    const id = setTimeout(() => setHint(false), 6000);
    return () => clearTimeout(id);
  }, [gate, replays]);

  /** Mở quà: nhạc (được phép vì đang trong cử chỉ người dùng) + hiệu ứng cùng bắt đầu. */
  const openGift = () => {
    void musicRef.current?.start();
    sceneRef.current?.begin();
    setGate('open');
  };

  const canShowPhoto = assembled && !busy && !error;

  return (
    <div className={styles.root}>
      <div ref={hostRef} className={styles.canvas} onPointerDown={() => setHint(false)} />

      {showHud && stats && (
        <div className={styles.hud} aria-hidden>
          <div className={styles.gpu}>{stats.gpu}</div>
          <div className={styles.points}>{stats.points.toLocaleString('vi-VN')} hạt</div>
          <div className={styles.fps}>
            <b>{Math.round(stats.fps)}</b> FPS
          </div>
        </div>
      )}

      {error && (
        <div className={styles.error} role="alert">
          {error}
        </div>
      )}
      {gate === 'open' && !error && (
        <div className={styles.hint} data-show={hint} aria-hidden>
          Kéo để xoay · Cuộn hoặc chụm để phóng to · Nhấp đúp để xem lại
        </div>
      )}

      {gate === 'tap' && !error && (
        <button type="button" className={styles.gate} onClick={openGift} aria-label="Mở quà đi hihi">
          <GiftIcon size={76} />
          <span className={styles.gateText} aria-hidden>
            <HopText text="Mở quà đi hihi 😊" />
          </span>
        </button>
      )}

      <button
        type="button"
        className={styles.photoButton}
        data-show={canShowPhoto}
        data-on={photoOn}
        aria-pressed={photoOn}
        aria-label={photoOn ? 'Bó hoa — quay lại bó hoa' : 'Ú òa — xem ảnh'}
        tabIndex={canShowPhoto ? 0 : -1}
        onClick={() => sceneRef.current?.setPortraitVisible(!photoOn)}
      >
        {photoOn ? (
          <span className={styles.label}>Bó hoa</span>
        ) : (
          // hộp quà lắc lư + mỗi chữ cái nhảy lệch nhịp nhau → "nhảy tung tăng" để người xem chú ý
          <span className={styles.label} aria-hidden>
            <GiftIcon size={22} />
            <HopText text="Ú òa" />
          </span>
        )}
      </button>
    </div>
  );
}
