import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MainEditor } from '../../components/steps/draft/MainEditor';

const renderEditor = () => render(
  <MainEditor
    selectedChapterId="ch1"
    currentChapter={{ id: 'ch1', title: '第1章' }}
    draft="本文"
    onDraftChange={vi.fn()}
    mainFontSize={16}
    mainLineHeight={1.8}
    mainTextareaHeight={400}
    wordCount={2}
    lastSavedAt={null}
    selectedChapter="ch1"
    onSave={vi.fn()}
    onOpenViewer={vi.fn()}
    onExportChapter={vi.fn()}
    isVerticalWriting={false}
    isZenMode={false}
    onExitZenMode={vi.fn()}
  />,
);

describe('MainEditor のツールバー', () => {
  it('クリアボタンを出さない（Tauri では確認なしで草案が全消去されるため）', () => {
    const { container } = renderEditor();
    expect(container.querySelector('.button-type-clear')).toBeNull();
  });

  it('それ以外の既定のボタンは残す', () => {
    const { container } = renderEditor();
    expect(container.querySelector('.button-type-bold')).not.toBeNull();
    expect(container.querySelector('.button-type-undo')).not.toBeNull();
  });
});
