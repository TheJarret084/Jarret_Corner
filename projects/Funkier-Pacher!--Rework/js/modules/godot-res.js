// Parser de Godot 4 .res (SpriteFrames) para navegador.
// Soporta RSCC + zstd (fzstd). Devuelve el mismo shape que parseGodotTres().
(() => {
  'use strict';

  function u32le(buf, off) { return (buf[off] | (buf[off+1]<<8) | (buf[off+2]<<16) | (buf[off+3]<<24)) >>> 0; }
  function i32le(buf, off) { return (buf[off] | (buf[off+1]<<8) | (buf[off+2]<<16) | (buf[off+3]<<24)) | 0; }
  function f32le(buf, off) { const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); return dv.getFloat32(off, true); }
  function f64le(buf, off) { const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); return dv.getFloat64(off, true); }
  function u64le(buf, off) {
    // read as two u32s; we only need safe integer offsets/ids
    const lo = u32le(buf, off);
    const hi = u32le(buf, off + 4);
    return hi * 4294967296 + lo;
  }

  class R {
    constructor(bytes) {
      this.b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      this.pos = 0;
      this.le = true;
      this.real64 = false;
      this.verFormat = 0;
    }
    need(n) { if (this.pos + n > this.b.length) throw new Error('Archivo .res truncado o corrupto'); }
    seek(p) { if (p < 0 || p > this.b.length) throw new Error('Offset fuera del .res'); this.pos = p; }
    skip(n) { this.need(n); this.pos += n; }
    bytes(n) { this.need(n); const out = this.b.slice(this.pos, this.pos + n); this.pos += n; return out; }
    u8() { this.need(1); return this.b[this.pos++]; }
    u16() { this.need(2); const v = this.le ? (this.b[this.pos] | (this.b[this.pos+1]<<8)) : ((this.b[this.pos]<<8) | this.b[this.pos+1]); this.pos += 2; return v >>> 0; }
    u32() { this.need(4); const dv = new DataView(this.b.buffer, this.b.byteOffset, this.b.byteLength); const v = dv.getUint32(this.pos, this.le); this.pos += 4; return v >>> 0; }
    i32() { this.need(4); const dv = new DataView(this.b.buffer, this.b.byteOffset, this.b.byteLength); const v = dv.getInt32(this.pos, this.le); this.pos += 4; return v | 0; }
    u64() { this.need(8); const v = u64le(this.b, this.pos); this.pos += 8; return v; }
    i64() { this.need(8); const dv = new DataView(this.b.buffer, this.b.byteOffset, this.b.byteLength); const lo = dv.getUint32(this.pos, this.le); const hi = dv.getInt32(this.pos + 4, this.le); this.pos += 8; return hi * 4294967296 + lo; }
    f32() { this.need(4); const v = f32le(this.b, this.pos); this.pos += 4; return v; }
    f64() { this.need(8); const v = f64le(this.b, this.pos); this.pos += 8; return v; }
    real() { return this.real64 ? this.f64() : this.f32(); }
    unicodeString() {
      const len = this.u32();
      if (!len) return '';
      const bytes = this.bytes(len);
      let end = 0; while (end < bytes.length && bytes[end] !== 0) end++;
      return new TextDecoder('utf-8').decode(bytes.slice(0, end));
    }
    stringIndex(stringTable) {
      const id = this.u32();
      if (id & 0x80000000) {
        const len = id & 0x7FFFFFFF;
        if (!len) return '';
        const bytes = this.bytes(len);
        let end = 0; while (end < bytes.length && bytes[end] !== 0) end++;
        return new TextDecoder('utf-8').decode(bytes.slice(0, end));
      }
      if (id >= stringTable.length) throw new Error('Índice de string inválido en .res: ' + id);
      return stringTable[id];
    }
    variant(stringTable) {
      const type = this.u32();
      switch (type) {
        case 1: return null; // nil
        case 2: return this.u32() !== 0; // bool
        case 3: return this.i32(); // int
        case 4: return this.real(); // float
        case 5: return this.unicodeString(); // string
        case 10: { const x=this.real(), y=this.real(); return {__v:'v2',x,y}; }
        case 11: { const x=this.real(), y=this.real(), w=this.real(), h=this.real(); return {__v:'rect2',x,y,w,h}; }
        case 12: this.skipReal(3); return undefined;
        case 13: this.skipReal(4); return undefined;
        case 14: this.skipReal(4); return undefined;
        case 15: this.skipReal(6); return undefined;
        case 16: this.skipReal(9); return undefined;
        case 17: this.skipReal(12); return undefined;
        case 18: this.skipReal(6); return undefined;
        case 20: this.skip(16); return undefined;
        case 22: { // node path
          const nameCount = this.u16();
          let subCount = this.u16();
          subCount &= 0x7FFF;
          const totalNames = this.verFormat < 3 ? nameCount + subCount + 1 : nameCount + subCount;
          for (let i=0;i<totalNames;i++) this.stringIndex(stringTable);
          return undefined;
        }
        case 23: this.u32(); return undefined; // rid
        case 24: { // object
          const objType = this.u32();
          if (objType === 0) return {__v:'obj', kind:'empty'};
          if (objType === 1) { this.unicodeString(); const path=this.unicodeString(); return {__v:'obj', kind:'ext_path', path}; }
          if (objType === 2) return {__v:'obj', kind:'internal', index:this.u32()};
          if (objType === 3) return {__v:'obj', kind:'external', index:this.u32()};
          throw new Error('Tipo de objeto desconocido en .res: ' + objType);
        }
        case 26: { // dictionary
          const len = this.u32() & 0x7FFFFFFF;
          const out = [];
          for (let i=0;i<len;i++) { const k=this.variant(stringTable); const v=this.variant(stringTable); out.push([k,v]); }
          return {__v:'dict', items: out};
        }
        case 30: { // array
          const len = this.u32() & 0x7FFFFFFF;
          const out = [];
          for (let i=0;i<len;i++) out.push(this.variant(stringTable));
          return out;
        }
        case 31: { const len=this.u32(); this.skip(len); this.align4(); return undefined; }
        case 32: { const len=this.u32(); this.skip(len*4); return undefined; }
        case 33: { const len=this.u32(); this.skip(len*4); return undefined; }
        case 34: { const len=this.u32(); const out=[]; for(let i=0;i<len;i++) out.push(this.unicodeString()); return out; }
        case 35: { const len=this.u32(); this.skipReal(len*3); return undefined; }
        case 36: { const len=this.u32(); this.skip(len*16); return undefined; }
        case 37: { const len=this.u32(); this.skipReal(len*2); return undefined; }
        case 40: return this.i64();
        case 41: return this.f64();
        case 42: case 43: return undefined;
        case 44: return this.unicodeString(); // stringname
        case 45: { const x=this.i32(), y=this.i32(); return {__v:'v2i',x,y}; }
        case 46: { const x=this.i32(), y=this.i32(), w=this.i32(), h=this.i32(); return {__v:'rect2i',x,y,w,h}; }
        case 47: this.skip(12); return undefined;
        case 48: { const len=this.u32(); this.skip(len*8); return undefined; }
        case 49: { const len=this.u32(); this.skip(len*8); return undefined; }
        case 50: this.skipReal(4); return undefined;
        case 51: this.skip(16); return undefined;
        case 52: this.skipReal(16); return undefined;
        case 53: { const len=this.u32(); this.skipReal(len*4); return undefined; }
        default:
          throw new Error('Variante de Godot desconocida en .res: ' + type);
      }
    }
    skipReal(count) { this.skip(count * (this.real64 ? 8 : 4)); }
    align4() { this.seek((this.pos + 3) & ~3); }
  }

  function basename(path) {
    return String(path || '').split(/[\\/]/).pop() || String(path || '');
  }

  function decompressRscc(data) {
    if (data.length < 20 || String.fromCharCode(data[0],data[1],data[2],data[3]) !== 'RSCC') {
      throw new Error('Cabecera RSCC inválida');
    }
    const r = new R(data.slice(4));
    const cmode = r.u32();
    const blockSize = r.u32();
    const readTotal = r.u32();
    if (!blockSize) throw new Error('block_size inválido');
    const bc = Math.floor(readTotal / blockSize) + 1;
    const sizes = [];
    for (let i=0;i<bc;i++) sizes.push(r.u32());
    let offset = r.pos;
    const out = new Uint8Array(readTotal);
    let outPos = 0;
    for (let i=0;i<sizes.length;i++) {
      const csize = sizes[i];
      const srcStart = 4 + offset;
      const srcEnd = srcStart + csize;
      if (srcEnd > data.length) throw new Error('Bloque comprimido fuera del .res');
      const block = data.slice(srcStart, srcEnd);
      let decompressed;
      if (cmode === 2) {
        if (typeof fzstd === 'undefined' || !fzstd.decompress) throw new Error('No se encontró fzstd para descomprimir .res (zstd)');
        decompressed = fzstd.decompress(block);
      } else {
        throw new Error('Compresión de .res no soportada en navegador: modo ' + cmode);
      }
      const expected = (bc === 1) ? readTotal : (i === bc - 1 ? (readTotal % blockSize) : blockSize);
      if (decompressed.length < expected) throw new Error('Bloque .res descomprimido incompleto');
      out.set(decompressed.slice(0, expected), outPos);
      outPos += expected;
      offset += csize;
    }
    if (outPos !== readTotal) throw new Error('Tamaño descomprimido incorrecto en .res');
    return out;
  }

  function isDict(v) { return v && typeof v === 'object' && v.__v === 'dict' && Array.isArray(v.items); }
  function asString(v) { return typeof v === 'string' ? v : null; }
  function dictGet(dict, key) {
    if (!isDict(dict)) return undefined;
    for (const [k, v] of dict.items) if (asString(k) === key) return v;
    return undefined;
  }
  function prop(res, name) {
    for (const [k,v] of res.props) if (k === name) return v;
    return undefined;
  }
  function rectFromVariant(v) {
    if (!v || typeof v !== 'object') return null;
    if (v.__v === 'rect2') return { x: Math.round(v.x), y: Math.round(v.y), w: Math.round(v.w), h: Math.round(v.h) };
    if (v.__v === 'rect2i') return { x: v.x|0, y: v.y|0, w: v.w|0, h: v.h|0 };
    return null;
  }

  function parseResBytes(data) {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    let payload;
    if (bytes.length >= 4 && String.fromCharCode(bytes[0],bytes[1],bytes[2],bytes[3]) === 'RSCC') {
      payload = decompressRscc(bytes);
    } else if (bytes.length >= 4 && String.fromCharCode(bytes[0],bytes[1],bytes[2],bytes[3]) === 'RSRC') {
      payload = bytes.slice(4);
    } else {
      throw new Error('El archivo no parece ser un recurso binario de Godot (.res)');
    }
    if (payload.length >= 4 && String.fromCharCode(payload[0],payload[1],payload[2],payload[3]) === 'RSRC') {
      payload = payload.slice(4);
    }

    const r = new R(payload);
    const bigEndian = r.u32() !== 0;
    r.le = !bigEndian;
    const useReal64 = r.u32() !== 0;
    r.u32(); // ver_major
    r.u32(); // ver_minor
    r.verFormat = r.u32();
    r.unicodeString(); // type name
    r.u64(); // importmd_ofs
    const flags = r.u32();
    const usingUids = (flags & 2) !== 0;
    r.real64 = useReal64 || ((flags & 4) !== 0);
    r.u64(); // uid
    if (flags & 8) r.unicodeString(); // script class
    for (let i=0;i<11;i++) r.u32();

    const stringCount = r.u32();
    const stringTable = [];
    for (let i=0;i<stringCount;i++) stringTable.push(r.unicodeString());

    const extCount = r.u32();
    const external = [];
    for (let i=0;i<extCount;i++) {
      r.unicodeString(); // type
      const path = r.unicodeString();
      if (usingUids) r.u64();
      external.push({ path });
    }

    const intCount = r.u32();
    const internal = [];
    for (let i=0;i<intCount;i++) {
      r.unicodeString(); // path
      const off = r.u64();
      internal.push({ offset: off });
    }

    const resources = [];
    for (const item of internal) {
      r.seek(item.offset);
      const typeName = r.unicodeString();
      const propCount = r.u32();
      const props = [];
      for (let i=0;i<propCount;i++) {
        const name = r.stringIndex(stringTable);
        const value = r.variant(stringTable);
        props.push([name, value]);
      }
      resources.push({ typeName, props });
    }

    const spriteFrames = [...resources].reverse().find(res => res.typeName === 'SpriteFrames');
    if (!spriteFrames) throw new Error('El .res no contiene un recurso SpriteFrames (¿es el archivo correcto?)');
    const animationsValue = prop(spriteFrames, 'animations');
    if (!Array.isArray(animationsValue)) throw new Error('El SpriteFrames del .res no tiene animaciones');

    const extResources = {};
    for (let i=0;i<external.length;i++) {
      const p = external[i].path;
      const name = basename(p);
      extResources[p] = name;
      extResources[String(i)] = name;
    }

    const animations = [];
    for (const animValue of animationsValue) {
      if (!isDict(animValue)) continue;
      const name = asString(dictGet(animValue, 'name')) || 'animation';
      const frameValues = dictGet(animValue, 'frames');
      if (!Array.isArray(frameValues)) continue;
      const frames = [];
      for (const frameValue of frameValues) {
        if (!isDict(frameValue)) continue;
        const texture = dictGet(frameValue, 'texture');
        if (!texture || texture.__v !== 'obj' || texture.kind !== 'internal') continue;
        const atlasRes = resources[texture.index];
        if (!atlasRes || atlasRes.typeName !== 'AtlasTexture') continue;
        const region = rectFromVariant(prop(atlasRes, 'region'));
        if (!region) continue;
        const margin = rectFromVariant(prop(atlasRes, 'margin')) || { x:0, y:0, w:0, h:0 };
        const atlasObj = prop(atlasRes, 'atlas');
        let atlasId = '';
        if (atlasObj && atlasObj.__v === 'obj') {
          if (atlasObj.kind === 'external') atlasId = external[atlasObj.index] ? external[atlasObj.index].path : String(atlasObj.index);
          else if (atlasObj.kind === 'ext_path') atlasId = atlasObj.path;
        }
        if (!atlasId) atlasId = external.length === 1 ? external[0].path : '1';
        frames.push({ region, margin, atlasId });
      }
      if (frames.length) animations.push({ name: name.trim() || 'animation', frames });
    }

    if (!animations.length) throw new Error('No se encontraron animaciones con frames resolubles en el .res');
    const usedAtlasIds = [...new Set(animations.flatMap(a => a.frames.map(f => f.atlasId)))];
    return { animations, extResources, usedAtlasIds };
  }

  window.FunkierGodotResParser = { parseRes: parseResBytes };
})();
