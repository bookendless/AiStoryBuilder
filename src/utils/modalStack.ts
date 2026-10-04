/**
 * 開いているモーダルの重なり順。
 *
 * Modal と useModalNavigation はそれぞれ document にキー操作のリスナーを付けるため、
 * モーダルの上に別のモーダルを重ねると、Escape 1回で両方が閉じたり、
 * Tab のフォーカストラップが奪い合いになったりする。
 * 開くときに層を積み、キー操作はいちばん手前の層だけが処理する。
 *
 * 手前かどうかは入れ子の深さで決め、同じ深さなら後に開いたほうを手前とする。
 * 開いた順だけで決めると、親子が同時に開いたとき React が子の effect を先に実行するため、
 * 親のほうが手前と判定されてしまう。
 */

import { createContext } from 'react';

/** Modal の中身に渡す入れ子の深さ。Modal の外は 0 */
export const ModalDepthContext = createContext(0);

interface Layer {
  token: symbol;
  depth: number;
}

const layers: Layer[] = [];

/** モーダルを開いたときに呼び、返した印を閉じるときに removeModalLayer へ渡す */
export function pushModalLayer(depth: number): symbol {
  const token = Symbol('modal-layer');
  layers.push({ token, depth });
  return token;
}

export function removeModalLayer(token: symbol | null): void {
  if (!token) return;
  const index = layers.findIndex((layer) => layer.token === token);
  if (index >= 0) layers.splice(index, 1);
}

/** この層がいちばん手前か。手前でなければキー操作を処理しない */
export function isTopModalLayer(token: symbol | null): boolean {
  if (!token || layers.length === 0) return false;
  let top = layers[0];
  for (const layer of layers) {
    if (layer.depth >= top.depth) top = layer;
  }
  return top.token === token;
}
