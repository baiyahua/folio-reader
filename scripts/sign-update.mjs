import { generateKeyPairSync, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const publicPath = 'src-tauri/update-public.hex';
const privatePath = 'artifacts/signing/folio.private-key';
const rawPublic = key => Buffer.from(key.export({format:'jwk'}).x, 'base64url').toString('hex');
const mode = process.argv[2];
if (mode === 'init') {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  mkdirSync('artifacts/signing', {recursive:true});
  writeFileSync(privatePath, privateKey.export({format:'der',type:'pkcs8'}).toString('base64'), {flag:'wx',mode:0o600});
  writeFileSync(publicPath, rawPublic(publicKey) + '\n', {flag:'wx'});
  console.log('Keep the private key offline. Commit only ' + publicPath);
} else {
  const secret = process.env.FOLIO_UPDATE_PRIVATE_KEY || (mode === 'local' && readFileSync(privatePath, 'utf8'));
  if (!secret) throw new Error('Missing FOLIO_UPDATE_PRIVATE_KEY for tagged release');
  const key = createPrivateKey({format:'der',type:'pkcs8',key:Buffer.from(secret.trim(),'base64')});
  const pub = createPublicKey(key);
  if (rawPublic(pub) !== readFileSync(publicPath,'utf8').trim()) throw new Error('Update signing key mismatch');
  const {version} = JSON.parse(readFileSync('package.json','utf8'));
  const file = 'Folio-v' + version + '-windows-x64.zip';
  const path = 'release/' + file;
  const payload = Buffer.concat([Buffer.from(file + '\n'),readFileSync(path)]);
  const signature = sign(null,payload,key);
  if (!verify(null,payload,pub,signature)) throw new Error('Signature verification failed');
  writeFileSync(path + '.sig',signature);
  console.log('Signed ' + file);
}
