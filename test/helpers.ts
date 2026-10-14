import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Loaded } from '../src/adapters/types';
import { bytesToBase64 } from '../src/core/util';
import type { PdfEngine } from '../src/render/pdf';

const require = createRequire(import.meta.url);
const root = join(import.meta.dirname, '..');

export const fixture = <T>(name: string): T => JSON.parse(readFileSync(join(root, 'test/fixtures', name), 'utf8')) as T;

// 1×1 transparent PNG
export const PNG = Uint8Array.from(
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'),
);

export const fakeLoader = (data: Uint8Array | string, mime?: string) => async (): Promise<Loaded> => ({
  data: typeof data === 'string' ? new TextEncoder().encode(data) : data,
  mime,
});

let pdfmake: any;
export const nodePdfEngine: PdfEngine = async (doc) => {
  if (!pdfmake) {
    pdfmake = require('pdfmake');
    const roboto = join(root, 'node_modules/pdfmake/fonts/Roboto');
    const mono = join(root, 'node_modules/@expo-google-fonts/roboto-mono/400Regular/RobotoMono_400Regular.ttf');
    pdfmake.setFonts({
      Roboto: {
        normal: `${roboto}/Roboto-Regular.ttf`,
        bold: `${roboto}/Roboto-Medium.ttf`,
        italics: `${roboto}/Roboto-Italic.ttf`,
        bolditalics: `${roboto}/Roboto-MediumItalic.ttf`,
      },
      Mono: { normal: mono, bold: mono, italics: mono, bolditalics: mono },
    });
    pdfmake.setUrlAccessPolicy(() => false);
    pdfmake.setLocalAccessPolicy(() => true);
  }
  const buf = await pdfmake.createPdf(doc).getBuffer();
  return new Uint8Array(buf);
};

export const nodeImageToDataUrl = async (bytes: Uint8Array, mime: string) =>
  mime === 'image/png' || mime === 'image/jpeg' ? `data:${mime};base64,${bytesToBase64(bytes)}` : null;

const LIBS: Record<string, string> = {
  'react.production.min.js': 'node_modules/react/umd/react.production.min.js',
  'react-dom.production.min.js': 'node_modules/react-dom/umd/react-dom.production.min.js',
  'tailwind.js': 'node_modules/@tailwindcss/browser/dist/index.global.js',
  'mermaid.min.js': 'node_modules/mermaid/dist/mermaid.min.js',
};
export const loadLib = async (file: string) => new Uint8Array(readFileSync(join(root, LIBS[file])));
