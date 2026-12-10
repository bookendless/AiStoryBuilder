import { describe, expect, it } from 'vitest';
import { applyDelta, deriveNarrativeState, emptyDelta, emptyState, validateDelta } from '../../services/narrative/state';
import { isMemory } from '../../services/narrative/codec';
import { parseNarrativeDelta } from '../../services/narrative/extract';
import { accessFor, derivePerspective } from '../../services/narrative/perspective';
import { buildPerspectiveMemory, perspectiveLabel } from '../../services/narrative/perspectivePrompt';
import { buildNarrativeExtractionPrompt, NARRATIVE_PROMPT_VERSION } from '../../services/prompts/narrative';
import type { EventAccess, NarrativeDelta, NarrativeMemory, PastEvent } from '../../types/narrative';
import type { Project } from '../../types/project';
import { accept, narrativeProject, source } from './narrativeFixtures';

/** アキ(a)・ハル(b)・ミオ(c) の3人と3章 */
function cast(): Project {
  const p = narrativeProject();
  p.characters.push({ id: 'b', name: 'ハル', role: '', appearance: '', personality: '', background: '' }, { id: 'c', name: 'ミオ', role: '', appearance: '', personality: '', background: '' });
  return p;
}
function event(p: Project, chapterId: string, id: string, description: string, knownBy?: EventAccess[], extra: Partial<PastEvent> = {}): PastEvent {
  return { id, source: source(p, chapterId), warnings: [], description, characterIds: [], ...(knownBy ? { knownBy } : {}), ...extra };
}
const events = (...list: PastEvent[]): NarrativeDelta => ({ ...emptyDelta(), addEvents: list });

describe('event access in narrative state', () => {
  it('loads records written before access tracking and keeps their state valid', () => {
    let p = cast();
    const legacy = { characterChanges: [], addEvents: [event(p, 'c1', 'e1', '鍵の受け渡し', undefined, { characterIds: ['a'] })], addRequirements: [], transitionRequirements: [] } as NarrativeDelta;
    p = accept(p, 'c1', legacy);
    // 旧バージョンが保存したレコードには addEventAccess が無い
    const loaded = JSON.parse(JSON.stringify(p.narrativeMemory)) as NarrativeMemory;
    delete loaded.records[0].delta.addEventAccess;
    expect(isMemory(loaded)).toBe(true);
    expect(deriveNarrativeState({ ...p, narrativeMemory: loaded }, 'c2').reason).toBeUndefined();
  });
  it('records later learning and keeps the strongest route per person', () => {
    const p = cast();
    let state = applyDelta(emptyState(), events(event(p, 'c1', 'e1', '鍵の受け渡し', [{ characterId: 'a', mode: 'witnessed' }])));
    const learn = (characterId: string, mode: EventAccess['mode']): NarrativeDelta => ({ ...emptyDelta(), addEventAccess: [{ id: `${characterId}:${mode}`, source: source(p, 'c2'), warnings: [], eventId: 'e1', access: { characterId, mode, fromCharacterId: 'a' } }] });
    state = applyDelta(state, learn('b', 'told'));
    state = applyDelta(state, learn('a', 'told'));
    state = applyDelta(state, learn('b', 'witnessed'));
    expect(state.events[0].knownBy).toEqual([{ characterId: 'a', mode: 'witnessed' }, { characterId: 'b', mode: 'witnessed', fromCharacterId: 'a' }]);
    expect(() => applyDelta(state, { ...emptyDelta(), addEventAccess: [{ ...learn('c', 'told').addEventAccess![0], eventId: 'missing' }] })).toThrow();
  });
  it('keeps legacy witnesses when someone later learns an old event', () => {
    const p = cast();
    let state = applyDelta(emptyState(), events(event(p, 'c1', 'e1', '鍵の受け渡し', undefined, { characterIds: ['a'] })));
    state = applyDelta(state, { ...emptyDelta(), addEventAccess: [{ id: 'l', source: source(p, 'c2'), warnings: [], eventId: 'e1', access: { characterId: 'b', mode: 'told' } }] });
    expect(accessFor(state.events[0], 'a')).toEqual({ mode: 'witnessed' });
    expect(accessFor(state.events[0], 'b')).toEqual({ mode: 'told' });
  });
  it('rejects unknown people and duplicate entries in knownBy', () => {
    const p = cast();
    expect(validateDelta(events(event(p, 'c1', 'e1', 'x', [{ characterId: 'zz', mode: 'witnessed' }])), p, emptyState(), 'c1').join()).toContain('無効');
    expect(validateDelta(events(event(p, 'c1', 'e1', 'x', [{ characterId: 'a', mode: 'witnessed' }, { characterId: 'a', mode: 'told' }])), p, emptyState(), 'c1').join()).toContain('重複');
    expect(validateDelta(events(event(p, 'c1', 'e1', 'x', [{ characterId: 'a', mode: 'told', fromCharacterId: 'b' }])), p, emptyState(), 'c1')).toEqual([]);
  });
});

