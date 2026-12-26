import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { validate, packageFiles, eligible, inspect, verifyPublic, retainVerifiedPackage } from '../scripts/npm-release.mjs';
import { workspace } from './fixtures.mjs';

const name='@fundlix/pass', url='https://registry.npmjs.org/@fundlix%2fpass';
const version='0.1.0-alpha.2', next='0.1.0-alpha.1';
const published=installedVersion=>({name,version:installedVersion});
const manifest={name,version,repository:{url:'git+https://github.com/hpoenixf/fundlix-pass.git'},
  private:false,publishConfig:{access:'public',tag:'next',registry:'https://registry.npmjs.org/'},
  files:['src/fixture.mjs']};
const json=(status,data)=>new Response(JSON.stringify(data),{status});
const metadata=(tags={'next':next},versions={[next]:published(next)})=>({name,'dist-tags':tags,versions});
const request=(entries,calls=[])=>async (target)=>{
  calls.push(target);
  assert.ok(entries.has(target),'Unexpected network request in synthetic fixture');
  return entries.get(target)();
};
const absent=(v=version)=>()=>json(404,'version not found: '+v);
const entries=(meta=metadata(),exact=absent())=>new Map([
  [url,()=>json(200,meta)],[url+'/'+version,exact]
]);

test('only canonical protected preview manifest identity and next tag are accepted',()=>{
  validate(manifest,'v'+version);
  assert.deepEqual(packageFiles(manifest),['LICENSE','README.md','package.json','src/fixture.mjs']);
  for(const pkg of [
    {...manifest,name:'@fundlix/data'}, {...manifest,version:'0.1.0'},
    {...manifest,private:true},{...manifest,publishConfig:{...manifest.publishConfig,tag:'latest'}},
    {...manifest,repository:{url:'git+https://github.com/other/repo.git'}},
    {...manifest,dependencies:{}},{...manifest,files:['.env']}
  ]) assert.throws(()=>validate(pkg,'v'+version));
  assert.throws(()=>validate(manifest,'v0.1.0-alpha.3'));
});

test('initial package absence, placeholder and unapproved next fail closed; no publishing eligibility',async()=>{
  const calls=[];
  await assert.rejects(eligible(version,request(new Map([[url,()=>json(404,{error:'Not found'})]]),calls)),
    /BOOTSTRAP_REQUIRED/);
  assert.deepEqual(calls,[url]);
  for(const meta of [
    metadata({latest:'0.0.0-stage'},{'0.0.0-stage':published('0.0.0-stage')}),
    metadata({next:'0.0.0-stage'},{'0.0.0-stage':published('0.0.0-stage')}),
    metadata({next},{}), metadata({next,latest:next})
  ]) await assert.rejects(eligible(version,request(entries(meta))));
  await assert.rejects(eligible(version,request(new Map([[url,()=>json(403,{error:'auth'})]]))),
    /Unexpected package registry response/);
});

test('only a newer alpha with exact version-specific absence is eligible; existing version never uploads',async()=>{
  assert.equal(await eligible(version,request(entries())),true);
  const current=metadata({next:version},{[version]:published(version)});
  assert.equal(await eligible(version,request(entries(current,()=>json(200,published(version))))),false);
  await assert.rejects(eligible(version,request(entries(metadata(),()=>json(404,{error:'proxy'})))));
  await assert.rejects(eligible(version,request(entries(metadata(),()=>json(401,{error:'auth'})))));
  await assert.rejects(eligible(version,request(entries(metadata({next:'0.1.0-alpha.10'},
    {'0.1.0-alpha.10':published('0.1.0-alpha.10')})))),/must exceed/);
  await assert.rejects(eligible(version,request(entries(metadata({next},{[next]:published(next),[version]:published(version)})))),
    /indexes disagree/);
});

function archive(t) {
  const root=workspace(t), src=join(root,'input'), packageDir=join(src,'package'), out=join(root,'verified');
  mkdirSync(join(packageDir,'src'),{recursive:true});
  mkdirSync(out);
  writeFileSync(join(packageDir,'package.json'),JSON.stringify(manifest));
  writeFileSync(join(packageDir,'README.md'),'synthetic fixture');
  writeFileSync(join(packageDir,'LICENSE'),'fixture');
  writeFileSync(join(packageDir,'src','fixture.mjs'),'export const fixture = 1;');
  const file=join(root,'candidate.tgz');
  execFileSync('tar',['-czf',file,'-C',src,...packageFiles(manifest).map(x=>'package/'+x)]);
  const bytes=readFileSync(file), integrity='sha512-'+createHash('sha512').update(bytes).digest('base64');
  const commit='a'.repeat(40),env={GITHUB_SHA:commit,FUNDLIX_VERIFIED_DIR:out};
  retainVerifiedPackage({name,version,integrity,files:packageFiles(manifest).map(path=>({path}))},file,manifest,env);
  const receipt=JSON.parse(readFileSync(join(out,'receipt.json')));
  return {root,out,bytes,commit,receipt};
}
test('retained tested archive is exact by digest, commit and allowlist; refuse replacement',t=>{
  const a=archive(t);
  assert.deepEqual(inspect(a.out,manifest,'v'+version,a.commit,a.receipt.sha256),a.receipt);
  assert.throws(()=>inspect(a.out,manifest,'v'+version,'b'.repeat(40),a.receipt.sha256));
  assert.throws(()=>inspect(a.out,manifest,'v'+version,a.commit,'0'.repeat(64)));
  writeFileSync(join(a.out,'package.tgz'),Buffer.concat([a.bytes,Buffer.from('tampered')]));
  assert.throws(()=>inspect(a.out,manifest,'v'+version,a.commit,a.receipt.sha256));
});

test('public consumer accepts only exact bytes, version, next and integrity; no fallback',async t=>{
  const a=archive(t), target='https://registry.npmjs.org/@fundlix/pass/-/pass-'+version+'.tgz';
  const exact={name,version,dist:{integrity:a.receipt.integrity,tarball:target}};
  const publicMeta=metadata({next:version},{[version]:published(version)});
  const requests=(record=exact,body=a.bytes,meta=publicMeta)=>new Map([
    [url+'/'+version,()=>json(200,record)],[url,()=>json(200,meta)],[target,()=>new Response(body)]
  ]);
  const output=join(a.root,'public.tgz');
  await verifyPublic(a.receipt,output,request(requests()));
  assert.deepEqual(readFileSync(output),a.bytes);
  for(const [label,map] of [
    ['integrity',requests({...exact,dist:{...exact.dist,integrity:'sha512-wrong'}})],
    ['different-bytes',requests(exact,Buffer.from('different'))],
    ['wrong-tag',requests(exact,a.bytes,metadata())],
    ['redirect-destination',requests({...exact,dist:{...exact.dist,tarball:'https://example.org/bad.tgz'}})]
  ]) {
    const path=join(a.root,label+'.tgz');
    await assert.rejects(verifyPublic(a.receipt,path,request(map)));
    assert.equal(existsSync(path),false);
  }
  // Registry propagation of an exact missing version retries without upload.
  const map=requests();
  let attempts=0, waits=0;
  map.set(url+'/'+version,()=>++attempts===1?json(404,'version not found: '+version):json(200,exact));
  await verifyPublic(a.receipt,join(a.root,'after-lag.tgz'),request(map),async()=>{waits++});
  assert.equal(waits,1);
});
