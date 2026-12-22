import type { MeasureText } from '@/core/render/ass';

/**
 * Mide textos con la DM Sans ExtraBold que ya usa la página, para calcular la caja del gancho. Es el mismo diseño que
 * el archivo que recibe ffmpeg, así que los anchos coinciden.
 */
export async function loadTextMeasure(text: string): Promise<MeasureText> {
  const size = 100;
  const font = `800 ${size}px "DM Sans"`;
  await document.fonts.load(font, text);
  const context = document.createElement('canvas').getContext('2d');
  if (!context) throw new Error('El navegador no pudo crear un lienzo para medir el texto');
  context.font = font;
  return (value) => context.measureText(value).width / size;
}
