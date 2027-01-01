"""Loopback-only host acceptance. Use fresh HOME and synthetic records."""
import http.server
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import threading
import urllib.request
import secrets
import sys
import signal

mac = sys.platform == 'darwin'

import pexpect

root = Path(os.environ['PASS_INSTALLED_HOSTS'])
node = shutil.which('node')
oc = shutil.which('opencode')
codex = shutil.which('codex')
isolated = mac or os.environ.get('PASS_ISOLATED_KEYRING') == '1'
seen = []

class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        data = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        seen.append(data)
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        def emit(obj):
            self.wfile.write(('data: ' + json.dumps(obj) + '\n\n').encode())
        if self.path == '/v1/responses':
            response = {'id':'resp_fixture','object':'response','model':'gpt-5.4','output':[],'status':'completed'}
            emit({'type':'response.created','response':dict(response,status='in_progress')})
            emit({'type':'response.completed','response':response})
            return
        msgs = data['messages']
        cmd = msgs[-1]['content']
        call = msgs[-1]['role'] == 'user' and isinstance(cmd, str) and cmd in (
            'pass_request','pass_read','pass_clear','pass_status')
        delta = {'role':'assistant', 'content':'Done'}
        if call:
            delta = {'role':'assistant', 'tool_calls':[{'index':0,'id':'call_'+secrets.token_hex(5),
                     'type':'function','function':{'name':cmd,'arguments':'{}'}}]}
        for part, reason in [(delta,None), ({},'tool_calls' if call else 'stop')]:
            emit({'id':'chatcmpl-test','object':'chat.completion.chunk','created':1,'model':'fixture',
                  'choices':[{'index':0,'delta':part,'finish_reason':reason}]})
        self.wfile.write(b'data: [DONE]\n\n')


password = 'only-disposable-fixture'
def tty(env, args, inputs, expected=0):
    child = pexpect.spawn(node, [str(root/'src/private/cli.mjs'), *args], env=env, timeout=35, encoding='utf8')
    try:
        for value in inputs:
            child.expect_exact(':')
            child.sendline(value)
        child.expect(pexpect.EOF)
        output = child.before
    finally:
        child.close(force=True)
    assert child.exitstatus == expected and password not in output
    return output

def approve(env, code):
    tty(env, ['share',code], [password,'1','SHARE'])

def setup(env):
    tty(env, ['init'], [password,password])
    for text in ['paper kites','other fixture']:
        tty(env, ['add'], [password,text])

