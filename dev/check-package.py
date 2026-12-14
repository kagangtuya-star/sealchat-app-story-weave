"""Audit the local CLI archive against the tested build and source permissions."""
import gzip
import hashlib
import json
from pathlib import Path
import re
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / 'manifest.json').read_bytes())
dist = root / 'dist'
archive = dist / 'pack' / f"{manifest['id']}-{manifest['version']}.zip"
with ZipFile(archive) as package:
    assert package.testzip() is None
    assert json.loads(package.read('manifest.json')) == manifest
    assert package.read('frontend/LICENSE.txt') == (root / 'LICENSE').read_bytes()
    assert b'MIT License' in package.read('frontend/THIRD_PARTY_NOTICES.txt')
    html = package.read('frontend/index.html').decode()
    assets = re.findall(r'(?:src|href)="([^"]+)"', html)
    assert len(assets) == 2 and {Path(a).suffix for a in assets} == {'.js', '.css'}
    assert all(re.fullmatch(r'\./static/[\w-]+\.(js|css)', a) for a in assets)
    expected = ['manifest.json', 'backend/worker.js', 'frontend/index.html',
                'frontend/LICENSE.txt', 'frontend/THIRD_PARTY_NOTICES.txt']
    expected.extend('frontend/' + a[2:] for a in assets)
    assert sorted(package.namelist()) == sorted(expected)
    for name in expected:
        data = package.read(name)
        assert data == (dist / name).read_bytes(), name
        assert not re.search(rb'sc_mcp_|scapp_|scrb_|\b(alice|bob|carol|dave)\b', data), name
        print(name, len(data), 'gzip', len(gzip.compress(data, mtime=0)))
print(archive.name, archive.stat().st_size, hashlib.sha256(archive.read_bytes()).hexdigest())
