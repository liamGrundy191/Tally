import { describe, expect, it } from 'vitest';
import { boxesFor, onBoxList, parseList } from '../index.ts';

describe('a box list (D66, D79)', () => {
  const list = (text: string, kind: 'box' | 'workplace') => {
    const r = parseList(kind, text);
    if (!r.ok) throw new Error(r.problem);
    return r.entries;
  };
  const workplaces = list('משק ברזלי = Barzilai Farm\nבית הדר', 'workplace');
  const rate57 = list('Avi Cohen = משק ברזלי = בית הדר', 'box');

  it('keeps the English name first and the places after it', () => {
    expect(rate57).toEqual([{ name: 'Avi Cohen', spellings: ['משק ברזלי', 'בית הדר'] }]);
  });

  it('matches the name and one of its places, as grouping compares them', () => {
    expect(onBoxList(rate57, workplaces, 'avi  cohen', 'משק ברזלי')).toBe(true);
    expect(onBoxList(rate57, workplaces, 'Avi Cohen', 'בית הדר')).toBe(true);
    // The place's English spelling on the workplace list is the same place.
    expect(onBoxList(rate57, workplaces, 'Avi Cohen', 'Barzilai Farm')).toBe(true);
  });

  it('does not match the same name at another place, another name, or nothing', () => {
    expect(onBoxList(rate57, workplaces, 'Avi Cohen', 'חוות גולן')).toBe(false);
    expect(onBoxList(rate57, workplaces, 'Avi Levi', 'משק ברזלי')).toBe(false);
    expect(onBoxList(rate57, workplaces, '', 'משק ברזלי')).toBe(false);
    expect(onBoxList([], workplaces, 'Avi Cohen', 'משק ברזלי')).toBe(false);
  });
});

describe('boxesFor (D79)', () => {
  const workplaces = [{ name: 'קנטה', spellings: ['Zoot'] }];
  const boxes = [
    { id: 'm', entries: [{ name: 'Dana', spellings: ['Zoot'] }] },
    {
      id: '57',
      entries: [
        { name: 'Dana', spellings: ['קנטה'] },
        { name: 'Avi', spellings: ['קנטה'] },
      ],
    },
  ];

  it('lists every box whose list has the worker at the place, in order', () => {
    expect(boxesFor(boxes, workplaces, 'dana', 'קנטה').map((b) => b.id)).toEqual(['m', '57']);
    expect(boxesFor(boxes, workplaces, 'Avi', 'zoot').map((b) => b.id)).toEqual(['57']);
    expect(boxesFor(boxes, workplaces, 'Noa', 'קנטה')).toEqual([]);
  });

  it('asks for either place when two places share a spelling, never only the first (D82)', () => {
    const shared = [...workplaces, { name: 'זוט', spellings: ['Zoot'] }];
    expect(boxesFor(boxes, shared, 'Avi', 'Zoot').map((b) => b.id)).toEqual(['57']);
    expect(boxesFor(boxes, shared, 'Dana', 'זוט').map((b) => b.id)).toEqual(['m']);
    expect(boxesFor(boxes, shared, 'Avi', 'זוט')).toEqual([]);
  });
});
