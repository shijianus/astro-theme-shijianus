import type { LabStudioValidation } from './lab-studio-data.ts';

export const MAX_LAB_MODEL_BYTES = 1024 * 1024;
const MAX_JSON_BYTES = 256 * 1024;
const MAX_GEOMETRY_BYTES = 8 * 1024 * 1024;
const MAX_PIXELS = 4 * 1024 * 1024;
const MAX_DRAW_ELEMENTS = 1024 * 1024;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const supportedExtensions = new Set([
  'KHR_mesh_quantization', 'KHR_materials_unlit', 'KHR_materials_ior', 'KHR_materials_specular',
  'KHR_materials_clearcoat', 'KHR_materials_sheen', 'KHR_materials_emissive_strength', 'KHR_texture_transform',
]);

type Fields = Record<string, unknown>;
const invalid = 'GLB 结构或资源索引无效。';
const quota = 'GLB 超出社区预览的资源配额。';
function check(condition: unknown, message = invalid): asserts condition {
  if (!condition) throw new Error(message);
}
function fields(value: unknown): Fields {
  check(value !== null && typeof value === 'object' && !Array.isArray(value));
  return value as Fields;
}
function array(value: unknown, max: number): unknown[] {
  if (value === undefined) return [];
  check(Array.isArray(value));
  check(value.length <= max, quota);
  return value;
}
function integer(value: unknown, min: number, max: number): number {
  check(typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max);
  return value;
}
function index(value: unknown, length: number): number {
  return integer(value, 0, length - 1);
}
function tuples(value: unknown, size: number) {
  if (value !== undefined) check(Array.isArray(value) && value.length === size && value.every(v => typeof v === 'number'));
}

// Bound the complete JSON tree, including ignored extras. Only core glTF and the listed
// data-only extensions reach the loader. Resource references must use the binary chunk.
function inspectTree(root: Fields) {
  let visited = 0;
  function visit(value: unknown, depth: number) {
    check(++visited <= 32000 && depth <= 32, quota);
    if (typeof value === 'string') check(value.length <= 4096, quota);
    if (typeof value === 'number') check(Number.isFinite(value) && Math.abs(value) <= 3.4028235e38);
    if (Array.isArray(value)) {
      check(value.length <= 4096, quota);
      for (const item of value) visit(item, depth + 1);
    } else if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        check(key.length <= 128 && !['__proto__', 'prototype', 'constructor', 'length'].includes(key));
        check(key !== 'uri' && key !== 'url' && key !== 'scripts' && key !== 'shaders', '请将模型资源嵌入 GLB 的 BIN 块，并移除外链及脚本资源。');
        if (key === 'extensions') check(Object.keys(fields(child)).every(name => supportedExtensions.has(name)), 'GLB 包含社区预览不支持的扩展。');
        visit(child, depth + 1);
      }
    }
  }
  visit(root, 0);
  for (const key of ['extensionsUsed', 'extensionsRequired']) {
    for (const name of array(root[key], 16)) check(typeof name === 'string' && supportedExtensions.has(name), 'GLB 包含社区预览不支持的扩展。');
  }
}

function readGlb(encoded: string) {
  check(encoded.length >= 28 && encoded.length <= Math.ceil(MAX_LAB_MODEL_BYTES / 3) * 4 && encoded.length % 4 === 0, 'GLB 体积须在 1 MiB 以内。');
  check(/^[A-Za-z0-9+/]+={0,2}$/.test(encoded), '模型须为纯 base64 编码的 GLB。');
  const raw = atob(encoded);
  check(raw.length <= MAX_LAB_MODEL_BYTES && btoa(raw) === encoded, 'GLB 编码无效或超过 1 MiB。');
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  check(bytes.length >= 24 && view.getUint32(0, true) === 0x46546c67 && view.getUint32(4, true) === 2 && view.getUint32(8, true) === bytes.length, '需要完整的 glTF 2.0 二进制模型。');
  const jsonLength = view.getUint32(12, true);
  const jsonEnd = 20 + jsonLength;
  check(view.getUint32(16, true) === JSON_CHUNK && jsonLength > 0 && jsonLength % 4 === 0 && jsonLength <= MAX_JSON_BYTES && jsonEnd <= bytes.length);
  const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, jsonEnd));
  const root = fields(JSON.parse(json));
  check(fields(root.asset).version === '2.0');
  inspectTree(root);
  if (jsonEnd === bytes.length) return { root, bin: bytes.subarray(jsonEnd) };
  check(jsonEnd + 8 <= bytes.length && view.getUint32(jsonEnd + 4, true) === BIN_CHUNK);
  const binLength = view.getUint32(jsonEnd, true);
  check(binLength > 0 && binLength % 4 === 0 && jsonEnd + 8 + binLength === bytes.length);
  return { root, bin: bytes.subarray(jsonEnd + 8) };
}

