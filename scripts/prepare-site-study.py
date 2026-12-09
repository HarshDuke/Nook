"""Build the private Sky Harbour study from the checked-in, reproducible models."""
from pathlib import Path
from html import escape
import json
import os
import re
import subprocess
import tempfile
import zipfile

root = Path(__file__).resolve().parents[1]
target = root / "public" / "internal-studies"
target.mkdir(exist_ok=True)
def inline(text):
    value = escape(text)
    value = re.sub(r'https?://[^\s<>]+', lambda m: '<a href="'+m[0]+'">Source ↗</a>', value)
    return re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', value)
def document(path):
    html = []
    table = False
    for line in path.read_text().splitlines()+['']:
        if line.startswith('|'):
            cells = [c.strip() for c in line.strip('|').split('|')]
            if all(re.fullmatch(r'[-: ]+', c) for c in cells): continue
            tag = 'td' if table else 'th'
            if not table: html.append('<div class="scroll"><table>')
            table = True
            html.append('<tr>'+''.join(f'<{tag}>{inline(c)}</{tag}>' for c in cells)+'</tr>')
            continue
        if table: html.append('</table></div>'); table=False
        if not line or line.startswith('# '): continue
        if line.startswith('##'): html.append('<h3>'+inline(line.lstrip('# '))+'</h3>')
        else: html.append('<p>'+inline(line)+'</p>')
    return ''.join(html)

with tempfile.TemporaryDirectory() as temp:
    work=Path(temp)
    for folder in ['skyharbour','skyharbour-two-sites']:
        subprocess.run(['node',f'scripts/analyze-{folder}.mjs',str(work/folder)],cwd=root,check=True,stdout=subprocess.DEVNULL)
    two=work/'skyharbour-two-sites'
    stewart=work/'skyharbour'
    portfolio=subprocess.check_output(['node','scripts/sky-portfolio.mjs'],cwd=root,text=True).strip()
    featured=json.loads((root/'src/portal/featured-campuses.json').read_text())
    preview=json.loads(portfolio)
    catalog={site['code']:site for site in preview['sites']}
    preview['sites']=[catalog[code] for code in featured]
    # Build from the workbook's calculator inputs or a supplied model snapshot.
    model_path=os.environ.get('NOOK_STUDY_MODEL_PATH')
    model_file=Path(model_path) if model_path else root/'src/portal/study-model.json'
    preview['workbookModel']=json.loads(model_file.read_text())
    if model_path:
        # Export and portal use the same fixed facility allowance, including older snapshots.
        canonical = json.loads((root/'src/portal/study-model.json').read_text())
        for key in ['backupHours', 'intervalProfiles', 'campuses']:
            preview['workbookModel'][key] = canonical[key]
        preview['workbookModel']['assumptions']['facilityCostPerITMW'] = canonical['assumptions']['facilityCostPerITMW']
    preview_data=json.dumps(preview,separators=(',',':'))
    compact=json.loads(portfolio)
    (target/'sites.json').write_text(json.dumps(compact['sites']))
    del compact['traces']
    portfolio=json.dumps(compact,separators=(',',':'))
    (work/'portfolio-pue-1.25.json').write_text(portfolio)
    page=(root/'src/portal/sky-study.html').read_text().replace('PORTFOLIO_JSON',portfolio.replace('<',r'\u003c'))
    page=page.replace('HANGAR_RESEARCH',document(two/'research-and-method.md')).replace('STEWART_RESEARCH',document(stewart/'research.md'))
    (target/'case.txt').write_text(page)
    preview=(root/'src/portal/study-preview.html').read_text().replace('PORTFOLIO_JSON',preview_data.replace('<',r'\u003c'))
    (target/'preview.txt').write_text(preview)
    engine=root/'src/capacity/gpu-economics.mjs'
    (root/'public/nook-studies/gpu-economics.js').write_bytes(engine.read_bytes())
    for module in ['model','site-scenarios']:
        (root/'public/nook-studies'/(module+'.mjs')).write_bytes((root/'src/capacity'/(module+'.mjs')).read_bytes())
    with zipfile.ZipFile(target/'models.zip','w',zipfile.ZIP_DEFLATED) as z:
        for f in sorted(work.rglob('*')):
            if f.is_file(): z.write(f,f.relative_to(work))
        for folder in ['skyharbour','skyharbour-two-sites']:
            z.write(root/'examples'/folder/'generate.mjs',folder+'/generate.mjs')
