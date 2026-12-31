import {
  LAB_SECURITY_LIMITS,
  validateLabPortableBundle,
  type LabPortableBundle,
} from './lab-schema.ts';
import { validateStudioGlb } from './lab-studio-glb.ts';

export { MAX_LAB_MODEL_BYTES } from './lab-studio-glb.ts';

export type LabWorkKind = 'model' | 'scene' | 'bundle';
export type LabScenePayload = {
  shape: 'wave' | 'knot';
  color: string;
  amplitude: number;
  frequency: number;
};
export type LabWorkPayloads = {
  model: string;
  scene: LabScenePayload;
  bundle: LabPortableBundle & { sourceKind: 'community' };
};

type WorkMetadata = {
  title: string;
  /** Self-attributed display name supplied by the publisher. */
  author: string;
  description: string;
};
export type LabWorkSummary = WorkMetadata & { id: string; kind: LabWorkKind; createdAt: string };
export type LabWorkInput = {
  [K in LabWorkKind]: WorkMetadata & { kind: K; payload: LabWorkPayloads[K] };
}[LabWorkKind];
export type LabWork = LabWorkInput & Pick<LabWorkSummary, 'id' | 'createdAt'>;
export type LabStudioValidation<T> = { ok: true; data: T } | { ok: false; error: string };

export const LAB_WORK_METADATA_LIMITS = {
  title: LAB_SECURITY_LIMITS.MAX_TITLE_LENGTH,
  author: 48,
  description: LAB_SECURITY_LIMITS.MAX_DESCRIPTION_LENGTH,
} as const;

export function isLabWorkId(id: unknown): id is string {
  return typeof id === 'string' && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(id);
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function kind(value: unknown): value is LabWorkKind {
  return value === 'model' || value === 'scene' || value === 'bundle';
}

function validateScene(value: unknown): LabStudioValidation<LabScenePayload> {
  if (!record(value) || Object.keys(value).some(key => !['shape', 'color', 'amplitude', 'frequency'].includes(key))) {
    return { ok: false, error: '场景必须是仅含 shape、color、amplitude、frequency 的对象。' };
  }
  const { shape, color, amplitude, frequency } = value;
  if (shape !== 'wave' && shape !== 'knot') return { ok: false, error: '场景形状仅支持 wave 或 knot。' };
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return { ok: false, error: '颜色应为六位十六进制色值。' };
  if (typeof amplitude !== 'number' || !Number.isFinite(amplitude) || amplitude < 0.1 || amplitude > 2) {
    return { ok: false, error: '振幅须在 0.1 至 2 之间。' };
  }
  if (typeof frequency !== 'number' || !Number.isFinite(frequency) || frequency < 0.5 || frequency > 4) {
    return { ok: false, error: '频率须在 0.5 至 4 之间。' };
  }
  return { ok: true, data: { shape, color: color.toLowerCase(), amplitude, frequency } };
}

function validateBundle(value: unknown): LabStudioValidation<LabWorkPayloads['bundle']> {
  if (!record(value) || !Array.isArray(value.files) || value.files.length > LAB_SECURITY_LIMITS.MAX_FILE_COUNT) {
    return { ok: false, error: '实验包的源码文件列表无效。' };
  }
  // Bound fields before the existing schema measures UTF-8 or constructs its digest/error messages.
  for (const field of ['version', 'schemaVersion', 'slug', 'exportedAt', 'contentDigest', 'forkedFrom'] as const) {
    const text = value[field];
    if (text != null && (typeof text !== 'string' || text.length > 128)) return { ok: false, error: '实验包元数据无效。' };
  }
  for (const file of value.files) {
    if (!record(file) || typeof file.name !== 'string' || file.name.length > 48 ||
      (file.language !== undefined && (typeof file.language !== 'string' || file.language.length > 16)) ||
      typeof file.content !== 'string' || file.content.length > LAB_SECURITY_LIMITS.MAX_SINGLE_FILE_BYTES) {
      return { ok: false, error: '实验包包含无效的源码文件或文件超过限额。' };
    }
  }
  const validated = validateLabPortableBundle({ ...value, sourceKind: 'community' });
  if (!validated.ok || !validated.data) return { ok: false, error: validated.errors[0] || '无效的实验包。' };
  return { ok: true, data: { ...validated.data, sourceKind: 'community' } };
}

export function validateLabWorkPayload<K extends LabWorkKind>(type: K, value: unknown): LabStudioValidation<LabWorkPayloads[K]>;
export function validateLabWorkPayload(type: unknown, value: unknown): LabStudioValidation<LabWorkPayloads[LabWorkKind]> {
  switch (type) {
    case 'model': return validateStudioGlb(value);
    case 'scene': return validateScene(value);
    case 'bundle': return validateBundle(value);
    default: return { ok: false, error: '未知的作品类型。' };
  }
}

function metadata(value: Record<string, unknown>): LabStudioValidation<WorkMetadata> {
  for (const field of ['title', 'author', 'description'] as const) {
    const text = value[field];
    if (typeof text !== 'string' || text.length > LAB_WORK_METADATA_LIMITS[field] ||
      (field !== 'description' && !text.trim()) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text) ||
      (field !== 'description' && /[\r\n\t]/.test(text))) {
      return { ok: false, error: `作品的 ${field} 字段无效，上限为 ${LAB_WORK_METADATA_LIMITS[field]} 个字符。` };
    }
  }
  return { ok: true, data: { title: (value.title as string).trim(), author: (value.author as string).trim(), description: (value.description as string).trim() } };
}

