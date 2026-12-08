const logoMimeTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml', 'image/avif'];
const logoDataPattern = /^data:image\/(?:png|jpe?g|webp|gif|svg\+xml|avif);base64,[a-z0-9+/=\s]+$/i;

export const logoFileAccept = logoMimeTypes.join(',');

export function logoImageSource(value: unknown): string | undefined {
  return typeof value === 'string' && logoDataPattern.test(value) ? value : undefined;
}

export async function readCompanyLogo(file: File): Promise<string> {
  if (!logoMimeTypes.includes(file.type.toLowerCase())) {
    throw new Error('Selecciona una imagen PNG, JPG, WebP, GIF, SVG o AVIF.');
  }
  if (file.size > 2 * 1024 * 1024) {
    throw new Error('El logotipo debe pesar 2 MB o menos.');
  }

  const source = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    const fail = () => reject(new Error('No se pudo leer el archivo del logotipo.'));
    reader.onload = () => {
      const data = logoImageSource(reader.result);
      if (data) resolve(data);
      else fail();
    };
    reader.onerror = fail;
    reader.onabort = fail;
    reader.readAsDataURL(file);
  });

  const image = new Image();
  image.src = source;
  try {
    await image.decode();
  } catch {
    throw new Error('La imagen del logotipo no se pudo abrir. Selecciona otro archivo.');
  }
  return source;
}

/** A local cache is only a hint. The server must confirm its exact content.
 * No insecure hash fallback: unsupported browsers simply download the logo. */
export async function companyLogoDigest(value:unknown):Promise<string|undefined>{
 const source=logoImageSource(value);
 if(!source||!globalThis.crypto?.subtle)return undefined;
 try{
  const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(source));
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
 }catch{return undefined;}
}
