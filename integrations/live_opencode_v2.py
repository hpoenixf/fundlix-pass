"""OpenCode 2 server, real permission + form replies, loopback model only."""
import base64
import json
import re
import secrets
import subprocess
import time
import urllib.request


def check(oc, root, home, env, provider, approve, seen, mac):
    config = {
        'plugins': [str(root/'opencode')],
        'model': 'fixture/fixture', 'update': 'disable', 'share': 'disabled',
        'providers': {'fixture': {
            'package': '@opencode/ai/providers/openai-compatible', 'name': 'Fixture',
            'settings': {'baseURL': provider, 'apiKey': 'fixture', 'provider': 'fixture'},
            'models': {'fixture': {'name': 'fixture'}}
        }}
    }
    secret = secrets.token_urlsafe()
    headers = {'Content-Type': 'application/json',
               'Authorization': 'Basic ' + base64.b64encode(('opencode:'+secret).encode()).decode()}
    server = dict(env, OPENCODE_PASSWORD=secret, OPENCODE_CONFIG_CONTENT=json.dumps(config),
                  OPENCODE_DISABLE_AUTOUPDATE='1', OPENCODE_CONFIG_PROJECT_DISABLE='1',
                  OPENCODE_DISABLE_MODELS_FETCH='1')
    version = subprocess.check_output([oc, '--version'], cwd=home, env=env, text=True).strip()
    assert version == 'opencode v2.0.6', version
    if mac:
        interactive(oc, home, env, config, approve, seen)
        seen.clear()
    with subprocess.Popen([oc, 'serve', '--hostname', '127.0.0.1', '--port', '0'],
                          cwd=home, env=server, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          text=True) as proc:
        try:
            for line in proc.stdout:
                found = re.search('http://127.0.0.1:[0-9]+', line)
                if found:
                    break
            assert found

            def api(path, body=None, method=None):
                request = urllib.request.Request(found[0]+'/api'+path, headers=headers, method=method,
                    data=json.dumps(body).encode() if body is not None else None)
                with urllib.request.urlopen(request, timeout=30) as resp:
                    if resp.status != 204:
                        result = json.load(resp)
                        return result.get('data', result)

            def session(**options):
                return api('/session', dict(title='test', location={'directory': str(home)}, **options))['id']

            def pending(path):
                for _ in range(200):
                    rows = api(path)
                    if rows:
                        assert len(rows) == 1
                        return rows[0]
                    time.sleep(.05)
                raise AssertionError('Missing OpenCode prompt: ' + path.split('/')[-1])

            def tool(sid, name, decision=None, answer=None):
                path = '/session/'+sid
                start = len(seen)
                api(path+'/prompt', {'text': name})
                if decision:
                    request = pending(path+'/permission')
                    assert request['sessionID'] == sid and request['action'] == 'question'
                    assert request['source']['type'] == 'tool' and 'Pass' in request['message']
                    assert not request.get('save')
                    api(path+'/permission/'+request['id']+'/reply', {'decision': decision})
                    if decision != 'reject':
                        form = pending(path+'/form')
                        assert form['sessionID'] == sid and 'pass_read' in form['fields'][0]['title']
                        for key in ('messageID', 'id'):
                            assert form['metadata']['tool'][key] == request['source'][key]
                        target = path+'/form/'+form['id']
                        if answer is None:
                            api(target, method='DELETE')
                        else:
                            api(target+'/reply', {'answer': {'q0': answer}})
                api('/experimental'+path+'/wait', {})
                assert not api(path+'/permission') and not api(path+'/form')
                assert len(seen) >= start+2
                tools = {t['function']['name'] for t in seen[start]['tools']}
                assert {'pass_clear', 'pass_read', 'pass_status', 'pass_request'} <= tools
                result = seen[-1]['messages'][-1]
                assert result['role'] == 'tool'
                if decision:
                    assert result['tool_call_id'] == request['source']['id']
                return result['content']

            a, b = session(), session()
            code = re.search('share ([a-f0-9]{32})', tool(a, 'pass_request'))[1]
            child = api('/session/'+a+'/fork', {})
            assert child.get('fork') or child.get('parentID')
            assert 'unavailable' in tool(child['id'], 'pass_request')
            approve(env, code)
            assert 'No Pass request' in tool(b, 'pass_read')
            assert 'Approved' in tool(a, 'pass_status')
            for decision, answer in [('reject', None), ('once', None), ('once', 'Deny'), ('always', 'Allow once')]:
                assert 'cancelled' in tool(a, 'pass_read', decision, answer)
                assert 'Approved' in tool(a, 'pass_status')
            assert 'paper kites' not in json.dumps(seen) and 'other fixture' not in json.dumps(seen)
            # 2.0.6 can leave a prompt visible when the execution is interrupted.
            # Answering it late must neither disclose nor consume the grant.
            path = '/session/'+a
            for stage in ('permission', 'form'):
                api(path+'/prompt', {'text': 'pass_read'})
                req = pending(path+'/permission')
                if stage == 'form':
                    api(path+'/permission/'+req['id']+'/reply', {'decision': 'once'})
                    pending(path+'/form')
                assert api(path+'/interrupt', {})['interrupted']
                api('/experimental'+path+'/wait', {})
                if api(path+'/permission'):
                    api(path+'/permission/'+req['id']+'/reply', {'decision': 'once'})
                    pending(path+'/form')
                for form in api(path+'/form'):
                    api(path+'/form/'+form['id']+'/reply', {'answer': {'q0': 'Allow once'}})
                assert 'Approved' in tool(a, 'pass_status')
                assert 'paper kites' not in json.dumps(seen)
            print(version, 'interrupted permission and form, late replies refused')
            assert 'paper kites' in tool(a, 'pass_read', 'once', 'Allow once')
            assert 'No Pass request' in tool(a, 'pass_read')
            assert 'other fixture' not in json.dumps(seen)
            print(version, 'native permission, form, cancellation, once, fork, isolation and replay OK')
            seen.clear()
            code = re.search('share ([a-f0-9]{32})', tool(b, 'pass_request'))[1]
            approve(env, code)
            assert 'Revoked' in tool(b, 'pass_clear')
            assert 'No Pass request' in tool(b, 'pass_read')
            denied = session(permissions=[{'action': 'question', 'resource': '*', 'effect': 'deny'}])
            code = re.search('share ([a-f0-9]{32})', tool(denied, 'pass_request'))[1]
            approve(env, code)
            assert 'cancelled' in tool(denied, 'pass_read')
            assert 'Revoked' in tool(denied, 'pass_clear')
            assert 'paper kites' not in json.dumps(seen) and 'other fixture' not in json.dumps(seen)
            print(version, 'revocation and host deny OK')
            if mac:
                assert 'share ' in tool(b, 'pass_request')
                print(version, 'waiting for real request expiry', flush=True)
                time.sleep(182)
                assert 'already inactive' in tool(b, 'pass_clear')
                code = re.search('share ([a-f0-9]{32})', tool(b, 'pass_request'))[1]
                approve(env, code)
                assert 'paper kites' in tool(b, 'pass_read', 'once', 'Allow once')
                assert 'other fixture' not in json.dumps(seen)
                print(version, 'expiry, reapproval and read OK')
        finally:
            proc.terminate()