function validatedInput(meta: WorkMetadata, type: LabWorkKind, payload: unknown): LabStudioValidation<LabWorkInput> {
  // Keep the discriminant correlated with its validated payload for consumers of the union.
  switch (type) {
    case 'model': {
      const result = validateLabWorkPayload(type, payload);
      return result.ok === false ? result : { ok: true, data: { ...meta, kind: type, payload: result.data } };
    }
    case 'scene': {
      const result = validateLabWorkPayload(type, payload);
      return result.ok === false ? result : { ok: true, data: { ...meta, kind: type, payload: result.data } };
    }
    case 'bundle': {
      const result = validateLabWorkPayload(type, payload);
      return result.ok === false ? result : { ok: true, data: { ...meta, kind: type, payload: result.data } };
    }
  }
}

export function validateLabWorkInput(value: unknown): LabStudioValidation<LabWorkInput> {
  if (!record(value) || !kind(value.kind) || Object.keys(value).some(key => !['title', 'author', 'description', 'kind', 'payload'].includes(key))) {
    return { ok: false, error: '作品字段或类型无效。' };
  }
  const meta = metadata(value);
  return meta.ok === false ? meta : validatedInput(meta.data, value.kind, value.payload);
}

export function validateLabWorkSummary(value: unknown): LabStudioValidation<LabWorkSummary> {
  if (!record(value) || !kind(value.kind) || !isLabWorkId(value.id) || typeof value.createdAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value.createdAt)) {
    return { ok: false, error: '作品索引无效。' };
  }
  const time = Date.parse(value.createdAt);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value.createdAt) return { ok: false, error: '作品日期无效。' };
  const meta = metadata(value);
  return meta.ok === false ? meta : { ok: true, data: { ...meta.data, kind: value.kind, id: value.id, createdAt: value.createdAt } };
}

export function validateLabWork(value: unknown): LabStudioValidation<LabWork> {
  if (!record(value)) return { ok: false, error: '作品格式无效。' };
  const summary = validateLabWorkSummary(value);
  if (summary.ok === false) return summary;
  const { id, createdAt, kind: type, ...meta } = summary.data;
  const input = validatedInput(meta, type, value.payload);
  return input.ok === false ? input : { ok: true, data: { ...input.data, id, createdAt } };
}
