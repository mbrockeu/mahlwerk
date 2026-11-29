// Photo recognition ON THE DEVICE (iOS app): the native side asks Apple's on-device model (bridge ops `capabilities` and `deviceVision`,
// ts/PORTING.md "App-Host"). The model's raw text is NOT trusted: it goes through the same reading as the answer of the server's image
// model (core/vision.ts parseMeal: JSON only, also from a ``` block, known fields only, numbers limited), so the page gets the same
// checked suggestion from both. Only `meal` is wired up so far.
import { HttpError, route, type Route } from '../core/http.ts';
import { dimensions, MAX_PIXELS } from '../core/imagesize.ts';
import * as vision from '../core/vision.ts';
import { toB64, errorText, type Bridge } from './bridge.ts';

export type VisionKind = 'meal' | 'recipe' | 'label';
export interface DeviceCapabilities { meal: boolean; recipe: boolean; label: boolean }
export interface DeviceVision { capabilities(): Promise<DeviceCapabilities>; meal(jpeg: Uint8Array, lang: string): Promise<ReturnType<typeof vision.parseMeal>> }

const NONE: DeviceCapabilities = { meal: false, recipe: false, label: false };
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_RAW_CHARS = 256 * 1024;
const TIMEOUT_MS = 90_000;

/** Ask the native side once what it can do; an older app without the op (or any failure) counts as "nothing". */
export function readCapabilities(bridge: Bridge): Promise<DeviceCapabilities> {
  return Promise.resolve().then(() => bridge({ op: 'capabilities' })).then((r) => {
    const d = r && typeof r === 'object' ? r.deviceVision : null;
    return d && typeof d === 'object' ? { meal: d.meal === true, recipe: d.recipe === true, label: d.label === true } : NONE;
  }, () => NONE);
}

/** The service in `ctx.services.deviceVision`. The capabilities are asked once (at the start) and kept. */
export function bridgeDeviceVision(bridge: Bridge): DeviceVision {
  const caps = readCapabilities(bridge);
  return {
    capabilities: () => caps,
    async meal(jpeg, lang) {
      let timer: ReturnType<typeof setTimeout>;
      let answer: any;
      try {
        const b64 = toB64(jpeg);
        answer = await Promise.race([
          bridge({ op: 'deviceVision', kind: 'meal', jpeg: b64, jpegB64: b64, lang: lang === 'de' ? 'de' : 'en' }),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new vision.VisionError('timeout')), TIMEOUT_MS); }),
        ]);
      } catch (e) {
        if (e instanceof vision.VisionError) throw e;
        console.warn('device vision failed:', errorText(e).slice(0, 80));
        throw new vision.VisionError('unavailable');
      } finally {
        clearTimeout(timer!);
      }
      if (!answer || typeof answer !== 'object' || answer.unavailable === true) throw new vision.VisionError('unavailable');
      const raw = typeof answer.text === 'string' ? answer.text : answer.text && typeof answer.text === 'object' ? JSON.stringify(answer.text) : null;
      if (raw === null || raw.length > MAX_RAW_CHARS) throw new vision.VisionError('unusable');
      return vision.parseMeal(raw); // throws VisionError('unusable') for broken JSON or nothing usable
    },
  };
}

const service = (ctx: { services: Record<string, unknown> }) => ctx.services.deviceVision as DeviceVision | undefined;

/** The app's own answers for `GET /vision/status` and `POST /vision/meal` (they replace the core routes: the server model is off there). */
export const DEVICE_VISION_ROUTES: Route[] = [
  route('GET', '/api/v1/vision/status', async (req) => {
    if (req.user!.via_token) throw new HttpError(403, 'not available with an access token');
    const c = (await service(req.ctx)?.capabilities()) ?? NONE;
    const kinds = (['meal'] as VisionKind[]).filter((k) => c[k]); // only meal is wired up so far
    return { enabled: kinds.length > 0, configured: kinds.length > 0, ready: kinds.length > 0, per_hour: 0, kinds, on_device: true };
  }),
  route('POST', '/api/v1/vision/meal', async (req) => {
    const svc = service(req.ctx);
    if (!svc || !(await svc.capabilities()).meal) throw new HttpError(404, 'photo recognition is not available on this device');
    const image = req.body instanceof Uint8Array ? req.body : new Uint8Array();
    if (!image.length) throw new HttpError(422, 'empty body');
    if (image.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'image too large');
    if (image[0] !== 0xff || image[1] !== 0xd8) throw new HttpError(422, 'the image must be a JPEG file');
    const size = dimensions(image);
    if (size === null) throw new HttpError(422, 'the image must be a JPEG file');
    if (size[0] * size[1] > MAX_PIXELS) throw new HttpError(413, 'image has too many pixels');
    const lang = req.query.get('lang') === 'de' ? 'de' : 'en';
    try {
      return await svc.meal(image, lang);
    } catch (e) {
      if (!(e instanceof vision.VisionError)) throw e;
      // unavailable and unusable -> 502 (the page says the model gave no usable answer, with "Try again"), timeout -> 504
      throw new HttpError(e.kind === 'timeout' ? 504 : e.kind === 'busy' ? 429 : 502, e.message);
    }
  }),
];
