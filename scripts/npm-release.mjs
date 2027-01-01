// Pass preview publishing: no credential management or registry writes here.
// The protected GitHub workflow alone invokes npm publish after these checks.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const name = '@fundlix/pass';
const repository = 'hpoenixf/fundlix-pass';
const registry = 'https://registry.npmjs.org/';
const packageUrl = registry + '@fundlix%2fpass';
const alpha = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)-alpha\.(0|[1-9]\d*)$/u;
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;
// npm assigned latest to the first, explicitly next-tagged public preview.
// Bind that historical exception to the already published immutable artifact.
const bootstrapVersion = '0.1.0-alpha.1';
const bootstrapIntegrity = 'sha512-jvkcgtbYr1wvDzT252/fmqmfcSNoFauCW9Vo/zOTCkZhMj+8lg4DMr0s+JQ7LWBx/QCU/hbuireZVFlq2DEA1A==';
const tarballUrl = version => registry+name+'/-/pass-'+version+'.tgz';
function checkBootstrap(record) {
  assert.equal(record?.name,name,'Unknown first preview identity');
  assert.equal(record.version,bootstrapVersion);
  assert.equal(record.dist?.integrity,bootstrapIntegrity);
  assert.equal(record.dist?.tarball,tarballUrl(bootstrapVersion));
}
const digest = (algorithm, bytes, encoding = 'hex') =>
  createHash(algorithm).update(bytes).digest(encoding);
const sri = bytes => 'sha512-' + digest('sha512', bytes, 'base64');
const alphaParts = version => {
  assert.equal(typeof version, 'string');
  const match = alpha.exec(version);
  assert.ok(match && match.slice(1).every(n => Number.isSafeInteger(+n)), 'Expected canonical alpha version');
  return match.slice(1).map(Number);
};
function later(a, b) {
  const left = alphaParts(a), right = alphaParts(b);
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return left[i] > right[i];
  return false;
}

export function validate(pkg, tag) {
  assert.equal(pkg.name, name);
  assert.equal(pkg.repository.url, 'git+https://github.com/' + repository + '.git');
  alphaParts(pkg.version);
  assert.equal(tag, 'v' + pkg.version);
  assert.equal(pkg.private, false);
  assert.deepEqual(pkg.publishConfig, { access:'public', tag:'next', registry });
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.optionalDependencies, undefined);
  assert.ok(Array.isArray(pkg.files) && pkg.files.length > 0 &&
    new Set(pkg.files).size === pkg.files.length);
  const adapters = new Set([
    'integrations/build-hosts.mjs',
    'integrations/codex/hook.mjs',
    'integrations/opencode/index.mjs',
    'integrations/opencode/v2.mjs',
    'integrations/opencode/tui.mjs',
    'integrations/opencode/worker.mjs'
  ]);
  assert.ok(pkg.files.every(path => adapters.has(path) || /^(src\/[a-z0-9/-]+\.mjs|docs\/[a-z0-9-]+\.md)$/u.test(path)));
}
export function packageFiles(pkg) {
  return ['README.md','LICENSE','package.json',...pkg.files].sort();
}
function checkPackage(bytes, file, manifest, tag) {
  validate(manifest, tag);
  const pkg = JSON.parse(execFileSync('tar', ['-xOzf', file, 'package/package.json']));
  validate(pkg, tag);
  assert.deepEqual(pkg, manifest);
  const members = execFileSync('tar', ['-tzf',file],{encoding:'utf8'}).trimEnd().split('\n').sort();
  assert.deepEqual(members, packageFiles(manifest).map(path=>'package/'+path).sort());
  return {name,version:pkg.version,tag:'next',access:'public',registry,
    sha256:digest('sha256',bytes),integrity:sri(bytes),size:bytes.length,files:packageFiles(pkg)};
}
const strictRequest = (request,url) => request(url,{redirect:'error',signal:AbortSignal.timeout(15000)});

async function meta(request) {
  const response = await strictRequest(request, packageUrl);
  if (response.status === 404) throw Error('BOOTSTRAP_REQUIRED: first preview needs approved initial staging; no OIDC upload');
  if (response.status !== 200) throw Error('Unexpected package registry response ' + response.status);
  const record = await response.json();
  assert.equal(record.name,name);
  const tags = record['dist-tags'];
  assert.ok(tags && typeof tags === 'object' && !Array.isArray(tags));
  if(tags.latest!==undefined) assert.equal(typeof tags.latest,'string');
  // A first staged package can be visible only as 0.0.0-stage. This is not
  // a published alpha, and it is not authority to bootstrap OIDC publishing.
  if (!alpha.test(tags.next ?? '') || !record.versions?.[tags.next])
    throw Error('BOOTSTRAP_REQUIRED: no approved next alpha; first stage must be approved');
  alphaParts(tags.next);
  if(tags.latest === bootstrapVersion) {
    assert.ok(tags.next === bootstrapVersion || later(tags.next,bootstrapVersion),'Next predates the first preview');
    checkBootstrap(record.versions[bootstrapVersion]);
    checkBootstrap(await exactVersion(bootstrapVersion,request));
  } else if(tags.latest !== undefined) {
    assert.ok(stable.test(tags.latest) && record.versions[tags.latest]?.name === name &&
      record.versions[tags.latest]?.version === tags.latest,'Unrecognized latest tag');
  }
  return record;
}
async function exactVersion(version, request) {
  const response = await strictRequest(request,packageUrl+'/'+version);
  if(response.status===200) {
    const record=await response.json();
    assert.equal(record.name,name);
    assert.equal(record.version,version);
    return record;
  }
  if(response.status===404 && await response.json()==='version not found: '+version) return null;
  throw Error('Unexpected exact version registry response '+response.status);
}
export async function eligible(version,request=fetch) {
  alphaParts(version);
  const metadata=await meta(request);
  const exact=await exactVersion(version,request);
  if(exact) {
    // Do not re-publish or move dist-tags for an existing version.
    assert.equal(metadata['dist-tags'].next,version,'Existing version is not current next; no tag mutation');
    return false;
  }
  assert.ok(!metadata.versions?.[version],'Registry version indexes disagree');
  assert.ok(later(version,metadata['dist-tags'].next),'Preview version must exceed approved next');
  return true;
}

