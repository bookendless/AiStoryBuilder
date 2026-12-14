/** 人物の顔：画像があれば画像、なければ頭文字 */
import React from 'react';
import type { Character } from '../../types/project/character';

export const Avatar: React.FC<{ c: Pick<Character, 'name' | 'image'>; color: string; size?: number }> = ({ c, color, size = 30 }) => (
  <span className="flex-none inline-grid place-items-center rounded-full overflow-hidden text-white font-bold" style={{ width: size, height: size, background: color, fontSize: size * 0.42 }} aria-hidden="true">
    {c.image ? <img src={c.image} alt="" className="w-full h-full object-cover" /> : (c.name || '？')[0]}
  </span>
);
