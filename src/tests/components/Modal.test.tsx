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

/** 実際のキー入力と同じく、フォーカス中の要素から document へ伝わるように発火する */
const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });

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

    press('Escape');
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

    press('Escape');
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

    press('Escape');
    expect(onCloseInner).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('useModalNavigation を併用しても Modal のフォーカストラップが効き、disabled の要素を飛ばして先頭へ戻る', () => {
    const DisabledLast = () => {
      const { modalRef } = useModalNavigation({ isOpen: true, onClose: vi.fn() });
      return (
        <Modal ref={modalRef} isOpen onClose={vi.fn()} title="設定" showCloseButton={false}>
          <button type="button">先頭</button>
          <button type="button">保存</button>
          <button type="button" disabled>接続をテスト</button>
        </Modal>
      );
    };
    const { getByText } = render(<DisabledLast />);
    getByText('保存').focus();

    press('Tab');
    expect(document.activeElement).toBe(getByText('先頭'));
  });

  it('useModalNavigation を併用した画面の Escape は onClose を1回だけ呼ぶ', () => {
    const onClose = vi.fn();
    render(<SettingsLike onClose={onClose} onCloseInner={vi.fn()} innerOpen={false} />);

    press('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('入れ子のモーダルが開いている間に後から開いた別のモーダルが、キー操作を受け取る', () => {
    const closeInner = vi.fn();
    const closeLater = vi.fn();
    const Screen = ({ laterOpen }: { laterOpen: boolean }) => (
      <>
        <Modal isOpen onClose={vi.fn()} title="外側">
          <Modal isOpen onClose={closeInner} title="内側"><p>内側</p></Modal>
        </Modal>
        <Modal isOpen={laterOpen} onClose={closeLater} title="確認"><p>確認</p></Modal>
      </>
    );
    const { rerender } = render(<Screen laterOpen={false} />);
    rerender(<Screen laterOpen />);

    press('Escape');
    expect(closeLater).toHaveBeenCalledTimes(1);
    expect(closeInner).not.toHaveBeenCalled();
  });

  it('独自のマークアップで useModalNavigation だけを使う場合も、Escape は onClose を1回だけ呼ぶ', () => {
    const onClose = vi.fn();
    const HookOnly = () => {
      const { modalRef } = useModalNavigation({ isOpen: true, onClose });
      return <div ref={modalRef}><button type="button">閉じる</button></div>;
    };
    const { getByText } = render(<HookOnly />);
    getByText('閉じる').focus();

    press('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('独自のマークアップで useModalNavigation だけを使う場合も、disabled を飛ばしてフォーカスを閉じ込める', () => {
    const HookOnly = () => {
      const { modalRef } = useModalNavigation({ isOpen: true, onClose: vi.fn() });
      return (
        <div ref={modalRef}>
          <button type="button">先頭</button>
          <button type="button">保存</button>
          <button type="button" disabled>無効</button>
        </div>
      );
    };
    const { getByText } = render(<HookOnly />);
    getByText('保存').focus();

    press('Tab');
    expect(document.activeElement).toBe(getByText('先頭'));
  });
});
