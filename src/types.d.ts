declare module '*.ttf' {
  const base64: string;
  export default base64;
}

declare module '*.css' {
  const css: string;
  export default css;
}

declare module 'turndown-plugin-gfm' {
  import type TurndownService from 'turndown';
  export const gfm: TurndownService.Plugin;
}

declare module 'pdfmake/build/pdfmake' {
  const pdfMake: {
    addVirtualFileSystem(vfs: Record<string, string>): void;
    addFonts(fonts: Record<string, Record<string, string>>): void;
    setUrlAccessPolicy?(cb: (url: string) => boolean): void;
    createPdf(doc: unknown): { getBuffer(): Promise<ArrayBuffer | Uint8Array> };
  };
  export default pdfMake;
}

declare module 'pdfmake/build/vfs_fonts' {
  const vfs: Record<string, string>;
  export default vfs;
}