describe('extraction of who knows what', () => {
  it('parses knownBy, isPublic and later learning; drops unusable references', () => {
    const p = cast();
    const state = applyDelta(emptyState(), events(event(p, 'c1', 'old', '古い出来事', [{ characterId: 'a', mode: 'witnessed' }])));
    const raw = JSON.stringify({
      ...emptyDelta(),
      addEvents: [
        { description: '鍵を渡した', characterIds: ['a'], knownBy: [{ characterId: 'a', mode: 'witnessed' }, { characterId: 'ghost', mode: 'witnessed' }], quote: '鍵を渡した。', interpretation: 'fact' },
        { description: '森へ移動した', characterIds: ['a'], isPublic: true, quote: 'アキは森へ移動した。', interpretation: 'fact' },
      ],
      addEventAccess: [
        { eventId: 'old', characterId: 'b', mode: 'told', fromCharacterId: 'a', quote: '鍵を渡した。', interpretation: 'fact' },
        { eventId: 'old', characterId: 'a', mode: 'told', quote: '鍵を渡した。', interpretation: 'fact' },
        { eventId: 'missing', characterId: 'b', mode: 'told', quote: '鍵を渡した。', interpretation: 'fact' },
      ],
    });
    const delta = parseNarrativeDelta(raw, p, 'c2', state, 0, p.chapters[1].draft!.length);
    expect(delta.addEvents[0].knownBy).toEqual([{ characterId: 'a', mode: 'witnessed' }]);
    expect(delta.addEvents[0].warnings.join()).toContain('未登録');
    expect(delta.addEvents[1].isPublic).toBe(true);
    expect(delta.addEventAccess).toHaveLength(1);
    expect(delta.addEventAccess![0].access).toEqual({ characterId: 'b', mode: 'told', fromCharacterId: 'a' });
  });
  it('still accepts a response without addEventAccess and flags events nobody knows', () => {
    const p = cast();
    const raw = JSON.stringify({ characterChanges: [], addRequirements: [], transitionRequirements: [], addEvents: [{ description: '鍵を受け取った', characterIds: [], quote: 'アキは鍵を受け取った。', interpretation: 'fact' }] });
    const delta = parseNarrativeDelta(raw, p, 'c1', emptyState(), 0, p.chapters[0].draft!.length);
    expect(delta.addEventAccess).toEqual([]);
    expect(delta.addEvents[0].warnings.join()).toContain('知っている人物');
  });
  it('shows earlier events to the extractor so later learning can be recorded', () => {
    const p = cast();
    const state = applyDelta(emptyState(), events(event(p, 'c1', 'old', '古い出来事', [{ characterId: 'a', mode: 'witnessed' }])));
    const prompt = buildNarrativeExtractionPrompt(p, 'c2', state, '本文');
    expect(prompt).toContain('"id":"old"');
    expect(prompt).toContain('addEventAccess');
    expect(NARRATIVE_PROMPT_VERSION).toBe(2);
  });
});

