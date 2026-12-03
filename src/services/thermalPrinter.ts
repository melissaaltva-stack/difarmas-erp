import { supabase } from './supabaseClient';

type QzApi = {
  security: {
    setSignatureAlgorithm: (algorithm: 'SHA512') => void;
    setCertificatePromise: (callback: (resolve: (certificate: string) => void, reject: (reason: unknown) => void) => void) => void;
    setSignaturePromise: (callback: (toSign: string) => (resolve: (signature: string) => void, reject: (reason: unknown) => void) => void) => void;
  };
  websocket: {
    isActive: () => boolean;
    connect: (options?: { retries?: number; delay?: number }) => Promise<unknown>;
  };
  printers: {
    getDefault: () => Promise<string>;
    find: () => Promise<string[]>;
  };
  configs: {
    create: (printer: string, options: Record<string, unknown>) => unknown;
  };
  print: (config: unknown, data: unknown[]) => Promise<unknown>;
};

let qzPromise: Promise<QzApi> | null = null;

async function loadQz(): Promise<QzApi> {
  if (!qzPromise) {
    qzPromise = import('qz-tray').then(module => {
      const loaded = module as unknown as { default?: unknown };
      return (loaded.default ?? module) as QzApi;
    }).catch(error => {
      qzPromise = null;
      throw error;
    });
  }
  return qzPromise;
}

async function getAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) return null;
  return data.session?.access_token ?? null;
}

async function configureSigning(qz: QzApi, token: string | null): Promise<boolean> {
  if (!token) return false;

  const certificateResponse = await fetch('/api/qz-certificate', {
    method: 'GET',
    cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token },
  });

  // When the signing key pair has not been configured yet, QZ Tray can still
  // connect in its normal permission-prompt mode. Silent printing is enabled
  // automatically once the certificate/private key are configured on Vercel.
  if (certificateResponse.status === 404 || certificateResponse.status === 503) return false;
  if (!certificateResponse.ok) {
    throw new Error('No se pudo validar el permiso de impresión. Inicia sesión de nuevo y vuelve a intentarlo.');
  }

  const payload = await certificateResponse.json() as { certificate?: string };
  if (!payload.certificate) throw new Error('El certificado de impresión directa no está configurado correctamente.');

  qz.security.setCertificatePromise((resolve, reject) => {
    if (payload.certificate) resolve(payload.certificate);
    else reject(new Error('No se recibió el certificado de QZ Tray.'));
  });

  qz.security.setSignatureAlgorithm('SHA512');
  qz.security.setSignaturePromise(toSign => (resolve, reject) => {
    fetch('/api/qz-sign', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ request: toSign }),
    }).then(async response => {
      if (!response.ok) throw new Error('No se pudo firmar la solicitud de impresión.');
      const result = await response.json() as { signature?: string };
      if (!result.signature) throw new Error('El servidor no devolvió la firma de impresión.');
      resolve(result.signature);
    }).catch(reject);
  });

  return true;
}

function measureReceiptHeightMm(html: string): Promise<number> {
  return new Promise(resolve => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.title = 'Medición de ticket térmico';
    iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:80mm;height:300mm;border:0;visibility:hidden;pointer-events:none;';
    let finished = false;

    const finish = (height: number) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(fallbackTimer);
      iframe.remove();
      resolve(height);
    };

    const fallbackTimer = window.setTimeout(() => finish(140), 3000);
    iframe.onload = async () => {
      try {
        const doc = iframe.contentDocument;
        if (!doc) return finish(140);
        await Promise.all(Array.from(doc.images).map(image => image.complete
          ? Promise.resolve()
          : new Promise<void>(done => {
              image.onload = () => done();
              image.onerror = () => done();
            })));

        const receipt = doc.querySelector<HTMLElement>('.receipt');
        if (!receipt) return finish(140);
        const heightMm = Math.ceil(receipt.getBoundingClientRect().height * 25.4 / 96 + 5);
        finish(Math.max(55, Math.min(1500, heightMm)));
      } catch {
        finish(140);
      }
    };

    iframe.srcdoc = html;
    document.body.appendChild(iframe);
  });
}

