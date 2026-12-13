// Tiny real images (made with Pillow), so uploads go through the same header
// parsing as a phone photo would.

const fromBase64 = (base64: string) =>
  Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))

const image = (base64: string, name: string, type: string) =>
  new File([fromBase64(base64)], name, { type })

/** 3 x 2 */
export const png = () =>
  image(
    "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4nGM8ISfHwMDAwMDAxAADABMuAQhqwGVhAAAAAElFTkSuQmCC",
    "red.png",
    "image/png"
  )

/** 4 x 3 */
const jpegBase64 =
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAADAAQDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwBaKKK8U+eP/9k="

export const jpeg = () => image(jpegBase64, "green.jpg", "image/jpeg")

/**
 * The same 4 x 3 JPEG with about 192 KB of metadata before its frame header
 * (three full APP1 segments, like a phone photo's EXIF and previews).
 */
export const jpegWithLargeMetadata = () => {
  const bytes = fromBase64(jpegBase64)
  const segment = new Uint8Array(2 + 0xffff)
  segment.set([0xff, 0xe1, 0xff, 0xff])
  return new File(
    [bytes.subarray(0, 2), segment, segment, segment, bytes.subarray(2)],
    "phone.jpg",
    { type: "image/jpeg" }
  )
}

/** 5 x 4, lossy */
export const webp = () =>
  image(
    "UklGRjQAAABXRUJQVlA4ICgAAABwAQCdASoFAAQAAsBMJaACdAFAAAD+8Por/z0z/7l/+tvYzGE0kdgA",
    "blue.webp",
    "image/webp"
  )

/** 6 x 5, lossless */
export const losslessWebp = () =>
  image(
    "UklGRh4AAABXRUJQVlA4TBEAAAAvBQABAAdQj3oUuf+BiOh/AAA=",
    "lossless.webp",
    "image/webp"
  )

/** 7 x 6, lossy with alpha (extended format) */
export const extendedWebp = () =>
  image(
    "UklGRl4AAABXRUJQVlA4WAoAAAAQAAAABgAABQAAQUxQSA8AAAABB1CyiAgABOF/20RE/0MAVlA4ICgAAABwAQCdASoHAAYAAsBMJaACdAFAAAD+8Por/z0z/7l/+tvYzGE0kdgA",
    "alpha.webp",
    "image/webp"
  )

/** A GIF: a real image, but not a format Kairo accepts. */
export const gif = () =>
  image(
    "R0lGODdhAwACAIEAAAECAwAAAAAAAAAAACwAAAAAAwACAAAIBgABCBwYEAA7",
    "tiny.gif",
    "image/gif"
  )
