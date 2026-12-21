import { describe, expect, it } from 'vitest';
import { commit, redo, startHistory, undo } from '../../src/core/history';

describe('historial', () => {
  it('deshace y rehace en orden, y en los extremos no hace nada', () => {
    let h = commit(commit(startHistory('a'), 'b', null, 0), 'c', null, 1);
    h = undo(h);
    expect(h.present).toBe('b');
    h = undo(undo(h));
    expect(h.present).toBe('a');
    h = redo(redo(redo(h)));
    expect(h.present).toBe('c');
  });

  it('un cambio nuevo borra lo que se podía rehacer', () => {
    const h = commit(undo(commit(startHistory('a'), 'b', null, 0)), 'z', null, 1);
    expect(redo(h).present).toBe('z');
    expect(undo(h).present).toBe('a');
  });

  it('los cambios seguidos de un mismo gesto son un solo paso', () => {
    let h = startHistory(0);
    for (let i = 1; i <= 20; i += 1) h = commit(h, i, 'size', i * 100);
    expect(undo(h).present).toBe(0);
    // Tras una pausa, o con otro control, empieza un paso nuevo.
    h = commit(h, 21, 'size', 5000);
    h = commit(h, 22, 'position', 5010);
    expect(undo(h).present).toBe(21);
    expect(undo(undo(h)).present).toBe(20);
  });

  it('después de deshacer, seguir con el mismo gesto no se come el paso', () => {
    let h = commit(startHistory(0), 1, 'size', 0);
    h = commit(undo(h), 2, 'size', 10);
    expect(undo(h).present).toBe(0);
  });

  it('un cambio que no cambia nada no crea un paso', () => {
    const h = startHistory('a');
    expect(commit(h, 'a', null, 0)).toBe(h);
  });
});
