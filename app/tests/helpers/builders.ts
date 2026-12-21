// Constructores de datos de prueba. Datos sintéticos: ningún material real ni con derechos de autor.

import type { Idea, NewProjectInput, Transcript } from '../../src/core/types';

export function newProjectInput(overrides: Partial<NewProjectInput> = {}): NewProjectInput {
  return {
    name: 'Podcast ep 42',
    source: {
      kind: 'video',
      fileName: 'podcast_ep42.mp4',
      size: 1_500_000,
      duration: 4324,
      width: 1920,
      height: 1080,
    },
    settings: {
      language: 'auto',
      minLen: 20,
      maxLen: 60,
      style: 'auto',
      mode: 'heuristic',
      engine: 'local-tiny',
      ideaCount: 'auto',
    },
    ...overrides,
  };
}

export function makeIdea(projectId: string, n = 1, overrides: Partial<Idea> = {}): Idea {
  return {
    id: `idea-${projectId}-${n}`,
    projectId,
    start: n * 100,
    end: n * 100 + 40,
    title: `Idea ${n}`,
    hook: `Gancho ${n}`,
    why: ['Abre con una pregunta', 'Tiene una cifra concreta'],
    tags: ['gancho'],
    score: 80 + n,
    scoreBreakdown: { hook: 0.8, closing: 0.6 },
    status: 'new',
    origin: 'heuristic',
    ...overrides,
  };
}

export function makeTranscript(): Transcript {
  return {
    language: 'es',
    duration: 12,
    provider: 'prueba',
    createdAt: '2026-12-20T10:00:00.000Z',
    segments: [
      {
        id: 's1',
        start: 0,
        end: 3,
        text: 'Hola a todos.',
        words: [
          { text: 'Hola', start: 0, end: 0.5, confidence: 0.99 },
          { text: 'a', start: 0.5, end: 0.7 },
          { text: 'todos.', start: 0.7, end: 1.2 },
        ],
      },
    ],
  };
}

/**
 * Un "archivo enlazado" de mentira. Tiene que ser un objeto de datos simple (sin funciones) para poder
 * guardarse en IndexedDB, igual que lo exige un FileSystemFileHandle real al clonarse.
 */
export function fakeHandle(name = 'podcast_ep42.mp4'): FileSystemFileHandle {
  return { kind: 'file', name } as unknown as FileSystemFileHandle;
}