function imagePixels(image: Fields, data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  function pixels(width: number, height: number) {
    check(width > 0 && height > 0 && width <= 4096 && height <= 4096 && width * height <= MAX_PIXELS, quota);
    return width * height;
  }
  if (image.mimeType === 'image/png') {
    check(data.length >= 45 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a && view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452);
    const total = pixels(view.getUint32(16), view.getUint32(20));
    let hasData = false;
    for (let pos = 33; pos + 12 <= data.length;) {
      const size = view.getUint32(pos);
      const type = view.getUint32(pos + 4);
      pos += size + 12;
      check(pos <= data.length && type !== 0x6163544c); // animated PNG
      if (type === 0x49444154) hasData = true;
      if (type === 0x49454e44) { check(size === 0 && pos === data.length && hasData); return total; }
    }
  } else if (image.mimeType === 'image/jpeg') {
    check(data.length >= 12 && view.getUint16(0) === 0xffd8 && view.getUint16(data.length - 2) === 0xffd9);
    for (let pos = 2; pos + 4 < data.length;) {
      check(data[pos++] === 0xff);
      while (data[pos] === 0xff) pos++;
      const marker = data[pos++];
      const size = view.getUint16(pos);
      check(size >= 2 && pos + size <= data.length && marker !== 0xda && marker !== 0xd9);
      if ([0xc0, 0xc1, 0xc2].includes(marker)) {
        check(size >= 8);
        return pixels(view.getUint16(pos + 5), view.getUint16(pos + 3));
      }
      pos += size;
    }
  }
  throw new Error('GLB 贴图须为嵌入的静态 PNG 或 JPEG。');
}

