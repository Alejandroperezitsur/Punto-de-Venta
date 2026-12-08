import { useCallback, useEffect, useRef, useState } from 'react';

const key = 'pos.register.sound';
const notes = { added: [740], charged: [620, 880], rejected: [330, 240] };

export function useScanSound() {
  const [enabled, setEnabled] = useState(() => {
    try { return localStorage.getItem(key) !== 'off'; } catch { return true; }
  });
  const context = useRef(null);
  const unlock = useCallback(() => {
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      context.current ??= new Audio();
      if (context.current.state === 'suspended') void context.current.resume().catch(() => {});
    } catch { /* Visual feedback remains available on devices without audio. */ }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);
    return () => {
      document.removeEventListener('pointerdown', unlock, true);
      document.removeEventListener('keydown', unlock, true);
      const audio = context.current;
      context.current = null;
      if (audio && audio.state !== 'closed') void audio.close().catch(() => {});
    };
  }, [enabled, unlock]);

  const play = useCallback(event => {
    const audio = context.current;
    if (!enabled || !audio || audio.state !== 'running') return;
    notes[event].forEach((frequency, index) => {
      const start = audio.currentTime + index * 0.088;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.055, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.08);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(start);
      oscillator.stop(start + 0.085);
    });
  }, [enabled]);

  function toggle() {
    const next = !enabled;
    if (next) unlock();
    setEnabled(next);
    try { localStorage.setItem(key, next ? 'on' : 'off'); } catch { /* Session setting is still applied. */ }
  }
  return { enabled, toggle, play };
}
