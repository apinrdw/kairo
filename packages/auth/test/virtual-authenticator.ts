/**
 * A software WebAuthn authenticator for tests: it answers the server's passkey
 * options the way a browser + platform authenticator would (ES256, "none"
 * attestation, discoverable credential), so tests can drive the real
 * /passkey/* endpoints without a browser.
 */

const encoder = new TextEncoder()

export interface Credential {
  id: string
  rpID: string
  userHandle: string
  keys: CryptoKeyPair
  counter: number
}

export interface RegistrationOptions {
  challenge: string
  rp: { id: string }
  user: { id: string }
}

export interface AuthenticationOptions {
  challenge: string
  rpId: string
}

/** Creates a credential for `options` and the matching registration response. */
export async function createCredential(
  options: RegistrationOptions,
  origin: string
) {
  const keys = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  )
  const rawId = crypto.getRandomValues(new Uint8Array(16))
  const credential: Credential = {
    id: base64url(rawId),
    rpID: options.rp.id,
    userHandle: options.user.id,
    keys,
    counter: 0,
  }

  const publicKey = new Uint8Array(
    await crypto.subtle.exportKey("raw", keys.publicKey)
  )
  const cosePublicKey = cbor(
    new Map<number, CborValue>([
      [1, 2], // kty: EC2
      [3, -7], // alg: ES256
      [-1, 1], // crv: P-256
      [-2, publicKey.slice(1, 33)], // x
      [-3, publicKey.slice(33, 65)], // y
    ])
  )
  const authData = concat(
    await sha256(encoder.encode(options.rp.id)),
    new Uint8Array([FLAG_UP | FLAG_UV | FLAG_AT]),
    uint32(credential.counter),
    new Uint8Array(16), // AAGUID: zeros for "none" attestation
    new Uint8Array([0, rawId.length]),
    rawId,
    cosePublicKey
  )
  const clientDataJSON = clientData(
    "webauthn.create",
    options.challenge,
    origin
  )

  return {
    credential,
    response: {
      id: credential.id,
      rawId: credential.id,
      type: "public-key",
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
      response: {
        clientDataJSON: base64url(clientDataJSON),
        attestationObject: base64url(
          cbor(
            new Map<string, CborValue>([
              ["fmt", "none"],
              ["attStmt", new Map()],
              ["authData", authData],
            ])
          )
        ),
        transports: ["internal"],
      },
    },
  }
}

/** Signs `options`' challenge with `credential`, as a passkey sign-in would. */
export async function getAssertion(
  credential: Credential,
  options: AuthenticationOptions,
  origin: string
) {
  credential.counter += 1
  const authenticatorData = concat(
    await sha256(encoder.encode(credential.rpID)),
    new Uint8Array([FLAG_UP | FLAG_UV]),
    uint32(credential.counter)
  )
  const clientDataJSON = clientData("webauthn.get", options.challenge, origin)
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      credential.keys.privateKey,
      concat(authenticatorData, await sha256(clientDataJSON))
    )
  )
  return {
    id: credential.id,
    rawId: credential.id,
    type: "public-key",
    clientExtensionResults: {},
    authenticatorAttachment: "platform",
    response: {
      clientDataJSON: base64url(clientDataJSON),
      authenticatorData: base64url(authenticatorData),
      signature: base64url(derSignature(signature)),
      userHandle: credential.userHandle,
    },
  }
}

const FLAG_UP = 0x01
const FLAG_UV = 0x04
const FLAG_AT = 0x40

function clientData(type: string, challenge: string, origin: string) {
  return encoder.encode(
    JSON.stringify({ type, challenge, origin, crossOrigin: false })
  )
}

async function sha256(data: Uint8Array<ArrayBuffer>) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data))
}

function uint32(value: number) {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setUint32(0, value)
  return bytes
}

function concat(...parts: Array<Uint8Array>): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")
}

/** WebCrypto returns ES256 signatures as raw r || s; WebAuthn wants ASN.1 DER. */
function derSignature(raw: Uint8Array) {
  const integer = (bytes: Uint8Array) => {
    let start = 0
    while (start < bytes.length - 1 && bytes[start] === 0) start++
    let value = bytes.slice(start)
    if (value[0] & 0x80) value = concat(new Uint8Array([0]), value)
    return concat(new Uint8Array([0x02, value.length]), value)
  }
  const body = concat(integer(raw.slice(0, 32)), integer(raw.slice(32)))
  return concat(new Uint8Array([0x30, body.length]), body)
}

type CborValue = number | string | Uint8Array | Map<number | string, CborValue>

/** The CBOR subset WebAuthn needs: small ints, text, byte strings and maps. */
function cbor(value: CborValue): Uint8Array {
  const head = (major: number, length: number) =>
    length < 24
      ? new Uint8Array([(major << 5) | length])
      : length < 256
        ? new Uint8Array([(major << 5) | 24, length])
        : new Uint8Array([(major << 5) | 25, length >> 8, length & 0xff])
  if (typeof value === "number") {
    return value >= 0 ? head(0, value) : head(1, -1 - value)
  }
  if (typeof value === "string") {
    const bytes = encoder.encode(value)
    return concat(head(3, bytes.length), bytes)
  }
  if (value instanceof Uint8Array) return concat(head(2, value.length), value)
  return concat(
    head(5, value.size),
    ...[...value].flatMap(([key, item]) => [cbor(key), cbor(item)])
  )
}
