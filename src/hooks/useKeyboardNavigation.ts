/**
 * キーボードナビゲーション用のカスタムフック
 * Phase 1: キーボードナビゲーション機能の実装
 */

import { useEffect, useCallback, useRef, useContext, useState } from 'react';
import {
  ModalLayerContext,
  createModalLayerToken,
  openModalLayer,
  closeModalLayer,
  isTopModalLayer,
  modalLayerOfElement,
  getFocusableElements,
} from '../utils/modalStack';

export interface KeyboardNavigationOptions {
  enabled?: boolean;
  onEnter?: () => void;
  onEscape?: () => void;
  onArrowUp?: () => void;
  onArrowDown?: () => void;
  onArrowLeft?: () => void;
  onArrowRight?: () => void;
  onTab?: (direction: 'forward' | 'backward') => void;
  onHome?: () => void;
  onEnd?: () => void;
  onSpace?: () => void;
  onDelete?: () => void;
  onBackspace?: () => void;
}

/**
 * 基本的なキーボードナビゲーション
 */
export const useKeyboardNavigation = (options: KeyboardNavigationOptions = {}) => {
  const {
    enabled = true,
    onEnter,
    onEscape,
    onArrowUp,
    onArrowDown,
    onArrowLeft,
    onArrowRight,
    onTab,
    onHome,
    onEnd,
    onSpace,
    onDelete,
    onBackspace
  } = options;

  const handleKeyDown = useCallback((event: KeyboardEvent) => {
    if (!enabled) return;

    // 入力フィールド内では通常の文字編集操作を優先
    const target = event.target as HTMLElement | null;
    if (target) {
      const tagName = target.tagName;
      const isInputElement =
        tagName === 'INPUT' ||
        tagName === 'TEXTAREA' ||
        target.isContentEditable ||
        target.getAttribute('role') === 'textbox';

      if (isInputElement) {
        // ここでは一切ショートカット処理を行わず、ブラウザ標準の挙動に任せる
        // （Backspace/Delete/Space/Enter などの編集キーをブロックしない）
        return;
      }
    }

    // 修飾キーが押されている場合は無視
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    switch (event.key) {
      case 'Enter':
        event.preventDefault();
        onEnter?.();
        break;
      case 'Escape':
        event.preventDefault();
        onEscape?.();
        break;
      case 'ArrowUp':
        event.preventDefault();
        onArrowUp?.();
        break;
      case 'ArrowDown':
        event.preventDefault();
        onArrowDown?.();
        break;
      case 'ArrowLeft':
        event.preventDefault();
        onArrowLeft?.();
        break;
      case 'ArrowRight':
        event.preventDefault();
        onArrowRight?.();
        break;
      case 'Tab':
        if (onTab) {
          event.preventDefault();
          onTab(event.shiftKey ? 'backward' : 'forward');
        }
        break;
      case 'Home':
        event.preventDefault();
        onHome?.();
        break;
      case 'End':
        event.preventDefault();
        onEnd?.();
        break;
      case ' ':
        event.preventDefault();
        onSpace?.();
        break;
      case 'Delete':
        event.preventDefault();
        onDelete?.();
        break;
      case 'Backspace':
        event.preventDefault();
        onBackspace?.();
        break;
    }
  }, [enabled, onEnter, onEscape, onArrowUp, onArrowDown, onArrowLeft, onArrowRight, onTab, onHome, onEnd, onSpace, onDelete, onBackspace]);

  useEffect(() => {
    if (enabled) {
      document.addEventListener('keydown', handleKeyDown);
      return () => document.removeEventListener('keydown', handleKeyDown);
    }
  }, [enabled, handleKeyDown]);
};

/**
 * モーダルのキーボードナビゲーション
 *
 * 返した modalRef を Modal（components/common/Modal）に渡した場合、層の管理と
 * Escape・Tab の処理は Modal に任せ、ここでは確定（Enter/Space）だけを扱う。
 * 両方が別々に層を積むと、子の Modal が先・フックが後に登録されて
 * フックだけが手前と判定され、Modal 本体のフォーカストラップが効かなくなるため。
 * 独自のマークアップに modalRef を付けた場合は、ここで層を持ちフォーカストラップも行う。
 * その場合、中で Modal を開いても子の層としては扱われない（このフックは ModalLayerContext を出さない）。
 * 親子が同時に開くと親が手前と判定されるため、独自のマークアップの中に Modal を入れ子にしないこと。
 */
