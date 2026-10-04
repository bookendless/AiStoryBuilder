import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { Modal } from '../../components/common/Modal';
import { useModalNavigation } from '../../hooks/useKeyboardNavigation';

/** AI設定画面と同じく、useModalNavigation と Modal を併用する画面 */
const SettingsLike = ({ onClose, onCloseInner, innerOpen }: { onClose: () => void; onCloseInner: () => void; innerOpen: boolean }) => {
  const { modalRef } = useModalNavigation({ isOpen: true, onClose });
  return (
    <Modal ref={modalRef} isOpen onClose={onClose} title="設定">
      <button type="button">保存</button>
      <Modal isOpen={innerOpen} onClose={onCloseInner} title="案内"><button type="button">Got it</button></Modal>
    </Modal>
  );
};

const backdropOf = (dialog: Element) => dialog.querySelector('[aria-hidden="true"]') as HTMLElement;

describe('Modal', () => {
  it('重なっているときの Escape は手前のモーダルだけを閉じる', () => {
    const closeOuter = vi.fn();
    const closeInner = vi.fn();
    render(
      <Modal isOpen onClose={closeOuter} title="外側">
        <p>外側の本文</p>
        <Modal isOpen onClose={closeInner} title="内側">
          <p>内側の本文</p>
        </Modal>
      </Modal>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(closeInner).toHaveBeenCalledTimes(1);
    expect(closeOuter).not.toHaveBeenCalled();
  });

  it('手前のモーダルが閉じたら、奥のモーダルが Escape を受け取る', () => {
    const closeOuter = vi.fn();
    const { rerender } = render(
      <Modal isOpen onClose={closeOuter} title="外側">
        <Modal isOpen onClose={vi.fn()} title="内側"><p>内側</p></Modal>
      </Modal>,
    );
    rerender(
      <Modal isOpen onClose={closeOuter} title="外側">
        <Modal isOpen={false} onClose={vi.fn()} title="内側"><p>内側</p></Modal>
      </Modal>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(closeOuter).toHaveBeenCalledTimes(1);
  });

  it('背景クリックで閉じる（既定）', () => {
    const onClose = vi.fn();
    render(<Modal isOpen onClose={onClose} title="t"><p>本文</p></Modal>);
    fireEvent.click(backdropOf(document.querySelector('[role="dialog"]')!));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closeOnBackdropClick=false なら背景クリックでは閉じない', () => {
    const onClose = vi.fn();
    render(<Modal isOpen onClose={onClose} title="t" closeOnBackdropClick={false}><p>本文</p></Modal>);
    fireEvent.click(backdropOf(document.querySelector('[role="dialog"]')!));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('useModalNavigation を併用した画面の上に重ねても、Escape は手前だけを閉じる', () => {
    const onClose = vi.fn();
    const onCloseInner = vi.fn();
    const { rerender } = render(<SettingsLike onClose={onClose} onCloseInner={onCloseInner} innerOpen={false} />);
    // 案内は設定画面より後から開く（実際の初回ログイン時と同じ順序）
    rerender(<SettingsLike onClose={onClose} onCloseInner={onCloseInner} innerOpen />);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCloseInner).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });
});