const componentBytes = new Map<number, number>([[5120, 1], [5121, 1], [5122, 2], [5123, 2], [5125, 4], [5126, 4]]);
const dimensions = new Map<string, [number, number]>([['SCALAR', [1, 1]], ['VEC2', [1, 2]], ['VEC3', [1, 3]], ['VEC4', [1, 4]], ['MAT2', [2, 2]], ['MAT3', [3, 3]], ['MAT4', [4, 4]]]);
function geometry(root: Fields, bin: Uint8Array) {
  const buffers = array(root.buffers, 1).map(fields);
  const byteLength = buffers.length ? integer(buffers[0].byteLength, 1, bin.length) : 0;
  check(bin.length - byteLength <= 3 && Boolean(bin.length) === Boolean(buffers.length));
  let viewBytes = 0;
  const views = array(root.bufferViews, 1024).map(item => {
    const v = fields(item);
    check(v.buffer === 0);
    const offset = integer(v.byteOffset ?? 0, 0, byteLength);
    const length = integer(v.byteLength, 1, byteLength - offset);
    const stride = v.byteStride === undefined ? 0 : integer(v.byteStride, 4, 252);
    check(stride % 4 === 0);
    viewBytes += length;
    check(viewBytes <= MAX_GEOMETRY_BYTES, quota);
    return { offset, length, stride };
  });
  let decodedBytes = 0;
  const accessors = array(root.accessors, 1024).map(item => {
    const a = fields(item);
    const count = integer(a.count, 1, 262144);
    const component = integer(a.componentType, 5120, 5126);
    const width = componentBytes.get(component);
    const dim = typeof a.type === 'string' && dimensions.get(a.type);
    check(width && dim);
    const [columns, rows] = dim;
    const element = columns === 1 ? rows * width : columns * Math.ceil(rows * width / 4) * 4;
    decodedBytes += element * count;
    check(decodedBytes <= MAX_GEOMETRY_BYTES, quota);
    tuples(a.min, columns * rows);
    tuples(a.max, columns * rows);
    const offset = integer(a.byteOffset ?? 0, 0, byteLength);
    if (a.bufferView === undefined) check(offset === 0);
    else {
      const v = views[index(a.bufferView, views.length)];
      const stride = v.stride || element;
      check(stride >= element && (v.offset + offset) % width === 0 && offset + (count - 1) * stride + element <= v.length);
    }
    if (a.sparse !== undefined) {
      const sparse = fields(a.sparse);
      const patches = integer(sparse.count, 1, count);
      const indices = fields(sparse.indices);
      check(indices.componentType === 5121 || indices.componentType === 5123 || indices.componentType === 5125);
      const indexWidth = componentBytes.get(indices.componentType)!;
      const iView = views[index(indices.bufferView, views.length)];
      const iOffset = integer(indices.byteOffset ?? 0, 0, iView.length);
      const values = fields(sparse.values);
      const vView = views[index(values.bufferView, views.length)];
      const vOffset = integer(values.byteOffset ?? 0, 0, vView.length);
      check(!iView.stride && !vView.stride && (iView.offset + iOffset) % indexWidth === 0 && (vView.offset + vOffset) % width === 0);
      check(iOffset + patches * indexWidth <= iView.length && vOffset + patches * element <= vView.length);
      const source = new DataView(bin.buffer, bin.byteOffset + iView.offset + iOffset, patches * indexWidth);
      let previous = -1;
      for (let i = 0; i < patches; i++) {
        const next = indexWidth === 1 ? source.getUint8(i) : indexWidth === 2 ? source.getUint16(i * 2, true) : source.getUint32(i * 4, true);
        check(next > previous && next < count);
        previous = next;
      }
    }
    return { count, component, type: a.type, bytes: count * element };
  });
  const pixels = array(root.images, 16).map(item => {
    const image = fields(item);
    const v = views[index(image.bufferView, views.length)];
    return imagePixels(image, bin.subarray(v.offset, v.offset + v.length));
  });
  check(pixels.reduce((sum, n) => sum + n, 0) <= MAX_PIXELS * 2, quota);
  const samplers = array(root.samplers, 32);
  const textures = array(root.textures, 32).map(item => {
    const texture = fields(item);
    if (texture.sampler !== undefined) index(texture.sampler, samplers.length);
    return pixels[index(texture.source, pixels.length)];
  });
  let texturePixels = 0;
  function checkTextures(obj: Fields) {
    for (const [key, val] of Object.entries(obj)) {
      if (key.endsWith('Texture')) texturePixels += textures[index(fields(val).index, textures.length)];
      else if (val !== null && typeof val === 'object' && !Array.isArray(val) && key !== 'extras') checkTextures(fields(val));
    }
  }
  const materials = array(root.materials, 128).map(fields);
  for (const material of materials) checkTextures(material);
  check(texturePixels <= MAX_PIXELS * 4, quota);
  return { accessors, materials };
}

