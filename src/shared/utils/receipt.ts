export const mimeComprobanteDeReferencia = (url: string): string | undefined => {
  const dataMime = /^data:([^;,]+)/i.exec(url)?.[1]?.toLowerCase();
  if (dataMime) return dataMime;
  const ruta = url.split(/[?#]/, 1)[0].toLowerCase();
  if (/\.pdf$/.test(ruta)) return "application/pdf";
  if (/\.jpe?g$/.test(ruta)) return "image/jpeg";
  if (/\.png$/.test(ruta)) return "image/png";
  if (/\.webp$/.test(ruta)) return "image/webp";
  return undefined;
};

export const esComprobantePdf = (url: string, mimeType?: string): boolean => {
  const mime = mimeType?.split(";", 1)[0].trim().toLowerCase();
  if (mime) return mime === "application/pdf";
  return mimeComprobanteDeReferencia(url) === "application/pdf";
};
