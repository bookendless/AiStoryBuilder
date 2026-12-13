import { useCallback, useState } from 'react';
import type { LensKey } from './chapterLens';

const ALL: LensKey[] = ['foreshadowing', 'consistency', 'emotion'];
const STORAGE_KEY = 'chapter-lenses';

/** 選んだレンズを覚えておく（既定は伏線と整合性） */
export function useChapterLenses(): [Set<LensKey>, (k: LensKey) => void] {
  const [lenses, setLenses] = useState<Set<LensKey>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as LensKey[] | null;
      if (Array.isArray(saved)) return new Set(saved.filter(k => ALL.includes(k)));
    } catch { /* 既定値を使う */ }
    return new Set<LensKey>(['foreshadowing', 'consistency']);
  });
  const toggle = useCallback((k: LensKey) => {
    setLenses(prev => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k); else next.add(k);
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...next])); } catch { /* 保存できなくても切り替える */ }
      return next;
    });
  }, []);
  return [lenses, toggle];
}