function sceneGraph(root: Fields, { accessors, materials }: ReturnType<typeof geometry>) {
  const meshes = array(root.meshes, 256).map(item => {
    const mesh = fields(item);
    const primitives = array(mesh.primitives, 64);
    check(primitives.length > 0);
    let elements = 0;
    for (const primitive of primitives.map(fields)) {
      const attrs = fields(primitive.attributes);
      const position = accessors[index(attrs.POSITION, accessors.length)];
      check(position.type === 'VEC3');
      if (primitive.material !== undefined) index(primitive.material, materials.length);
      if (primitive.mode !== undefined) integer(primitive.mode, 0, 6);
      const targets = array(primitive.targets, 8);
      for (const attributes of [attrs, ...targets.map(fields)]) {
        check(Object.keys(attributes).length <= 24, quota);
        for (const ref of Object.values(attributes)) check(accessors[index(ref, accessors.length)].count === position.count);
      }
      let vertices = position.count;
      if (primitive.indices !== undefined) {
        const indices = accessors[index(primitive.indices, accessors.length)];
        check(indices.type === 'SCALAR' && [5121, 5123, 5125].includes(indices.component));
        vertices = indices.count;
      }
      elements += vertices + position.count * targets.length;
    }
    array(mesh.weights, 8);
    return { elements, draws: primitives.length };
  });
  const nodes = array(root.nodes, 512).map(fields);
  const parents = new Set<number>();
  const children = nodes.map(node => array(node.children, nodes.length).map(child => {
    const i = index(child, nodes.length);
    check(!parents.has(i), 'GLB 节点只能有一个父节点。');
    parents.add(i);
    return i;
  }));
  const visited = new Set<number>();
  const costs = nodes.map(() => ({ draws: 0, elements: 0 }));
  const cameras = array(root.cameras, 32);
  const skins = array(root.skins, 32).map(fields);
  function visit(i: number, depth: number) {
    check(depth <= 48 && !visited.has(i), 'GLB 节点层级无效或超过上限。');
    visited.add(i);
    const node = nodes[i];
    tuples(node.matrix, 16); tuples(node.translation, 3); tuples(node.rotation, 4); tuples(node.scale, 3);
    array(node.weights, 8);
    if (node.camera !== undefined) index(node.camera, cameras.length);
    if (node.skin !== undefined) index(node.skin, skins.length);
    const cost = costs[i];
    if (node.mesh !== undefined) Object.assign(cost, meshes[index(node.mesh, meshes.length)]);
    for (const child of children[i]) {
      visit(child, depth + 1);
      cost.draws += costs[child].draws;
      cost.elements += costs[child].elements;
    }
  }
  for (let i = 0; i < nodes.length; i++) if (!parents.has(i)) visit(i, 0);
  check(visited.size === nodes.length, 'GLB 节点图存在循环。');
  const scenes = array(root.scenes, 16).map(fields);
  if (root.scene !== undefined) index(root.scene, scenes.length);
  let draws = 0;
  let elements = 0;
  for (const scene of scenes) {
    const roots = array(scene.nodes, nodes.length);
    check(new Set(roots).size === roots.length);
    for (const ref of roots) {
      const i = index(ref, nodes.length);
      check(!parents.has(i));
      draws += costs[i].draws;
      elements += costs[i].elements;
    }
  }
  check(draws <= 1024 && elements <= MAX_DRAW_ELEMENTS, quota);
  for (const skin of skins) {
    const joints = array(skin.joints, 128);
    check(joints.length > 0);
    for (const joint of joints) index(joint, nodes.length);
    if (skin.skeleton !== undefined) index(skin.skeleton, nodes.length);
    if (skin.inverseBindMatrices !== undefined) {
      const matrices = accessors[index(skin.inverseBindMatrices, accessors.length)];
      check(matrices.type === 'MAT4' && matrices.count >= joints.length && matrices.component === 5126);
    }
  }
  let trackBytes = 0;
  for (const animation of array(root.animations, 32).map(fields)) {
    const samplers = array(animation.samplers, 128).map(fields);
    for (const channel of array(animation.channels, 128).map(fields)) {
      const sampler = samplers[index(channel.sampler, samplers.length)];
      const input = accessors[index(sampler.input, accessors.length)];
      const output = accessors[index(sampler.output, accessors.length)];
      const target = fields(channel.target);
      index(target.node, nodes.length);
      check(['translation', 'rotation', 'scale', 'weights'].includes(String(target.path)) && input.type === 'SCALAR' && input.component === 5126);
      trackBytes += input.bytes + output.bytes;
      check(trackBytes <= MAX_GEOMETRY_BYTES, quota);
    }
  }
}

export function validateStudioGlb(value: unknown): LabStudioValidation<string> {
  try {
    check(typeof value === 'string', '模型须为纯 base64 编码的 GLB。');
    const { root, bin } = readGlb(value);
    sceneGraph(root, geometry(root, bin));
    return { ok: true, data: value };
  } catch (error) {
    // Only our own validation messages are user-facing. JSON and decoder errors may echo input.
    return { ok: false, error: error instanceof Error && /^(GLB|请将模型|模型须|需要完整)/.test(error.message) ? error.message : invalid };
  }
}
