#!/usr/bin/env python3
import hashlib, json, os, sys, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLUGIN_DIR = ROOT / 'plugins' / 'soundboard-mic'
MANIFEST = json.loads((PLUGIN_DIR / 'manifest.json').read_text())
DIST = ROOT / 'docs' / 'pool'
DIST.mkdir(parents=True, exist_ok=True)

# Usage: python3 scripts/package.py [BASE_URL]
# BASE_URL should point to the folder containing index.json, e.g.
#   https://user.github.io/repo
# The zip URL becomes: BASE_URL/pool/<zip>
base_url = sys.argv[1].rstrip('/') if len(sys.argv) > 1 else 'https://YOUR_HOST_HERE'

plugin_id = MANIFEST['id']
version = MANIFEST['version']
zip_name = f"{plugin_id}@{version}.zip"
zip_path = DIST / zip_name

# Build zip with manifest.json + dist files at root
with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED) as z:
    z.writestr('manifest.json', json.dumps(MANIFEST, indent='\t') + '\n')
    script_src = PLUGIN_DIR / 'build' / 'js' / 'index.js'
    if not script_src.exists():
        raise SystemExit(
            'Missing built script at plugins/soundboard-mic/build/js/index.js\n'
            'Run `valenced-plugin build` (or `npm run build`) first.'
        )
    z.write(script_src, 'index.js')
    z.write(PLUGIN_DIR / 'loader.jar', 'loader.jar')

data = zip_path.read_bytes()
sha256 = hashlib.sha256(data).hexdigest()
size = len(data)

index = {
    "format": 1,
    "name": "local Valenced plugins",
    "description": "Local forked/modified Valenced plugins.",
    "plugins": {
        plugin_id: {
            "name": MANIFEST['name'],
            "description": MANIFEST['description'],
            "author": MANIFEST.get('author', ''),
            "icon": MANIFEST.get('icon'),
            "channels": { "latest": version },
            "versions": {
                version: {
                    "url": f"{base_url}/pool/{zip_name}",
                    "sha256": sha256,
                    "size": size,
                    "dependencies": MANIFEST.get('dependencies', {})
                }
            }
        }
    }
}
(ROOT / 'docs' / 'index.json').write_text(json.dumps(index, indent=2) + '\n')
print('zip:', zip_path)
print('sha256:', sha256)
print('size:', size)
print('index url:', f'{base_url}/index.json')
