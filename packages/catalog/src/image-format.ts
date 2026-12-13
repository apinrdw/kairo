/** What an uploaded file really is, read from its bytes, not its name. */
export type ImageFormat = {
  type: "image/jpeg" | "image/png" | "image/webp"
  extension: "jpg" | "png" | "webp"
  width: number
  height: number
}

/** Enough for any PNG or WebP header, and most JPEGs. */
const FIRST_READ_BYTES = 64 * 1024

/**
 * Like `readImageFormat`, but reads only the start of the file. A JPEG's
 * frame header can sit behind large metadata, so for a JPEG the read grows
 * until the header turns up or the file ends.
 */
export async function readImageFormatOf(
  file: Blob
): Promise<ImageFormat | undefined> {
  for (let length = FIRST_READ_BYTES; ; length *= 4) {
    const head = new Uint8Array(await file.slice(0, length).arrayBuffer())
    const format = readImageFormat(head)
    if (format || length >= file.size || !startsWith(head, JPEG_SIGNATURE)) {
      return format
    }
  }
}

/**
 * Reads the format and pixel size from a JPEG, PNG or WebP header.
 * Undefined for anything else, including a truncated or corrupt header.
 */
function readImageFormat(bytes: Uint8Array): ImageFormat | undefined {
  const size = readPng(bytes) ?? readJpeg(bytes) ?? readWebp(bytes)
  return size && size.width > 0 && size.height > 0 ? size : undefined
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff]

function readPng(bytes: Uint8Array): ImageFormat | undefined {
  // Signature, then the IHDR chunk: length, "IHDR", width, height (big-endian).
  if (!startsWith(bytes, PNG_SIGNATURE) || ascii(bytes, 12, 4) !== "IHDR") {
    return undefined
  }
  const view = viewOf(bytes)
  if (bytes.length < 24) return undefined
  return {
    type: "image/png",
    extension: "png",
    width: view.getUint32(16),
    height: view.getUint32(20),
  }
}

function readJpeg(bytes: Uint8Array): ImageFormat | undefined {
  if (!startsWith(bytes, JPEG_SIGNATURE)) return undefined
  const view = viewOf(bytes)
  const frame = findStartOfFrame(view)
  if (frame === undefined || frame + 9 > bytes.length) return undefined
  return {
    type: "image/jpeg",
    extension: "jpg",
    height: view.getUint16(frame + 5),
    width: view.getUint16(frame + 7),
  }
}

/** Walks a JPEG's marker segments to the first start-of-frame (SOFn). */
function findStartOfFrame(view: DataView): number | undefined {
  let offset = 2
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) return undefined
    const marker = view.getUint8(offset + 1)
    if (isStartOfFrame(marker)) return offset
    // Image data or the end comes before any frame: not a usable JPEG.
    if (marker === 0xd9 || marker === 0xda) return undefined
    offset += segmentLength(view, offset, marker)
  }
  return undefined
}

function segmentLength(view: DataView, offset: number, marker: number) {
  if (marker === 0xff) return 1 // fill byte
  const standalone = marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)
  return standalone ? 2 : 2 + view.getUint16(offset + 2)
}

// SOF0..SOF15, except DHT (C4), JPG (C8) and DAC (CC).
const isStartOfFrame = (marker: number) =>
  marker >= 0xc0 &&
  marker <= 0xcf &&
  marker !== 0xc4 &&
  marker !== 0xc8 &&
  marker !== 0xcc

function readWebp(bytes: Uint8Array): ImageFormat | undefined {
  if (ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WEBP") {
    return undefined
  }
  if (bytes.length < 30) return undefined
  const view = viewOf(bytes)
  const webp = (width: number, height: number): ImageFormat => ({
    type: "image/webp",
    extension: "webp",
    width,
    height,
  })
  const at = (i: number) => view.getUint8(i)
  switch (ascii(bytes, 12, 4)) {
    case "VP8 ": {
      // Lossy: a key frame start code, then 14-bit width and height.
      if (at(23) !== 0x9d || at(24) !== 0x01 || at(25) !== 0x2a)
        return undefined
      return webp(
        view.getUint16(26, true) & 0x3fff,
        view.getUint16(28, true) & 0x3fff
      )
    }
    case "VP8L": {
      // Lossless: signature byte, then 14-bit width-1 and height-1.
      if (at(20) !== 0x2f) return undefined
      const bits = view.getUint32(21, true)
      return webp((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1)
    }
    case "VP8X": {
      // Extended: 24-bit canvas width-1 and height-1.
      const uint24 = (i: number) => at(i) | (at(i + 1) << 8) | (at(i + 2) << 16)
      return webp(uint24(24) + 1, uint24(27) + 1)
    }
    default:
      return undefined
  }
}

const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

const startsWith = (bytes: Uint8Array, prefix: number[]) =>
  prefix.every((byte, i) => bytes[i] === byte)

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length))
