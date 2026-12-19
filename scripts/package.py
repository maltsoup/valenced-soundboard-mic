#!/usr/bin/env python3
import hashlib, json, os, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PLUGIN_DIR = ROOT / 'plugins' / 'soundboard-mic'
MANIFEST = json.loads((PLUGIN_DIR / 'manifest.json').read_text())
DIST = ROOT / 'docs' / 'pool'
DIST.mkdir(parents=True, exist_ok=True)

plugin_id = MANIFEST['id']
version = MANIFEST['version']
zip_name = f"{plugin_id}@{version}.zip"
zip_path = DIST / zip_name

# Build zip with manifest.json + dist files at root
with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED) as z:
    z.writestr('manifest.json', json.dumps(MANIFEST, indent='\t') + '\n')
    # script
    script_src = PLUGIN_DIR / 'js' / 'index.js'
    z.write(script_src, 'index.js')
    # android loader
    loader = PLUGIN_DIR / 'loader.jar'
    z.write(loader, 'loader.jar')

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
                    "url": f"https://YOUR_HOST_HERE/pool/{zip_name}",
                    "sha256": sha256,
                    "size": size,
                    "dependencies": MANIFEST.get('dependencies', {})
                }
            }
        }
    }
}
(ROOT / 'docs' / 'index.json').write_text(json.dumps(index, indent=2) + '\n')
print(zip_path)
print('sha256', sha256)
print('size', size)