export const useModalNavigation = (options: {
  isOpen: boolean;
  onClose: () => void;
  onConfirm?: () => void;
  onCancel?: () => void;
}) => {
  const { isOpen, onClose, onConfirm } = options;
  const modalRef = useRef<HTMLDivElement>(null);
  const previousActiveElement = useRef<HTMLElement | null>(null);
  const hasInitialFocused = useRef(false);
  
  // onClose/onConfirmをrefで保持して、依存関係から除外
  const onCloseRef = useRef(onClose);
  const onConfirmRef = useRef(onConfirm);
  useEffect(() => {
    onCloseRef.current = onClose;
    onConfirmRef.current = onConfirm;
  }, [onClose, onConfirm]);

  // 重なったモーダルのうち、いちばん手前のものだけがキー操作を処理する（utils/modalStack）
  const [ownLayer] = useState(createModalLayerToken);
  const parentLayer = useContext(ModalLayerContext);
  /** modalRef の要素が Modal の本体か（そうなら層とキー操作は Modal が持つ） */
  const isManagedByModal = () => modalLayerOfElement(modalRef.current) !== null;
  /** このモーダルの層。Modal に渡していればその層を使う */
  const currentLayer = () => modalLayerOfElement(modalRef.current) ?? ownLayer;

  // フォーカストラップ（Modal に渡していないときだけ）
  const trapFocus = useCallback((e: KeyboardEvent) => {
    if (!modalRef.current || isManagedByModal() || !isTopModalLayer(ownLayer)) return;

    if (e.key === 'Escape') {
      onCloseRef.current();
      return;
    }

    if (e.key === 'Tab') {
      const focusableElements = getFocusableElements(modalRef.current);
      if (focusableElements.length === 0) {
        e.preventDefault();
        return;
      }
      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];
      const current = document.activeElement as HTMLElement;

      if (e.shiftKey) {
        if (current === firstElement || !focusableElements.includes(current)) {
          e.preventDefault();
          lastElement.focus();
        }
      } else {
        if (current === lastElement || !focusableElements.includes(current)) {
          e.preventDefault();
          firstElement.focus();
        }
      }
    }
  }, [ownLayer]);

  // モーダルが開いた時の処理
  useEffect(() => {
    if (isOpen) {
      // Modal の effect は子なので先に走り、ここに来た時点で要素は登録済み
      const managed = isManagedByModal();
      if (!managed) openModalLayer(ownLayer, parentLayer);
      previousActiveElement.current = document.activeElement as HTMLElement;
      document.addEventListener('keydown', trapFocus);
      // 資料棚に横並びで開いた Modal（data-docked）は本文のスクロールを止めない
      if (modalRef.current?.dataset.docked !== 'true') document.body.style.overflow = 'hidden';
      
      // モーダル内の最初の要素にフォーカス（初回のみ）。Modal に渡していれば Modal が行う
      if (!managed && !hasInitialFocused.current) {
        hasInitialFocused.current = true;
        setTimeout(() => {
          if (!modalRef.current) return;
          getFocusableElements(modalRef.current)[0]?.focus();
        }, 100);
      }
    } else {
      document.removeEventListener('keydown', trapFocus);
      document.body.style.overflow = 'unset';
      hasInitialFocused.current = false;
      
      // 前の要素にフォーカスを戻す
      if (previousActiveElement.current) {
        previousActiveElement.current.focus();
      }
    }

    return () => {
      document.removeEventListener('keydown', trapFocus);
      document.body.style.overflow = 'unset';
      closeModalLayer(ownLayer);
    };
  }, [isOpen, trapFocus, ownLayer, parentLayer]);

  // onEnter/onSpaceは入力フィールドでは無視されるので安全
  // ただし、useKeyboardNavigationは既に入力フィールドをチェックしている
  // 手前に別のモーダルが重なっている間は、閉じる・確定の操作を奥へ通さない
  const isTop = () => isTopModalLayer(currentLayer());
  // Escape は Modal（渡している場合）か trapFocus（渡していない場合）の一方だけが閉じる。
  // ここでも呼ぶと onClose が2回走る
  useKeyboardNavigation({
    enabled: isOpen,
    onEnter: onConfirmRef.current ? () => { if (isTop()) onConfirmRef.current?.(); } : undefined,
    onSpace: onConfirmRef.current ? () => { if (isTop()) onConfirmRef.current?.(); } : undefined
  });

  return { modalRef };
};

