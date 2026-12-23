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

/**
 * Giao diện tối giản: bó hoa + MỘT nút "Xem ảnh" (hiện khi bó hoa lắp ráp xong).
 * Kéo để xoay, cuộn/chụm để phóng to, nhấp đúp để xem lại hiệu ứng lắp ráp.
 *
 * Tham số URL (chỉ dùng khi kiểm thử):
 *   ?q=low|medium|high  ?bg=studio  ?t=8  ?freeze  ?rotate=1  ?photo=1  ?hud=1  ?debug
 */
export default function BouquetViewer() {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<BouquetScene | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState(() => !new URLSearchParams(window.location.search).has('freeze'));
  const [assembled, setAssembled] = useState(false);
  const [photoOn, setPhotoOn] = useState(false);
  const [stats, setStats] = useState<SceneStats | null>(null);
  const [showHud] = useState(() => new URLSearchParams(window.location.search).get('hud') === '1');

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const params = new URLSearchParams(window.location.search);
    let scene: BouquetScene;
    try {
      scene = new BouquetScene(host, {
        onStats: params.get('hud') === '1' ? setStats : undefined,
        startTime: Number(params.get('t')) || 0,
        freeze: params.has('freeze'),
        backdrop: params.get('bg') === 'studio' ? 'studio' : 'night',
        autoRotate: params.get('rotate') === '1',
        onAssembled: () => {
          setAssembled(scene.hasPortrait);
          if (scene.hasPortrait && params.get('photo') === '1') scene.setPortraitVisible(true);
        },
        onPortrait: setPhotoOn,
      });
    } catch (e) {
      console.error(e);
      setError('Thiết bị hoặc trình duyệt này không hỗ trợ WebGL2.');
      return;
    }
    sceneRef.current = scene;
    if (params.has('debug')) (window as unknown as { bouquet?: BouquetScene }).bouquet = scene;

    let alive = true;
    scene.build(pickQuality(params)).then(
      () => {
        if (alive) setBusy(false);
      },
      (e: unknown) => {
        console.error(e);
        if (alive) setError('Không dựng được bó hoa.');
      },
    );
    const hideHint = setTimeout(() => setHint(false), 6000);
    return () => {
      alive = false;
      clearTimeout(hideHint);
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  // nhạc nền: bắt đầu ở lần chạm / nhấn đầu tiên (kể cả khi bấm "Ú òa")
  useEffect(() => {
    const from = Number(new URLSearchParams(window.location.search).get('from'));
    const music = new BackgroundMusic('/music.mp3', 0.5, Number.isFinite(from) && from > 0 ? from : undefined);
    const start = () => music.start();
    for (const g of GESTURES) window.addEventListener(g, start, { capture: true, passive: true });
    return () => {
      for (const g of GESTURES) window.removeEventListener(g, start, { capture: true });
      music.dispose();
    };
  }, []);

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
      {!busy && !error && (
        <div className={styles.hint} data-show={hint} aria-hidden>
          🎵 Chạm để nghe nhạc · Kéo để xoay · Cuộn hoặc chụm để phóng to · Nhấp đúp để xem lại
        </div>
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
            <svg className={styles.gift} viewBox="0 0 24 24" width="22" height="22">
              <path d="M12 8C10.2 4.4 6.4 4.2 6.6 6.4 6.8 8 10 8 12 8Z" fill="#ffb9d6" stroke="#fff" strokeWidth="1.3" />
              <path d="M12 8c1.8-3.6 5.6-3.8 5.4-1.6C17.2 8 14 8 12 8Z" fill="#ffb9d6" stroke="#fff" strokeWidth="1.3" />
              <rect x="3" y="8" width="18" height="4.2" rx="1.2" fill="#ff8fbf" stroke="#fff" strokeWidth="1.3" />
              <rect x="4.6" y="12.2" width="14.8" height="8.8" rx="1.2" fill="#f7a8cb" stroke="#fff" strokeWidth="1.3" />
              <path d="M12 8v13" stroke="#fff" strokeWidth="2" />
            </svg>
            {Array.from('Ú òa'.normalize('NFC')).map((ch, i) => (
              <span key={i} className={styles.hop} style={{ animationDelay: `${i * 0.13}s` }}>
                {ch === ' ' ? '\u00a0' : ch}
              </span>
            ))}
          </span>
        )}
      </button>
    </div>
  );
}