def interactive(oc, home, env, config, approve, seen):
    """Exercise the actual standalone TUI in the disposable profile."""
    import pexpect
    profile = dict(env, TERM='xterm-256color', COLORTERM='truecolor',
                   OPENCODE_CONFIG_CONTENT=json.dumps(config), OPENCODE_CONFIG_PROJECT_DISABLE='1',
                   OPENCODE_DISABLE_MODELS_FETCH='1', OPENCODE_DISABLE_AUTOUPDATE='1')
    child = pexpect.spawn(oc, ['--standalone'], cwd=str(home), env=profile, encoding='utf8',
                          dimensions=(38, 125), timeout=30)
    try:
        child.expect_exact('Ask anything')
        child.expect_exact('fixture')
        time.sleep(1)
        child.send('pass_request')
        time.sleep(.35)
        child.send('\r')
        child.expect_exact('Done')
        code = re.search('share ([a-f0-9]{32})', json.dumps(seen))
        assert code
        approve(env, code[1])
        child.send('pass_read')
        time.sleep(.35)
        child.send('\r')
        child.expect_exact('Permission required')
        child.expect_exact('Allow once')
        assert 'paper kites' not in json.dumps(seen)
        child.send('\r')
        child.expect_exact('selected Pass memory')
        child.expect_exact('Allow once')
        assert 'paper kites' not in json.dumps(seen)
        child.send('\x1b[B')
        child.send('\r')
        child.expect_exact('Done')
        assert 'paper kites' in json.dumps(seen) and 'other fixture' not in json.dumps(seen)
        print('OpenCode 2 standalone TUI showed both prompts and delivered only the approved fixture')
    finally:
        child.close(force=True)
