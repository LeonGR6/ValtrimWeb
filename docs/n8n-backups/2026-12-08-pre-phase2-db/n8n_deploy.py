"""Phase 2 (database rules) deployment helper for the n8n workflow "valtrim.inc App v2".

Usage:
  python3 n8n_deploy.py backup   # download full workflow, compare live fields with local backups
  python3 n8n_deploy.py deploy   # replace the 4 fields with the Phase 0 files and publish
  python3 n8n_deploy.py verify   # compare live fields with the Phase 0 files
  python3 n8n_deploy.py rollback # restore the full workflow saved in workflow-full-backup.json

The API key is read from the n8n-mcp entry in ~/.claude.json and never printed.
"""
import hashlib
import json
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path

WORKFLOW_ID = '6x9CMCsqkfxde7KZ'
REPO = Path('/Users/andrespc/Desktop/ValtrimWeb')
BACKUP_DIR = REPO / 'docs/n8n-backups/2026-12-08-pre-phase2-db'

FIELDS = [
    # (node name, parameter, phase0 file, backup file, prefix)
    ('Reconcile PDF vs QB V2', 'jsCode', 'docs/n8n-reconcile-v2-code-node.js', 'n8n-reconcile-v2-code-node.js', ''),
    ('Apply AI Corrections V2', 'jsCode', 'docs/n8n-apply-ai-corrections-v2.js', 'n8n-apply-ai-corrections-v2.js', ''),
    ('Build Final Clean JSON', 'jsCode', 'docs/n8n-build-final-clean-json.js', 'n8n-build-final-clean-json.js', ''),
    ('AI Review Reconciliation', 'text', 'docs/n8n-reconcile-v2-ai-review-prompt.md', 'ai-review-reconciliation-prompt.txt', '='),
]


def find_config():
    data = json.loads((Path.home() / '.claude.json').read_text())
    found = []

    def walk(node):
        if isinstance(node, dict):
            for key, value in node.items():
                if key == 'mcpServers' and isinstance(value, dict):
                    for name, cfg in value.items():
                        if 'n8n' in name.lower() and isinstance(cfg, dict):
                            env = cfg.get('env') or {}
                            if env.get('N8N_API_KEY') and env.get('N8N_API_URL'):
                                found.append((env['N8N_API_URL'].rstrip('/'), env['N8N_API_KEY']))
                else:
                    walk(value)
        elif isinstance(node, list):
            for item in node:
                walk(item)

    walk(data)
    if not found:
        sys.exit('No n8n API configuration found in ~/.claude.json')
    return found[0]


BASE_URL, API_KEY = find_config()


def api(method, path, body=None):
    url = f'{BASE_URL}/api/v1{path}'
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(url, data=data, method=method, headers={
        'X-N8N-API-KEY': API_KEY,
        'Accept': 'application/json',
        'Content-Type': 'application/json',
    })
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return json.loads(response.read() or b'{}')
    except urllib.error.HTTPError as error:
        sys.exit(f'{method} {path} failed: HTTP {error.code} {error.read()[:600].decode(errors="replace")}')


def sha(text):
    return hashlib.sha1(text.encode()).hexdigest()[:12]


def node_field(workflow, node_name, parameter):
    nodes = [node for node in workflow['nodes'] if node['name'] == node_name]
    if len(nodes) != 1:
        sys.exit(f'Expected exactly one node named {node_name!r}, found {len(nodes)}')
    return nodes[0]['parameters'][parameter]


def compare(workflow, source):
    all_equal = True
    for node_name, parameter, phase0_file, backup_file, prefix in FIELDS:
        live = node_field(workflow, node_name, parameter)
        expected_path = REPO / phase0_file if source == 'phase0' else BACKUP_DIR / backup_file
        expected = expected_path.read_text()
        if source == 'phase0':
            expected = prefix + expected
        equal = live == expected
        if not equal and live.rstrip() == expected.rstrip():
            note = 'equal except trailing whitespace'
        else:
            note = 'EQUAL' if equal else 'DIFFERENT'
        all_equal = all_equal and equal
        print(f'  {node_name:28} live={sha(live)} ({len(live)} chars)  {source}={sha(expected)} ({len(expected)} chars)  -> {note}')
    return all_equal


def summary(workflow):
    keys = ['id', 'name', 'active', 'updatedAt', 'versionId', 'activeVersionId']
    return {key: workflow.get(key) for key in keys if key in workflow}



IF_NODE = 'QuickBooks PO Found?1'
RECONCILE = 'Reconcile PDF vs QB V2'
LOAD = 'Load Normalization Rules'
ATTACH = 'Attach Normalization Rules'
LOAD_SQL = (REPO / 'docs/n8n-load-normalization-rules.sql').read_text()
ATTACH_JS = (REPO / 'docs/n8n-attach-normalization-rules.js').read_text()
ALLOWED_SETTINGS = {
    'saveExecutionProgress', 'saveManualExecutions', 'saveDataErrorExecution',
    'saveDataSuccessExecution', 'executionTimeout', 'errorWorkflow', 'timezone',
    'executionOrder', 'callerPolicy', 'callerIds', 'timeSavedPerExecution', 'availableInMCP',
}


