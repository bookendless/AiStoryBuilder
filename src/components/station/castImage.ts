/**
 * 人物の画像を取り込む（今のキャラクター編集と同じ確かめ方：形式・大きさ・本当に画像か・圧縮）。
 */
import { IMAGE_CONFIG } from '../../constants/character';
import { compressImage } from '../../utils/performanceUtils';

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

const isRealImage = (file: Blob) =>
  new Promise<boolean>(resolve => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); resolve(true); };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(false); };
    img.src = url;
  });

const base64Bytes = (s: string) => (s.length * 3) / 4 - (s.match(/=*$/)?.[0].length ?? 0);

/** 取り込めれば data URL、だめなら理由を投げる */
export async function loadCharacterImage(file: File): Promise<string> {
  if (!IMAGE_CONFIG.ALLOWED_TYPES.includes(file.type as typeof IMAGE_CONFIG.ALLOWED_TYPES[number])) {
    throw new Error('JPEG・PNG・GIF・WebP の画像を選んでください');
  }
  if (file.size > IMAGE_CONFIG.MAX_SIZE_BYTES) throw new Error(`${IMAGE_CONFIG.MAX_SIZE_MB}MB以下の画像を選んでください`);
  if (!(await isRealImage(file))) throw new Error('画像として読めませんでした。別のファイルを選んでください');
  let url: string;
  try {
    url = await toDataUrl(await compressImage(file, IMAGE_CONFIG.MAX_WIDTH, IMAGE_CONFIG.MAX_HEIGHT, IMAGE_CONFIG.QUALITY));
  } catch {
    url = await toDataUrl(file);
  }
  if (base64Bytes(url) > IMAGE_CONFIG.MAX_SIZE_BYTES) throw new Error('画像が大きすぎます。別の画像を選んでください');
  return url;
}
