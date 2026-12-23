// RFC 8291 / RFC 8292 sender from the shift notification prototype, server only.
import { createECDH, createCipheriv, randomBytes, hkdfSync } from 'node:crypto';
import { Buffer } from 'node:buffer';
export type Device = { endpoint:string; keys:{p256dh:string;auth:string} };
export function knownProvider(value:string) {
 try {
  const u=new URL(value);
  return value.length<=2048 && u.protocol==='https:' && !u.username && !u.password && !u.port && !u.hash &&
   (['fcm.googleapis.com','updates.push.services.mozilla.com'].includes(u.hostname) ||
     /^(?:[a-z0-9-]+\.)+push\.apple\.com$/.test(u.hostname)) &&
   u.pathname.length>8 && !u.search && u.href===value;
 } catch { return false; }
}
export function parseDevice(value:unknown):Device|undefined {
 const sub=value as Device;
 if(!sub || typeof sub.endpoint!=='string'|| !knownProvider(sub.endpoint))return;
 const {p256dh,auth}=sub.keys??{};
 if(typeof p256dh!=='string'||typeof auth!=='string'||!/^[\w-]{87}$/.test(p256dh)||!/^[\w-]{22}$/.test(auth))return;
 const point=Buffer.from(p256dh,'base64url');
 if(point[0]!==4||point.toString('base64url')!==p256dh||Buffer.from(auth,'base64url').toString('base64url')!==auth)return;
 return {endpoint:sub.endpoint,keys:{p256dh,auth}};
}
export function newVapid() {
 const pair=createECDH('prime256v1');
 const publicKey=pair.generateKeys().toString('base64url');
 return {publicKey,privateKey:pair.getPrivateKey().toString('hex').padStart(64,'0'),contact:'https://koretaildata.com/privacy'};
}
export type Vapid = { publicKey: string; privateKey: string; contact: string };
const b64 = (json: unknown) => Buffer.from(JSON.stringify(json)).toString('base64url');
/** RFC 8291 single aes128gcm record. Fresh ephemeral key and salt per request. */
export function encryptedPush(device: Device, data: string) {
  const ua = Buffer.from(device.keys.p256dh, 'base64url');
  const auth = Buffer.from(device.keys.auth, 'base64url');
  const server = createECDH('prime256v1');
  const pub = server.generateKeys();
  const salt = randomBytes(16);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), ua, pub]);
  const ikm = Buffer.from(hkdfSync('sha256', server.computeSecret(ua), auth, info, 32));
  const derive = (label: string, size: number) =>
    Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: ' + label + '\0', size));
  const cipher = createCipheriv('aes-128-gcm', derive('aes128gcm', 16), derive('nonce', 12));
  if (Buffer.byteLength(data) > 2000) throw Error('too_large');
  return Buffer.concat([
    salt,
    Buffer.from([0, 0, 16, 0, 65]),
    pub,
    cipher.update(Buffer.from(data + '\x02')),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}
export async function sendPush(device: Device, message: string, keys: Vapid, transport: typeof fetch = fetch) {
  if (!knownProvider(device.endpoint))
    throw Error('invalid_push_configuration');
  const point = Buffer.from(keys.publicKey, 'base64url');
  const privateKey = await crypto.subtle.importKey('jwk', {
      kty: 'EC',
      crv: 'P-256',
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33).toString('base64url'),
      d: Buffer.from(keys.privateKey,'hex').toString('base64url'),
    },{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const claims = {
    aud: new URL(device.endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 3600,
    sub: keys.contact,
  };
  const input = b64({ typ: 'JWT', alg: 'ES256' }) + '.' + b64(claims);
  const signature = Buffer.from(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},privateKey,new TextEncoder().encode(input))).toString('base64url');
  const response = await transport(device.endpoint, {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: 'vapid t=' + input + '.' + signature + ', k=' + keys.publicKey,
      TTL: '120', Urgency: 'high',
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
    },
    body: new Uint8Array(encryptedPush(device, message)),
  });
  return response.status;
}