def put(workflow):
    body = {
        'name': workflow['name'],
        'nodes': workflow['nodes'],
        'connections': workflow['connections'],
        'settings': {k: v for k, v in (workflow.get('settings') or {}).items() if k in ALLOWED_SETTINGS},
    }
    if workflow.get('staticData') is not None:
        body['staticData'] = workflow['staticData']
    updated = api('PUT', f'/workflows/{WORKFLOW_ID}', body)
    print('After PUT:', summary(updated))
    if updated.get('active') and updated.get('activeVersionId') and updated.get('activeVersionId') != updated.get('versionId'):
        print('Draft differs from published version; publishing...')
        print('After publish:', summary(api('POST', f'/workflows/{WORKFLOW_ID}/activate')))


def node(workflow, name):
    found = [item for item in workflow['nodes'] if item['name'] == name]
    return found[0] if found else None


def main_targets(workflow, source, output=0):
    outputs = workflow['connections'].get(source, {}).get('main', [])
    return [entry['node'] for entry in (outputs[output] if len(outputs) > output else [])]


def check_wiring(workflow):
    ok = (
        main_targets(workflow, IF_NODE) == [LOAD]
        and main_targets(workflow, LOAD) == [ATTACH]
        and main_targets(workflow, ATTACH) == [RECONCILE]
    )
    load = node(workflow, LOAD)
    attach = node(workflow, ATTACH)
    ok = ok and load is not None and attach is not None
    ok = ok and load['parameters'].get('query') == LOAD_SQL and attach['parameters'].get('jsCode') == ATTACH_JS
    ok = ok and load.get('onError') == 'continueRegularOutput' and load.get('alwaysOutputData') is True and load.get('executeOnce') is True
    print('  wiring IF -> Load -> Attach -> Reconcile:', main_targets(workflow, IF_NODE), main_targets(workflow, LOAD), main_targets(workflow, ATTACH))
    return ok


command = sys.argv[1] if len(sys.argv) > 1 else 'backup'
workflow = api('GET', f'/workflows/{WORKFLOW_ID}')
print('Live workflow:', summary(workflow))

if command == 'backup':
    target = BACKUP_DIR / 'workflow-full-backup.json'
    target.write_text(json.dumps(workflow, indent=2, ensure_ascii=False))
    print(f'Saved full workflow ({len(workflow["nodes"])} nodes) to {target}')
    for node_name, parameter, _repo_file, backup_file, _prefix in FIELDS:
        (BACKUP_DIR / backup_file).write_text(node_field(workflow, node_name, parameter))
    print('Saved the 4 live code/prompt fields next to the backup. Targets of', IF_NODE, '=', main_targets(workflow, IF_NODE))

elif command == 'deploy':
    full_backup = json.loads((BACKUP_DIR / 'workflow-full-backup.json').read_text())
    if full_backup.get('updatedAt') != workflow.get('updatedAt'):
        sys.exit('Workflow changed since the backup was taken; run backup again before deploying.')
    if main_targets(workflow, IF_NODE) != [RECONCILE]:
        sys.exit(f'Unexpected wiring: {IF_NODE} -> {main_targets(workflow, IF_NODE)}; expected [{RECONCILE!r}].')
    if node(workflow, LOAD) or node(workflow, ATTACH):
        sys.exit('Rule nodes already exist; nothing deployed.')

    for node_name, parameter, repo_file, _backup_file, prefix in FIELDS:
        node(workflow, node_name)['parameters'][parameter] = prefix + (REPO / repo_file).read_text()

    sql_node = node(workflow, 'Execute a SQL query')
    reconcile = node(workflow, RECONCILE)
    x, y = reconcile['position']
    workflow['nodes'].append({
        'parameters': {'operation': 'executeQuery', 'query': LOAD_SQL, 'options': {}},
        'id': str(uuid.uuid4()),
        'name': LOAD,
        'type': 'n8n-nodes-base.postgres',
        'typeVersion': sql_node['typeVersion'],
        'position': [x, y + 260],
        'credentials': sql_node['credentials'],
        'executeOnce': True,
        'alwaysOutputData': True,
        'onError': 'continueRegularOutput',
        'notes': 'Reads public.normalization_rules (Supabase valtrimapp). On error the reconciliation uses the rules built into its code.',
    })
    workflow['nodes'].append({
        'parameters': {'jsCode': ATTACH_JS},
        'id': str(uuid.uuid4()),
        'name': ATTACH,
        'type': 'n8n-nodes-base.code',
        'typeVersion': 2,
        'position': [x + 220, y + 260],
    })

    connections = workflow['connections']
    if_outputs = connections[IF_NODE]['main']
    if_outputs[0] = [entry for entry in if_outputs[0] if entry['node'] != RECONCILE] + [{'node': LOAD, 'type': 'main', 'index': 0}]
    connections[LOAD] = {'main': [[{'node': ATTACH, 'type': 'main', 'index': 0}]]}
    connections[ATTACH] = {'main': [[{'node': RECONCILE, 'type': 'main', 'index': 0}]]}
    put(workflow)

elif command == 'rollback':
    put(json.loads((BACKUP_DIR / 'workflow-full-backup.json').read_text()))
    print('Restored fields vs saved backup:')
    compare(api('GET', f'/workflows/{WORKFLOW_ID}'), 'backup')

elif command == 'verify':
    print('Live (draft) fields vs repo files:')
    draft_ok = compare(workflow, 'phase0') and check_wiring(workflow)
    print('Draft matches repo files and wiring:', draft_ok)
    active_version = workflow.get('activeVersion')
    if isinstance(active_version, dict) and active_version.get('nodes'):
        published = {'nodes': active_version['nodes'], 'connections': active_version.get('connections', {})}
        print('Published version fields vs repo files:')
        published_ok = compare(published, 'phase0') and check_wiring(published)
        print('Published matches repo files and wiring:', published_ok)
