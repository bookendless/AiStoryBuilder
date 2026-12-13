import { createContext } from 'react';

/**
 * Modal を画面の横に並べて表示する（新UIの資料棚）ときの置き場所。
 * docked を指定した Modal は、この要素があればそこへ描画し、背景を暗くせず、
 * フォーカスも閉じ込めない。要素がなければ通常のモーダルとして開く。
 */
export const ModalDockContext = createContext<HTMLElement | null>(null);
