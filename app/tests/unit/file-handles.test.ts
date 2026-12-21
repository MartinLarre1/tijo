import { describe, expect, it } from 'vitest';
import { resolveHandle, type FileHandleLike } from '../../src/storage/file-handles';

const file = new File(['contenido'], 'video.mp4', { type: 'video/mp4' });

function handle(overrides: Partial<FileHandleLike> = {}): FileHandleLike {
  return { name: 'video.mp4', getFile: () => Promise.resolve(file), ...overrides };
}

describe('resolveHandle', () => {
  it('sin archivo enlazado: hay que volver a elegirlo', async () => {
    expect(await resolveHandle(undefined)).toEqual({ status: 'unsupported' });
    expect(await resolveHandle({} as FileHandleLike)).toEqual({ status: 'unsupported' });
  });

  it('con permiso concedido devuelve el archivo', async () => {
    const result = await resolveHandle(
      handle({ queryPermission: () => Promise.resolve('granted') }),
    );
    expect(result).toEqual({ status: 'ok', file });
  });

  it('sin API de permisos, intenta leer directamente', async () => {
    expect(await resolveHandle(handle())).toEqual({ status: 'ok', file });
  });

  it('si el permiso está pendiente, lo pide; si lo conceden, devuelve el archivo', async () => {
    let asked = 0;
    const result = await resolveHandle(
      handle({
        queryPermission: () => Promise.resolve('prompt'),
        requestPermission: () => {
          asked += 1;
          return Promise.resolve('granted');
        },
      }),
    );
    expect(asked).toBe(1);
    expect(result.status).toBe('ok');
  });

  it('si no conceden el permiso: "denied" y no intenta leer el archivo', async () => {
    let read = 0;
    const result = await resolveHandle(
      handle({
        getFile: () => {
          read += 1;
          return Promise.resolve(file);
        },
        queryPermission: () => Promise.resolve('prompt'),
        requestPermission: () => Promise.resolve('denied'),
      }),
    );
    expect(result).toEqual({ status: 'denied' });
    expect(read).toBe(0);
  });

  it('permiso denegado de entrada y sin forma de pedirlo: "denied"', async () => {
    expect(
      await resolveHandle(handle({ queryPermission: () => Promise.resolve('denied') })),
    ).toEqual({
      status: 'denied',
    });
  });

  it('si el archivo ya no está (movido o borrado): "missing"', async () => {
    const result = await resolveHandle(
      handle({ getFile: () => Promise.reject(new DOMException('no está', 'NotFoundError')) }),
    );
    expect(result).toEqual({ status: 'missing' });
  });

  it('si leerlo no está permitido: "denied"', async () => {
    const result = await resolveHandle(
      handle({ getFile: () => Promise.reject(new DOMException('no', 'NotAllowedError')) }),
    );
    expect(result).toEqual({ status: 'denied' });
  });
});

describe('resolveHandle sin interacción (al cargar la página)', () => {
  const quiet = { interactive: false };

  it('con permiso ya concedido devuelve el archivo sin preguntar nada', async () => {
    let asked = 0;
    const result = await resolveHandle(
      handle({
        queryPermission: () => Promise.resolve('granted'),
        requestPermission: () => {
          asked += 1;
          return Promise.resolve('granted');
        },
      }),
      quiet,
    );
    expect(result).toEqual({ status: 'ok', file });
    expect(asked).toBe(0);
  });

  it('con el permiso pendiente NO lo pide: avisa que hace falta un clic', async () => {
    let asked = 0;
    let read = 0;
    const result = await resolveHandle(
      handle({
        getFile: () => {
          read += 1;
          return Promise.resolve(file);
        },
        queryPermission: () => Promise.resolve('prompt'),
        requestPermission: () => {
          asked += 1;
          return Promise.resolve('granted');
        },
      }),
      quiet,
    );
    expect(result).toEqual({ status: 'needsPermission' });
    expect(asked).toBe(0);
    expect(read).toBe(0);
  });

  it('con el permiso denegado: "denied"', async () => {
    const result = await resolveHandle(
      handle({ queryPermission: () => Promise.resolve('denied') }),
      quiet,
    );
    expect(result).toEqual({ status: 'denied' });
  });

  it('si consultar el permiso lanza un error, no revienta: "unsupported"', async () => {
    const result = await resolveHandle(
      handle({ queryPermission: () => Promise.reject(new Error('handle de otra sesión')) }),
      quiet,
    );
    expect(result).toEqual({ status: 'unsupported' });
  });

  it('también en modo interactivo, un permiso que lanza un error no revienta', async () => {
    const result = await resolveHandle(
      handle({ queryPermission: () => Promise.reject(new Error('roto')) }),
    );
    expect(result).toEqual({ status: 'unsupported' });
  });
});