describe('perspective-bounded memory', () => {
  /** 第1章: アキだけが見た秘密・全員が知る祭り・ハルの旧データ出来事 / 第2章: ハルがアキから聞く / 第3章: 未来の出来事 */
  function story(): Project {
    let p = cast();
    p = accept(p, 'c1', events(
      event(p, 'c1', 'secret', 'アキが金庫の暗証番号を見た', [{ characterId: 'a', mode: 'witnessed' }]),
      event(p, 'c1', 'fest', '港で祭りが開かれた', [], { isPublic: true }),
      event(p, 'c1', 'legacy', 'ハルが手紙を燃やした', undefined, { characterIds: ['b'] }),
    ));
    p = accept(p, 'c2', { ...emptyDelta(), addEventAccess: [{ id: 'learn', source: source(p, 'c2'), warnings: [], eventId: 'secret', access: { characterId: 'b', mode: 'told', fromCharacterId: 'a' } }] });
    p = accept(p, 'c3', events(event(p, 'c3', 'future', '後続章だけの秘密', [{ characterId: 'a', mode: 'witnessed' }, { characterId: 'b', mode: 'witnessed' }, { characterId: 'c', mode: 'witnessed' }])));
    return p;
  }
  it('gives each person only what they witnessed, heard, or is common knowledge', () => {
    const p = story();
    const mio = derivePerspective(p, 'c', 'c2');
    expect(mio.status).toBe('ok');
    expect(mio.events.map(e => [e.event.id, e.mode])).toEqual([['fest', 'public']]);
    expect(mio.hiddenCount).toBe(2);
    const hal = derivePerspective(p, 'b', 'c1');
    expect(hal.events.map(e => [e.event.id, e.mode])).toEqual([['fest', 'public'], ['legacy', 'legacy']]);
    expect(derivePerspective(p, 'b', 'c2').events.find(e => e.event.id === 'secret')).toMatchObject({ mode: 'told', fromCharacterId: 'a' });
  });
  it('never puts the content of unknown or later events into the prompt', () => {
    const p = story();
    const { memory, excerpt } = buildPerspectiveMemory(p, derivePerspective(p, 'c', 'c2'));
    const text = memory + excerpt;
    for (const leaked of ['暗証番号', '手紙を燃やした', '後続章だけの秘密']) expect(text).not.toContain(leaked);
    expect(text).toContain('港で祭りが開かれた');
    expect(memory).toContain('2件');
    const hal = buildPerspectiveMemory(p, derivePerspective(p, 'b', 'c2')).memory;
    expect(hal).toContain('人から聞いたこと');
    expect(hal).toContain('アキから聞いた');
    expect(hal).not.toContain('後続章だけの秘密');
  });
  it('falls back to the last confirmed chapter, and to no limits when nothing is confirmed', () => {
    const p = story();
    p.chapters[1].draft = '書き直した第二章。';
    const partial = derivePerspective(p, 'b', 'c3');
    expect(partial.status).toBe('partial');
    expect(partial.throughChapterId).toBe('c1');
    expect(partial.events.some(e => e.event.id === 'secret')).toBe(false);
    expect(perspectiveLabel(p, partial)).toContain('第1章');
    expect(perspectiveLabel(p, partial)).toContain('第2章');
    p.chapters[0].draft = '書き直した第一章。';
    expect(derivePerspective(p, 'b', 'c3').status).toBe('unavailable');
    p.narrativeMemory!.enabled = false;
    expect(derivePerspective(p, 'b', 'c3').status).toBe('off');
  });
  it('treats legacy events as witnessed only by their related people', () => {
    const p = cast();
    const legacy = event(p, 'c1', 'e', 'x', undefined, { characterIds: ['a'] });
    expect(accessFor(legacy, 'a')).toEqual({ mode: 'legacy' });
    expect(accessFor(legacy, 'b')).toBeNull();
    expect(accessFor({ ...legacy, knownBy: [] }, 'a')).toBeNull();
  });
  it('trims quotes, then the oldest events, but keeps the current self and what is unknown', () => {
    let p = cast();
    const many = Array.from({ length: 60 }, (_, i) => event(p, 'c1', `e${i}`, `出来事${i}`.padEnd(80, '。'), [{ characterId: 'a', mode: 'witnessed' }]));
    p = accept(p, 'c1', events(...many));
    const memory = buildPerspectiveMemory(p, derivePerspective(p, 'a', 'c1'), 3000).memory;
    expect(memory.length).toBeLessThanOrEqual(3000);
    expect(memory).toContain('いまのあなた');
    expect(memory).toContain('あなたが知らないこと');
    expect(memory).toContain('出来事59');
    expect(memory).not.toContain('出来事0。');
    expect(memory).toContain('古い記憶');
  });
  it('excerpts only scenes around what the person was involved in', () => {
    let p = cast();
    p.chapters[0].draft = 'アキは鍵を受け取った。' + '風。'.repeat(400) + 'ミオだけが真相を知った。';
    p = accept(p, 'c1', events(
      { ...event(p, 'c1', 'k', '鍵', [{ characterId: 'a', mode: 'witnessed' }]), source: source(p, 'c1', 'アキは鍵を受け取った。') },
      { ...event(p, 'c1', 't', '真相', [{ characterId: 'c', mode: 'witnessed' }]), source: source(p, 'c1', 'ミオだけが真相を知った。') },
    ));
    const { excerpt } = buildPerspectiveMemory(p, derivePerspective(p, 'a', 'c1'));
    expect(excerpt).toContain('アキは鍵を受け取った。');
    expect(excerpt).not.toContain('真相');
  });
  it('does not pull an adjacent unseen sentence into the excerpt', () => {
    let p = cast();
    p.chapters[0].draft = '港は静かだった。アキは鍵を受け取った。そのころミオは証拠を隠した。';
    p = accept(p, 'c1', events(
      { ...event(p, 'c1', 'k', '鍵', [{ characterId: 'a', mode: 'witnessed' }]), source: source(p, 'c1', '鍵を受け取った') },
      { ...event(p, 'c1', 'h', '証拠隠し', [{ characterId: 'c', mode: 'witnessed' }]), source: source(p, 'c1', 'そのころミオは証拠を隠した。') },
    ));
    const { excerpt } = buildPerspectiveMemory(p, derivePerspective(p, 'a', 'c1'));
    expect(excerpt).toBe('アキは鍵を受け取った。');
  });
});
