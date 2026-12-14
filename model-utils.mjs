import { readFile } from "node:fs/promises";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
export async function readGLB(file) {
  const bytes = await readFile(file);
  const length = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + length).toString());
  return { bytes, json, binary: bytes.subarray(28 + length) };
}
export async function loadGeometry(file) {
  const { json, binary } = await readGLB(file);
  for (const m of json.materials) {
    delete m.emissiveTexture;
    delete m.normalTexture;
    delete m.occlusionTexture;
    if (m.pbrMetallicRoughness) {
      delete m.pbrMetallicRoughness.baseColorTexture;
      delete m.pbrMetallicRoughness.metallicRoughnessTexture;
    }
  }
  delete json.images;
  delete json.textures;
  const str = JSON.stringify(json);
  const j = Buffer.from(
    str + " ".repeat((4 - (Buffer.byteLength(str) % 4)) % 4),
  );
  const out = Buffer.alloc(28 + j.length + binary.length);
  out.write("glTF");
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(j.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  j.copy(out, 20);
  out.writeUInt32LE(binary.length, 20 + j.length);
  out.writeUInt32LE(0x004e4942, 24 + j.length);
  binary.copy(out, 28 + j.length);
  return new GLTFLoader().parseAsync(
    out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength),
    "",
  );
}