export async function getThermalPrinters(): Promise<{ printers: string[]; defaultPrinter: string }> {
  const qz = await loadQz();
  await configureSigning(qz, await getAccessToken());
  if (!qz.websocket.isActive()) await qz.websocket.connect({ retries: 5, delay: 1 });
  const [printers, defaultPrinter] = await Promise.all([
    qz.printers.find(),
    qz.printers.getDefault().catch(() => ''),
  ]);
  return { printers, defaultPrinter };
}

async function resolvePrinter(qz: QzApi, preferredPrinter?: string): Promise<string> {
  const printers = await qz.printers.find();
  const selected = preferredPrinter?.trim();
  if (selected) {
    if (!printers.includes(selected)) throw new Error('La impresora seleccionada «' + selected + '» no está disponible. Revisa su conexión o Configuración > Sistema. No se envió a otra impresora.');
    return selected;
  }
  const fallback = await qz.printers.getDefault().catch(() => '');
  if (fallback && printers.includes(fallback)) return fallback;
  throw new Error('No hay una impresora predeterminada disponible. Selecciona una impresora en Configuración > Sistema.');
}

export async function printThermalReceipt(html: string, invoiceNumber: string, preferredPrinter?: string, copies = 1): Promise<{ printer: string; signed: boolean }> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('La impresión directa solo está disponible desde el navegador de la computadora.');
  }

  const [qz, token] = await Promise.all([loadQz(), getAccessToken()]);
  const signed = await configureSigning(qz, token);

  if (!qz.websocket.isActive()) {
    await qz.websocket.connect({ retries: 5, delay: 1 });
  }

  const printer = await resolvePrinter(qz, preferredPrinter);

  const pageHeightMm = await measureReceiptHeightMm(html);
  const pageHtml = html.replace(
    /@page\{size:80mm\s+200mm;margin:0\}/,
    '@page{size:80mm ' + pageHeightMm + 'mm;margin:0}',
  );
  const config = qz.configs.create(printer, {
    units: 'mm',
    size: { width: 80, height: pageHeightMm },
    margins: 0,
    orientation: 'portrait',
    scaleContent: false,
    colorType: 'grayscale',
    copies,
    jobName: 'Factura ' + (invoiceNumber || ''),
  });

  await qz.print(config, [{
    type: 'pixel',
    format: 'html',
    flavor: 'plain',
    data: pageHtml,
    options: {
      pageWidth: 80 / 25.4,
      pageHeight: pageHeightMm / 25.4,
    },
  }]);

  return { printer, signed };
}

/** Sends the configured sheet layout to the explicitly selected Windows queue. */
export async function printLetterInvoice(
  html: string, title: string, preferredPrinter: string,
  paper: 'carta' | 'A4' | 'A5', orientation: 'portrait' | 'landscape', margin: number, copies = 1,
): Promise<{ printer: string; signed: boolean }> {
  const [qz, token] = await Promise.all([loadQz(), getAccessToken()]);
  const signed = await configureSigning(qz, token);
  if (!qz.websocket.isActive()) await qz.websocket.connect({ retries: 5, delay: 1 });
  const printer = await resolvePrinter(qz, preferredPrinter);
  const sizes = { carta: {width:215.9,height:279.4}, A4: {width:210,height:297}, A5: {width:148,height:210} };
  const size = sizes[paper];
  const width = orientation === 'landscape' ? size.height : size.width;
  // QZ supplies the page margins. Do not add the preview's screen padding a second time.
  const pageHtml = html.replace(/@media screen\{body\{[^}]*\}\}/g, '')
    .replace(/@page\{[^}]*\}/, '@page{margin:0}');
  const config = qz.configs.create(printer, {
    units:'mm', size, margins:margin, orientation, scaleContent:false, copies,
    jobName:title,
  });
  await qz.print(config, [{
    type:'pixel', format:'html', flavor:'plain', data:pageHtml,
    options:{pageWidth:(width-2*margin)/25.4},
  }]);
  return {printer,signed};
}
