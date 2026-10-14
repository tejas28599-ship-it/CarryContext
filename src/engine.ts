// The export engine: everything heavy (PDF, ZIP, renderers). The content script
// loads this on demand so chat pages stay fast; the Rebuild page imports it directly.
import { zipSync, type Zippable } from 'fflate';
import pdfMake from 'pdfmake/build/pdfmake';
import robotoVfs from 'pdfmake/build/vfs_fonts';
import monoTtf from '@expo-google-fonts/roboto-mono/400Regular/RobotoMono_400Regular.ttf';
import { buildExport, type ExportInput, type ExportOutput } from './core/pipeline';
import { downloadAssets } from './core/download';
import { readExport } from './core/rebuild';
import type { PdfEngine } from './render/pdf';
import { bytesToBase64 } from './core/util';

export { buildExport, downloadAssets, readExport };
export type { ExportInput, ExportOutput };

let fontsReady = false;
function setupFonts() {
  if (fontsReady) return;
  pdfMake.addVirtualFileSystem({ ...robotoVfs, 'RobotoMono-Regular.ttf': monoTtf });
  pdfMake.addFonts({
    Roboto: {
      normal: 'Roboto-Regular.ttf',
      bold: 'Roboto-Medium.ttf',
      italics: 'Roboto-Italic.ttf',
      bolditalics: 'Roboto-MediumItalic.ttf',
    },
    Mono: {
      normal: 'RobotoMono-Regular.ttf',
      bold: 'RobotoMono-Regular.ttf',
      italics: 'RobotoMono-Regular.ttf',
      bolditalics: 'RobotoMono-Regular.ttf',
    },
  });
  // Never let a chat's content make the PDF fetch anything from the network.
  pdfMake.setUrlAccessPolicy?.(() => false);
  fontsReady = true;
}

export const pdfEngine: PdfEngine = async (doc) => {
  setupFonts();
  const buf = await pdfMake.createPdf(doc as never).getBuffer();
  return new Uint8Array(buf);
};

/** PDF can embed PNG and JPEG only; convert anything else through a canvas. */
export async function imageToDataUrl(bytes: Uint8Array, mime: string): Promise<string | null> {
  const MAX = 1600;
  if ((mime === 'image/png' || mime === 'image/jpeg') && bytes.length < 4_000_000) {
    return `data:${mime};base64,${bytesToBase64(bytes)}`;
  }
  const blob = new Blob([bytes as BlobPart], { type: mime });
  let source: CanvasImageSource & { width: number; height: number };
  try {
    source = await createImageBitmap(blob);
  } catch {
    // SVG and some formats need an <img> to decode.
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      source = img;
    } catch {
      return null;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const scale = Math.min(1, MAX / Math.max(source.width || 1, source.height || 1));
  const w = Math.max(1, Math.round((source.width || 800) * scale));
  const h = Math.max(1, Math.round((source.height || 600) * scale));
  const canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext('2d');
  if (!g) return null;
  g.drawImage(source, 0, 0, w, h);
  const out = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.88 });
  return `data:image/jpeg;base64,${bytesToBase64(new Uint8Array(await out.arrayBuffer()))}`;
}

const STORED = /\.(png|jpe?g|gif|webp|avif|heic|mp4|webm|mov|mp3|m4a|ogg|zip|pdf|docx|xlsx|pptx)$/i;

/** Already-compressed media is stored as-is; text is compressed. */
export function zipFiles(files: Map<string, Uint8Array>, folder: string): Uint8Array {
  const tree: Zippable = {};
  for (const [path, data] of files) {
    tree[`${folder}/${path}`] = [data, { level: STORED.test(path) ? 0 : 6 }];
  }
  return zipSync(tree);
}

export function downloadFile(name: string, data: Uint8Array, mime: string) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