// The existing SDK/CLI/stdio cold consumer invokes this only after success.
export function retainVerifiedPackage(pack, file, manifest, env=process.env) {
  if(!env.FUNDLIX_VERIFIED_DIR) return;
  assert.ok(!env.FUNDLIX_PUBLIC_TARBALL,'Do not overwrite verification artifact during public readback');
  assert.match(env.GITHUB_SHA,/^[a-f0-9]{40}$/u);
  const bytes=readFileSync(file);
  const receipt={commit:env.GITHUB_SHA,...checkPackage(bytes,file,manifest,'v'+manifest.version)};
  assert.equal(pack.name,name);
  assert.equal(pack.version,receipt.version);
  assert.equal(pack.integrity,receipt.integrity);
  assert.deepEqual(pack.files.map(x=>x.path).sort(),receipt.files);
  writeFileSync(join(env.FUNDLIX_VERIFIED_DIR,'package.tgz'),bytes,{flag:'wx'});
  writeFileSync(join(env.FUNDLIX_VERIFIED_DIR,'receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
}
export function inspect(dir,manifest,tag,commit,expectedSha) {
  assert.match(commit,/^[a-f0-9]{40}$/u);
  const file=join(dir,'package.tgz'),bytes=readFileSync(file);
  const receipt=JSON.parse(readFileSync(join(dir,'receipt.json')));
  const sha256=digest('sha256',bytes);
  assert.equal(sha256,receipt.sha256);
  if(expectedSha!==undefined) {
    assert.match(expectedSha,/^[a-f0-9]{64}$/u);
    assert.equal(sha256,expectedSha);
  }
  assert.deepEqual(receipt,{commit,...checkPackage(bytes,file,manifest,tag)});
  return receipt;
}

export async function verifyPublic(receipt,output,request=fetch,delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))) {
  // Retry only an exact version-not-found reply, never auth/proxy/integrity failure.
  let record;
  for(let attempt=0;attempt<=30;attempt++) {
    record=await exactVersion(receipt.version,request);
    if(record) break;
    if(attempt===30) throw Error('Public preview not visible; inspect registry, do not replay upload');
    await delay(10000);
  }
  assert.equal(record.dist.integrity,receipt.integrity);
  const metadata=await meta(request);
  assert.equal(metadata['dist-tags'].next,receipt.version);
  const url=tarballUrl(receipt.version);
  assert.equal(record.dist.tarball,url);
  const response=await strictRequest(request,url);
  assert.equal(response.status,200,'Public tarball unavailable; rerun consumer only');
  const chunks=[];
  let length=0;
  for await(const chunk of response.body){
    length+=chunk.length;
    assert.ok(length<=receipt.size,'Public tarball exceeds verified size');
    chunks.push(chunk);
  }
  const bytes=Buffer.concat(chunks);
  assert.equal(length,receipt.size);
  assert.equal(digest('sha256',bytes),receipt.sha256);
  assert.equal(sri(bytes),receipt.integrity);
  writeFileSync(output,bytes,{flag:'wx'});
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const env=process.env,manifest=JSON.parse(readFileSync('package.json'));
  assert.equal(env.GITHUB_REPOSITORY,repository);
  assert.equal(env.GITHUB_EVENT_NAME,'push');
  assert.equal(env.GITHUB_REF_PROTECTED,'true');
  assert.equal(env.GITHUB_REF,'refs/tags/v'+manifest.version);
  validate(manifest,env.GITHUB_REF_NAME);
  const mode=process.argv[2];
  const output=(key,value)=>appendFileSync(env.GITHUB_OUTPUT,key+'='+value+'\n');
  if(mode==='check') output('eligible',await eligible(manifest.version));
  else {
    assert.ok(['seal','recheck','consumer'].includes(mode));
    if(mode!=='seal') assert.match(env.EXPECTED_SHA256,/^[a-f0-9]{64}$/u);
    const receipt=inspect(env.FUNDLIX_VERIFIED_DIR,manifest,env.GITHUB_REF_NAME,env.GITHUB_SHA,
      mode==='seal'?undefined:env.EXPECTED_SHA256);
    if(mode==='seal') output('sha256',receipt.sha256);
    if(mode==='recheck') output('eligible',await eligible(manifest.version));
    if(mode==='consumer') await verifyPublic(receipt,env.FUNDLIX_PUBLIC_TARBALL);
  }
}