def check_codex(home, env, provider):
    assert codex
    Path(env['CODEX_HOME']).mkdir(mode=0o700)
    def run(args):
        return subprocess.run([codex,*args], cwd=home,env=env,timeout=45,stdin=subprocess.DEVNULL,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    assert run(['plugin','marketplace','add',str(root)]).returncode == 0
    assert run(['plugin','add','pass@fundlix']).returncode == 0
    # One invocation at a time in a fresh test home with only the locally built hook.
    # No persistent trust, user settings, credentials or external model endpoint.
    config = Path(env['CODEX_HOME'])/'config.toml'
    config.write_text('model_provider="fixture"\nmodel="gpt-5.4"\n' + config.read_text() +
        '\n[model_providers.fixture]\nname="Fixture"\nwire_api="responses"\nbase_url="' + provider +
        '"\nrequest_max_retries=0\nstream_max_retries=0\n')
    if mac:
        # Review the exact hook in the isolated TUI. Never write a trust hash
        # or use the Linux CI invocation override on a developer desktop.
        print('Review pass@fundlix UserPromptSubmit in the disposable Codex TUI. Exit after trusting.',flush=True)
        subprocess.run([codex, '--no-alt-screen'],env=env,cwd=home,check=True)
        persistent_codex(home,env,provider)
        assert run(['plugin','remove','pass@fundlix']).returncode == 0
        assert run(['plugin','marketplace','remove','fundlix']).returncode == 0
        assert 'pass@fundlix' not in run(['plugin','list']).stdout
        return
    def turn(prompt, thread=None):
        args = ['exec','--dangerously-bypass-hook-trust']
        if thread:
            args += ['resume']
        args += ['--skip-git-repo-check','--json']
        if thread:
            args.append(thread)
        result = run([*args,prompt])
        print('Codex',prompt.split()[1], 'exit', result.returncode, 'provider calls', len(seen))
        assert result.returncode == 0
        return result.stdout
    first = turn('pass request')
    thread = re.search(r'"thread_id"\s*:\s*"([^"]+)"', first)
    assert thread and not seen
    receipt = tty(env, ['pending-codex', thread[1]], [])
    code = re.search('share ([0-9a-f]{32})', receipt)
    assert code and 'paper kites' not in receipt
    turn('pass read bad', thread[1])
    turn('pass status ' + code[1], thread[1])
    assert not seen, 'control prompt reached provider'
    approve(env, code[1])
    read = 'pass read ' + code[1]
    turn(read)
    assert not seen, 'foreign thread reached provider'
    # A blocked receipt must never contain a private record.
    assert 'paper kites' not in turn(read, thread[1])
    assert len(seen)==1 and 'paper kites' in json.dumps(seen) and 'other fixture' not in json.dumps(seen)
    assert 'paper kites' not in turn(read, thread[1])
    assert len(seen)==1, 'replay reached provider'
    print('Codex CLI control turn, thread isolation, read and replay OK')

def persistent_codex(home,env,provider):
    proc = subprocess.Popen([codex,'app-server','--stdio'],env=env,cwd=home,stdin=subprocess.PIPE,
                            stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
    seq=0
    def rpc(method,params):
        nonlocal seq
        seq+=1
        proc.stdin.write(json.dumps({'id':seq,'method':method,'params':params})+'\n')
        proc.stdin.flush()
        while True:
            msg=json.loads(proc.stdout.readline())
            if msg.get('id')==seq:
                assert 'result' in msg, (method, msg.get('error',{}).get('code'))
                return msg['result']
    def turn(thread,prompt):
        rpc('turn/start',{'threadId':thread,'input':[{'type':'text','text':prompt}]})
        while True:
            msg=json.loads(proc.stdout.readline())
            if msg.get('method')=='turn/completed':
                print('Codex',prompt.split()[1], 'provider calls', len(seen))
                return
    def request(thread):
        turn(thread,'pass request')
        receipt = tty(env,['pending-codex',thread],[])
        assert 'paper kites' not in receipt
        return re.search('share ([a-f0-9]{32})',receipt)[1]
    try:
        rpc('initialize',{'clientInfo':{'name':'pass_fixture','version':'1.0'}})
        proc.stdin.write('{"method":"initialized"}\n');proc.stdin.flush()
        first, second = [rpc('thread/start',{'cwd':str(home),'ephemeral':True})['thread']['id'] for _ in range(2)]
        code=request(first)
        assert not seen
        turn(first,'pass status '+code)
        turn(first,'pass read bad')
        approve(env,code)
        turn(second,'pass read '+code)
        assert not seen
        turn(first,'pass read '+code)
        assert len(seen)==1 and 'paper kites' in json.dumps(seen) and 'other fixture' not in json.dumps(seen)
        turn(first,'pass read '+code)
        assert len(seen)==1
        code=request(second)
        approve(env,code)
        turn(second,'pass clear '+code)
        turn(second,'pass read '+code)
        assert len(seen)==1
        rid = re.search('[a-f0-9]{32}',tty(env,['add'],[password,'纸'*600]))[0]
        code=request(second)
        output=tty(env,['share',rid,code],[password],expected=1)
        assert '1500 bytes' in output and 'SHARE' not in output and '纸' not in output
        assert code in tty(env,['pending-codex',second],[])
        approve(env,code)
        turn(second,'pass clear '+code)
        # Reproduce an older approval client with the isolated fixture only.
        # This tests the hook's final guard even after terminal preflight.
        code=request(second)
        subprocess.run([node,'--input-type=module','-e', '''
          import {readFileSync} from 'node:fs';
          import {readBytes,decode,grantFor} from './src/private/vault.mjs';
          import {approve} from './src/private/grants.mjs';
          const {id,code,phrase}=JSON.parse(readFileSync(0));
          const bytes=readBytes();
          approve(code,grantFor(bytes,decode(bytes,Buffer.from(phrase)).keys,id));
        '''],cwd=root,env=env,input=json.dumps(dict(id=rid,code=code,phrase=password)),
            text=True,check=True,timeout=20)
        turn(second,'pass read '+code)
        assert len(seen)==1
        child=pexpect.spawn(node,[str(root/'src/private/cli.mjs'),'revoke',code],env=env,encoding='utf8',timeout=20)
        child.expect(pexpect.EOF);child.close()
        assert child.exitstatus==1 and 'No pending' in child.before
        print('Codex approval, single delivery, replay, clear, size preflight and consumed legacy oversized grant OK')
    finally:
        proc.terminate()
        proc.wait(timeout=10)

def opencode(home, env, provider):
    assert oc
    if mac:
        # Avoid racing the v1 server's background dependency install on cold Macs.
        subprocess.run(['npm', 'install', '--prefix', str(home/'.config/opencode'),
                        '--ignore-scripts', '--no-fund', '--no-audit', '--save-exact',
                        '@opencode-ai/plugin@1.19.6'], cwd=home, env=env, check=True, timeout=120)
    config = {'plugin':[(root/'opencode/index.mjs').as_uri()],
              'model':'fixture/fixture','small_model':'fixture/fixture',
              'enabled_providers':['fixture'], 'permission':{'*':'deny','pass_*':'allow','pass_read':'ask'},
              'provider':{'fixture':{'npm':'@ai-sdk/openai-compatible','name':'Fixture',
              'options':{'baseURL':provider,'apiKey':'fixture'},'models':{'fixture':{'name':'fixture'}}}}}
    import base64
    password = secrets.token_urlsafe()
    basic = 'Basic ' + base64.b64encode(('opencode:'+password).encode()).decode()
    env = dict(env, OPENCODE_SERVER_USERNAME='opencode', OPENCODE_SERVER_PASSWORD=password, OPENCODE_CONFIG_CONTENT=json.dumps(config), OPENCODE_DISABLE_AUTOUPDATE='1',
               OPENCODE_DISABLE_DEFAULT_PLUGINS='1', OPENCODE_DISABLE_MODELS_FETCH='1')
    with subprocess.Popen([oc,'serve','--hostname','127.0.0.1','--port','0'],
                          cwd=home,env=env,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True) as proc:
        try:
            found = None
            for line in proc.stdout:
                found = re.search('http://127.0.0.1:[0-9]+',line)
                if found:
                    break
            assert found
            def api(path, body=None):
                request = urllib.request.Request(found[0]+path, headers={'Content-Type':'application/json', 'Authorization':basic},
                          data=json.dumps(body).encode() if body is not None else None)
                with urllib.request.urlopen(request, timeout=90) as resp:
                    return json.load(resp)
            assert {'pass_request','pass_read','pass_status','pass_clear'} <= set(api('/experimental/tool/ids'))
            def session():
                return api('/session', {'title':'test'})['id']
            def tool(sid, name, decision=None):
                import concurrent.futures, time
                def resolve():
                    for _ in range(150):
                        requests = api('/permission')
                        if requests:
                            assert len(requests)==1
                            item = requests[0]
                            assert item['sessionID']==sid and item['permission']=='pass_read'
                            api('/permission/'+item['id']+'/reply', {'reply':decision})
                            print('OpenCode permission:',decision)
                            return
                        time.sleep(.1)
                    raise AssertionError('Permission not requested')
                if decision:
                    pool = concurrent.futures.ThreadPoolExecutor(1)
                    result = pool.submit(resolve)
                before = api('/session/'+sid+'/message')
                api('/session/'+sid+'/message',{'parts':[{'type':'text','text':name}]})
                if decision:
                    result.result()
                    pool.shutdown()
                history = api('/session/'+sid+'/message')
                calls = [p for m in history[len(before):] for p in m['parts'] if p['type']=='tool']
                assert calls and calls[-1]['tool']==name
                state = calls[-1]['state']
                assert state['status']=='completed', state['status']
                return state['output']
            a, b = session(), session()
            child = api('/session', {'title':'child', 'parentID':a})
            assert child.get('parentID') == a
            assert 'unavailable' in tool(child['id'],'pass_request')
            output = tool(a,'pass_request')
            if not isolated:
                assert 'unavailable' in output
                assert 'No Pass request' in tool(b,'pass_read')
                print('OpenCode real host, local provider and unavailable-keyring refusal OK')
                return
            code = re.search('share ([a-f0-9]{32})',output)[1]
            approve(env, code)
            assert 'No Pass request' in tool(b,'pass_read')
            assert 'Approved' in tool(a,'pass_status')
            assert 'paper kites' not in json.dumps(seen)
            assert 'paper kites' not in tool(a,'pass_read','reject')
            assert 'paper kites' not in json.dumps(seen)
            assert 'paper kites' in tool(a,'pass_read','once')
            assert 'paper kites' in json.dumps(seen)
            assert 'No Pass request' in tool(a,'pass_read')
            seen.clear()
            code = re.search('share ([a-f0-9]{32})',tool(b,'pass_request'))[1]
            approve(env, code)
            assert 'Revoked' in tool(b,'pass_clear')
            assert 'No Pass request' in tool(b,'pass_read')
            assert 'other fixture' not in json.dumps(seen) and 'paper kites' not in json.dumps(seen)
            if mac:
                import time
                assert 'share ' in tool(b,'pass_request')
                print('OpenCode waiting for actual request expiry',flush=True)
                time.sleep(182)
                assert 'already inactive' in tool(b,'pass_clear')
                code = re.search('share ([a-f0-9]{32})',tool(b,'pass_request'))[1]
                approve(env, code)
                assert 'paper kites' in tool(b,'pass_read','once')
                assert 'other fixture' not in json.dumps(seen)
                print('OpenCode expired request cleared, reapproved and read OK')
            print('OpenCode real host session isolation, approval, read and replay OK')
        finally:
            proc.terminate()

with tempfile.TemporaryDirectory() as tmp, http.server.ThreadingHTTPServer(('127.0.0.1',0),Provider) as server:
    home = Path(tmp).resolve()
    tmp = str(home)
    env = dict(PATH=os.environ['PATH'], HOME=tmp, LANG='C.UTF-8', FUNDLIX_PASS_LANG='en',
               FUNDLIX_PASS_NODE=node, FUNDLIX_PASS_PRIVATE='1', CODEX_HOME=tmp+'/codex-home')
    threading.Thread(target=server.serve_forever,daemon=True).start()
    provider = 'http://127.0.0.1:'+str(server.server_port)+'/v1'
    agent = None
    if mac:
        def expired(*_):
            raise TimeoutError('Desktop acceptance deadline reached')
        signal.signal(signal.SIGALRM, expired)
        signal.alarm(480)
        env['FUNDLIX_PASS_MACOS_PREVIEW'] = '1'
    try:
        if isolated:
            setup(env)
        if mac:
            helper = home/'.fundlix-private/PassAgent'
            subprocess.run([node,str(root/'src/private/cli.mjs'),'setup'],cwd=home,env=env,
                           check=True,timeout=200)
            agent = subprocess.Popen([helper,'serve'],cwd=helper.parent,env=env,stdout=subprocess.PIPE)
            assert agent.stdout.readline().startswith(b'Pass agent ready')
        if os.environ.get('PASS_HOST') == 'opencode2':
            from live_opencode_v2 import check
            assert isolated
            check(oc, root, home, env, provider, approve, seen, mac)
        elif os.environ.get('PASS_HOST') == 'codex':
            check_codex(home,env,provider)
        else:
            opencode(home,env,provider)
    finally:
        if mac: signal.alarm(0)
        if agent:
            agent.terminate()
            agent.wait(timeout=10)
