import { renderHook, act } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { isNewUiEnabled, useNewUi } from '../../constants/newUi';

describe('新UIの封印', () => {
  afterEach(() => localStorage.clear());

  it('以前オンにした設定が残っていても旧UIで開き、切り替えもできない', () => {
    localStorage.setItem('new_ui_enabled', 'true');
    expect(isNewUiEnabled()).toBe(false);

    const { result } = renderHook(() => useNewUi());
    act(() => result.current[1](true));
    expect(result.current[0]).toBe(false);
  });
});
