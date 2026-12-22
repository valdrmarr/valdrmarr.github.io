"""Run the complete Iron Joker mobile regression suite and check its coverage."""
import argparse
import csv
import json
import os
from pathlib import Path
import subprocess
import sys

from local import HERE
from matrix import EDGES, EDGE_SCENES, PROFILES, SCENES
from touch import COLD, SHORT

OUT = HERE / 'results'


def expected():
    for device, dims in PROFILES.items():
        engine = 'webkit' if device in ('iphone11', 'safari11') else 'chromium'
        for orientation, size in zip('pl', dims):
            for scene in SCENES:
                yield 'main', engine, f'{device}-{orientation}-{scene}', size
    for scene in EDGE_SCENES:
        for w, h in EDGES:
            yield 'edges', 'chromium', f'{scene}-{w}x{h}', (w, h)
    for w, h in SHORT + [(320, 568), (768, 1024)]:
        yield 'touch', 'chromium', f'own-{w}x{h}', (w, h)
    for w, h, scene in COLD:
        yield 'touch', 'chromium', f'{scene}-{w}x{h}', (w, h)
    for scene in ('own', 'rotation'):
        yield 'touch', 'webkit', f'{scene}-414x896', (414, 896)


def summarize(repeat):
    rows = []
    for group, engine, case, dims in expected():
        targets = [group]
        if repeat and group != 'touch':
            targets.append('repeat' if group == 'main' else 'edge-repeat')
        for target in targets:
            path = OUT / target / engine / (case + '.json')
            issues, warnings, delta = [], [], ''
            try:
                data = json.loads(path.read_text(encoding='utf-8'))
                issues.extend(data['fail'])
                warnings = data.get('audit', data).get('warn', [])
                if (data['width'], data['height']) != dims or data['engine'] != engine:
                    issues.append('wrong profile')
                if target != group and 'different' not in data:
                    issues.append('missing pixel comparison')
                delta = data.get('different', '')
                if data['scene'] == 'rotation':
                    if len(data.get('flips', [])) != 8:
                        issues.append('incomplete rotation check')
                    screenshot = path.with_name(case + '-rotated-896x414.png')
                else:
                    screenshot = path.with_suffix('.png')
                if not screenshot.is_file() or not screenshot.stat().st_size:
                    issues.append('missing PNG')
                if group == 'main' and data['scene'] == 'lead' and len(data.get('rotations', [])) != 2:
                    issues.append('incomplete rotation check')
                if group == 'touch' and data['scene'] == 'own':
                    if not data.get('menuRestored') or len(data.get('closes', [])) != 6:
                        issues.append('incomplete close check')
            except (OSError, KeyError, ValueError) as exc:
                issues.append(str(exc))
            rows.append([target, engine, case, *dims, ' | '.join(issues), ' | '.join(warnings), delta])
    OUT.mkdir(exist_ok=True)
    with (OUT / 'summary.csv').open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.writer(f, delimiter=';')
        writer.writerow(['suite', 'engine', 'case', 'width', 'height', 'errors', 'warnings', 'pixel_fraction'])
        writer.writerows(rows)
    for name in sorted({row[0] for row in rows}):
        matched = [r for r in rows if r[0] == name]
        print(f'{name} {sum(not r[5] for r in matched)}/{len(matched)}')
    return any(row[5] for row in rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repeat', action='store_true', help='capture and compare a second series')
    parser.add_argument('--verify-only', action='store_true', help='read existing results, no new captures')
    args = parser.parse_args()
    failed = False
    if not args.verify_only:
        if os.getenv('FILTER'):
            parser.error('Unset FILTER for the complete run')
        commands = [['test_mobile.py'], ['edges.py'], ['touch.py', 'chromium'], ['touch.py', 'webkit']]
        if args.repeat:
            commands += [['test_mobile.py', '--out', OUT / 'repeat', '--compare', OUT / 'main'],
                         ['edges.py', '--out', OUT / 'edge-repeat', '--compare', OUT / 'edges']]
        for cmd in commands:
            rc = subprocess.run([sys.executable, *cmd], cwd=HERE).returncode
            failed |= rc != 0
    return int(summarize(args.repeat) or failed)


if __name__ == '__main__':
    sys.exit(main())
