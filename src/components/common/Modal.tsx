import React, { useEffect, useRef, useCallback, useContext, useState } from 'react';
import { X } from 'lucide-react';
import { createPortal } from 'react-dom';
import {
    ModalLayerContext,
    createModalLayerToken,
    openModalLayer,
    closeModalLayer,
    isTopModalLayer,
    registerModalElement,
    unregisterModalElement,
    getFocusableElements,
    hasOpenModalLayers,
} from '../../utils/modalStack';
import { ModalDockContext } from './modalDock';

interface ModalProps {
    isOpen: boolean;
    onClose: () => void;
    title?: React.ReactNode;
    children: React.ReactNode;
    className?: string;
    size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
    showCloseButton?: boolean;
    /**
     * 背景のクリックで閉じるか（既定は閉じる）。
     * 利用者が別の窓（ブラウザなど）にいる間に開く案内では false にする。
     * 戻ってきたときのクリックが背景に当たり、読む前に閉じてしまうため
     */
    closeOnBackdropClick?: boolean;
    /**
     * 新UIの資料棚に横並びで表示する。ModalDockContext の置き場所があるときだけ有効。
     * 背景を暗くせず、フォーカスを閉じ込めず、本文のスクロールも止めない
     */
    docked?: boolean;
}

export const Modal = React.forwardRef<HTMLDivElement, ModalProps>(({
    isOpen,
    onClose,
    title,
    children,
    className = '',
    size = 'md',
    showCloseButton = true,
    closeOnBackdropClick = true,
    docked = false,
}, ref) => {
    const dockElement = useContext(ModalDockContext);
    const isDocked = docked && !!dockElement;
    const internalRef = useRef<HTMLDivElement>(null);
    // 外部からのrefと内部のrefを統合
    const modalRef = (ref as React.RefObject<HTMLDivElement>) || internalRef;
    const previousActiveElement = useRef<HTMLElement | null>(null);
    const hasInitialFocused = useRef(false);
    // 重なったモーダルのうち、いちばん手前のものだけがキー操作を処理する（utils/modalStack）
    const [layer] = useState(createModalLayerToken);
    const parentLayer = useContext(ModalLayerContext);

    // onCloseをrefで保持して、依存関係から除外
    const onCloseRef = useRef(onClose);
    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    // キーボードイベントハンドラー（refを使用して安定した参照を維持）
    const handleKeyDown = useCallback((e: KeyboardEvent) => {
        if (!modalRef.current) return;

        if (isDocked) {
            // 横並び表示では、他のモーダルが開いておらず、この中にフォーカスがあるときだけ Escape で閉じる
            if (e.key === 'Escape' && !hasOpenModalLayers() && modalRef.current.contains(document.activeElement)) {
                onCloseRef.current();
            }
            return;
        }

        if (!isTopModalLayer(layer)) return;

        // Escapeキーでモーダルを閉じる
        if (e.key === 'Escape') {
            onCloseRef.current();
            return;
        }

        // Tabキーでフォーカストラップ
        if (e.key === 'Tab') {
            const focusableElements = getFocusableElements(modalRef.current);
            if (focusableElements.length === 0) {
                e.preventDefault();
                return;
            }

            const firstElement = focusableElements[0];
            const lastElement = focusableElements[focusableElements.length - 1];
            const currentElement = document.activeElement as HTMLElement;

            if (e.shiftKey) {
                // Shift+Tab: 逆方向
                if (currentElement === firstElement || !focusableElements.includes(currentElement)) {
                    e.preventDefault();
                    lastElement.focus();
                }
            } else {
                // Tab: 順方向
                if (currentElement === lastElement || !focusableElements.includes(currentElement)) {
                    e.preventDefault();
                    firstElement.focus();
                }
            }
        }
    }, [modalRef, layer, isDocked]);

    // フォーカストラップの実装
    useEffect(() => {
        if (!isOpen || !modalRef.current) {
            // モーダルが閉じた時にフラグをリセット
            hasInitialFocused.current = false;
            return;
        }

        // useModalNavigation が同じ要素を扱うとき、層とキー操作をこの Modal に任せてもらう
        const element = modalRef.current;
        registerModalElement(element, layer);

        if (isDocked) {
            // 横並び表示: 層を積まず、スクロールもフォーカスも奪わない
            document.addEventListener('keydown', handleKeyDown);
            return () => {
                document.removeEventListener('keydown', handleKeyDown);
                unregisterModalElement(element);
            };
        }

        // モーダルが開いた時の処理
        openModalLayer(layer, parentLayer);
        previousActiveElement.current = document.activeElement as HTMLElement;
        document.addEventListener('keydown', handleKeyDown);
        document.body.style.overflow = 'hidden';

        // モーダル内の最初の要素にフォーカス（初回のみ）
        if (!hasInitialFocused.current) {
            hasInitialFocused.current = true;
            setTimeout(() => {
                if (!modalRef.current) return;
                const focusableElements = getFocusableElements(modalRef.current);
                if (focusableElements.length > 0) {
                    focusableElements[0].focus();
                } else {
                    // フォーカス可能な要素がない場合はモーダル自体にフォーカス
                    modalRef.current?.setAttribute('tabindex', '-1');
                    modalRef.current?.focus();
                }
            }, 100);
        }

        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            document.body.style.overflow = 'unset';
            closeModalLayer(layer);
            unregisterModalElement(element);

            // 前の要素にフォーカスを戻す
            if (previousActiveElement.current) {
                previousActiveElement.current.focus();
            }
        };
    }, [isOpen, handleKeyDown, modalRef, layer, parentLayer, isDocked]);

    if (!isOpen) return null;

    const sizeClasses = {
        sm: 'max-w-md',
        md: 'max-w-2xl',
        lg: 'max-w-4xl',
        xl: 'max-w-6xl',
        full: 'max-w-full mx-0 sm:mx-4',
    };

    if (isDocked && dockElement) {
        return createPortal(
            <div
                ref={modalRef}
                tabIndex={-1}
                data-docked="true"
                role="region"
                aria-label={typeof title === 'string' ? title : '資料'}
                className={`h-full flex flex-col bg-white dark:bg-sumi-800 focus:outline-none ${className}`}
            >
                {(title || showCloseButton) && (
                    <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-usuzumi-200 dark:border-usuzumi-700 shrink-0">
                        {title && (
                            <div className="min-w-0 text-base font-bold text-gray-900 dark:text-white font-['Noto_Sans_JP'] [&_h3]:text-base [&_span]:text-base [&_p]:text-xs">
                                {title}
                            </div>
                        )}
                        {showCloseButton && (
                            <button
                                onClick={onClose}
                                className="flex-none p-2 rounded-lg text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 hover:bg-usuzumi-100 dark:hover:bg-usuzumi-700 focus:outline-none focus:ring-2 focus:ring-ai-500"
                                aria-label="閉じる"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        )}
                    </div>
                )}
                <div className="flex-1 min-h-0 p-4 overflow-y-auto custom-scrollbar">
                    {/* 中で開くモーダルは通常のモーダルとして扱う（この層は積んでいないため） */}
                    <ModalLayerContext.Provider value={parentLayer}>
                        {children}
                    </ModalLayerContext.Provider>
                </div>
            </div>,
            dockElement
        );
    }

    return createPortal(
        <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6"
            role="dialog"
            aria-modal="true"
        >
            {/* 背景オーバーレイ: グラデーションとぼかし効果 */}
            <div
                className="absolute inset-0 glass-overlay transition-opacity duration-300"
                onClick={closeOnBackdropClick ? onClose : undefined}
                aria-hidden="true"
            />

            {/* モーダルコンテンツ: 強化されたGlassmorphism */}
            {/* !overflow-clip: glass-shimmer の overflow:hidden だとスクロール可能な箱として扱われる。
                sr-only 等の絶対配置要素はこの箱を基準にするため見かけの溢れを作り、scrollIntoView/focus で
                箱ごとスクロールしてヘッダーが隠れたまま戻せなくなる。clip なら切り抜きは同じでスクロールしない */}
            <div
                ref={modalRef}
                tabIndex={-1}
                className={`
          relative w-full ${sizeClasses[size]} 
          glass-strong glass-shimmer !overflow-clip
          rounded-t-2xl sm:rounded-2xl
          transform transition-all duration-300 ease-out animate-in fade-in slide-in-from-bottom sm:slide-in-from-bottom-0 sm:zoom-in-95
          flex flex-col max-h-[92vh] supports-[height:100dvh]:max-h-[92dvh] sm:max-h-[90vh]
          focus:outline-none
          ${className}
        `}
            >
                {/* ヘッダー */}
                {(title || showCloseButton) && (
                    <div className="flex items-center justify-between p-4 sm:p-6 border-b border-white/20 dark:border-white/10 shrink-0">
                        {title && (
                            <div className="text-xl font-bold text-gray-900 dark:text-white font-['Noto_Sans_JP']">
                                {title}
                            </div>
                        )}
                        {showCloseButton && (
                            <button
                                onClick={onClose}
                                className="p-2 rounded-lg text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 hover:bg-white/20 dark:hover:bg-white/10 transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:ring-offset-2 focus:ring-offset-transparent"
                                aria-label="閉じる"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        )}
                    </div>
                )}

                {/* コンテンツ */}
                <div className="p-4 sm:p-6 overflow-y-auto custom-scrollbar">
                    {/* 中で開くモーダルはこの Modal の子の層として扱う（utils/modalStack） */}
                    <ModalLayerContext.Provider value={layer}>
                        {children}
                    </ModalLayerContext.Provider>
                </div>
            </div>
        </div>,
        document.body
    );
});

Modal.displayName = 'Modal';
