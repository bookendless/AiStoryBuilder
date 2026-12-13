/**
 * 開いているモーダルの重なり順。
 *
 * Modal と useModalNavigation はそれぞれ document にキー操作のリスナーを付けるため、
 * モーダルの上に別のモーダルを重ねると、Escape 1回で両方が閉じたり、
 * Tab のフォーカストラップが奪い合いになったりする。
 * 開くときに層を登録し、キー操作はいちばん手前の層だけが処理する。
 *
 * 手前の層は「開いている子を持たない層のうち、最後に開いたもの」とする。
 * - 開いた順だけで決めると、親子が同時に開いたとき React が子の effect を先に実行するため、
 *   親のほうが手前と判定されてしまう。親子関係を持たせれば、登録順に関係なく子が勝つ。
 * - 入れ子の深さで決めると、深い層が開いている間に後から開いた浅いモーダル
 *   （Modal の外から開く確認ダイアログなど）がキー操作を受け取れなくなる。
 */

import { createContext } from 'react';

/** Modal の中身に渡す、外側のモーダルの層。Modal の外は null */
export const ModalLayerContext = createContext<symbol | null>(null);

interface Layer {
  token: symbol;
  parent: symbol | null;
}

/** 開いた順に並ぶ */
const layers: Layer[] = [];

/** Modal の本体要素とその層。useModalNavigation が同じ要素を扱うときに層を共有するため */
const elementLayers = new WeakMap<Element, symbol>();

export function createModalLayerToken(): symbol {
  return Symbol('modal-layer');
}

/** モーダルを開いたときに呼ぶ。parent は外側のモーダルの層（ModalLayerContext の値） */
export function openModalLayer(token: symbol, parent: symbol | null): void {
  if (layers.some((layer) => layer.token === token)) return;
  layers.push({ token, parent });
}

export function closeModalLayer(token: symbol | null): void {
  if (!token) return;
  const index = layers.findIndex((layer) => layer.token === token);
  if (index >= 0) layers.splice(index, 1);
}

/** この層がいちばん手前か。手前でなければキー操作を処理しない */
export function isTopModalLayer(token: symbol | null): boolean {
  if (!token) return false;
  const parents = new Set(layers.map((layer) => layer.parent));
  for (let i = layers.length - 1; i >= 0; i--) {
    if (!parents.has(layers[i].token)) return layers[i].token === token;
  }
  return false;
}

export function registerModalElement(element: Element, token: symbol): void {
  elementLayers.set(element, token);
}

export function unregisterModalElement(element: Element | null): void {
  if (element) elementLayers.delete(element);
}

/** その要素が Modal の本体なら、その層を返す */
export function modalLayerOfElement(element: Element | null): symbol | null {
  return (element && elementLayers.get(element)) ?? null;
}

/** フォーカストラップの対象にする要素。disabled や aria-hidden のものは Tab で止まらないので除く */
export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !el.hasAttribute('disabled') && !el.hasAttribute('aria-hidden')
  );
}

/** 開いているモーダルがあるか（横に並べて開いた資料が Escape を受け取ってよいかの判定に使う） */
export function hasOpenModalLayers(): boolean {
  return layers.length > 0;
}