/**
 * ショートカットキーの組み合わせを正規化
 */
const normalizeShortcut = (event: KeyboardEvent): string => {
  const parts: string[] = [];
  
  if (event.ctrlKey || event.metaKey) {
    parts.push('ctrl');
  }
  if (event.shiftKey) {
    parts.push('shift');
  }
  if (event.altKey) {
    parts.push('alt');
  }
  
  // キー名を正規化
  let key = event.key.toLowerCase();
  if (key === ' ') {
    key = 'space';
  } else if (key === 'escape') {
    key = 'esc';
  } else if (key === 'control') {
    return ''; // 修飾キーのみは無視
  } else if (key === 'meta') {
    return ''; // 修飾キーのみは無視
  }
  
  parts.push(key);
  return parts.join('+');
};

/**
 * ショートカット定義の型
 */
export interface ShortcutDefinition {
  keys: string; // 例: "ctrl+s", "ctrl+shift+n", "esc"
  handler: () => void;
  description?: string;
  enabled?: boolean; // 動的に有効/無効を切り替え可能
  preventDefault?: boolean; // デフォルトの動作を防ぐかどうか（デフォルト: true）
  stopPropagation?: boolean; // イベントの伝播を止めるかどうか（デフォルト: false）
}

/**
 * グローバルキーボードショートカット（拡張版）
 */
export const useGlobalShortcuts = (
  shortcuts: ShortcutDefinition[] | Record<string, () => void>,
  options: {
    enabled?: boolean;
    ignoreInputs?: boolean; // 入力フィールド内では無効化（デフォルト: true）
  } = {}
) => {
  const { enabled = true, ignoreInputs = true } = options;

  const handleKeyDown = useCallback((event: KeyboardEvent) => {
    if (!enabled) return;

    // 入力フィールド内では無効化（オプション）
    if (ignoreInputs) {
      const target = event.target as HTMLElement;
      const isInput = target.tagName === 'INPUT' || 
                     target.tagName === 'TEXTAREA' || 
                     target.isContentEditable ||
                     target.getAttribute('role') === 'textbox';
      
      // Escキーは常に有効
      if (isInput && event.key !== 'Escape') {
        // Ctrl+S, Ctrl+N, Ctrl+/ などの特定のショートカットは入力フィールド内でも有効
        const normalized = normalizeShortcut(event);
        const allowedInInput = ['ctrl+s', 'ctrl+n', 'ctrl+/', 'ctrl+shift+/', 'ctrl+b', 'ctrl+h', 'esc', '?'];
        if (!allowedInInput.includes(normalized)) {
          return;
        }
      }
    }

    const normalized = normalizeShortcut(event);
    if (!normalized) return;

    // 配列形式のショートカット定義
    if (Array.isArray(shortcuts)) {
      for (const shortcut of shortcuts) {
        if (shortcut.keys === normalized && (shortcut.enabled !== false)) {
          if (shortcut.preventDefault !== false) {
            event.preventDefault();
          }
          if (shortcut.stopPropagation) {
            event.stopPropagation();
          }
          shortcut.handler();
          return;
        }
      }
    } else {
      // レガシー形式（Record<string, () => void>）のサポート
      if (shortcuts[normalized]) {
        event.preventDefault();
        shortcuts[normalized]();
      }
    }
  }, [shortcuts, enabled, ignoreInputs]);

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);
};
