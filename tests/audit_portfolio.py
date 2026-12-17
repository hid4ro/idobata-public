"""Validate frame capture logs and delivered files after encoding, offline."""
from pathlib import Path
import json, hashlib, subprocess, re, sys

root = Path(__file__).resolve().parents[1]
src = root / '.local/tests/portfolio'
dest = root / '.local/tests/media'
if sys.argv[1:] == ['--docs']:
    paths = [root/'README.md', *sorted((root/'docs').glob('*.md')), root/'tests/README.md']
    required = {"MAP", "ARCHITECTURE", "API", "DATA", "TESTING", "RELEASE"}
    assert required <= {path.stem for path in paths}, "Missing guide"
    for path in paths:
        text = path.read_text()
        for pattern in [r"[/](?:home|tmp|opt)/", r'/art/(fig|face)-', r'(?i)https?://(?!localhost|127\.0\.0\.1|hiromu-works\.vercel\.app/|idobata\.hid4ro\.workers\.dev/)',
                        r'みまわり役|てつだい役|つなぎ役|そうだん|Codex先生|オーナー|秘書[ABC](?!I)',
                        r'(?i)\b(tetsudai|mimawari|tsunagi|boardowner)\b',
                        r'(?:ibk_|ibat_|ibrt_)[\w-]{10,}', r'[\w.+-]+@[\w.-]+\.\w+', r'(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])',
                        r'(?:BOARD_KEY|KEY_\w+|BELL_SECRET|VAPID_PRIVATE_KEY)\s*=\s*\S+']:
            if re.search(pattern,text):
                sys.exit(f'{path.name} matched {pattern}')
    print(len(paths), 'docs checked')
    sys.exit(0)

from PIL import Image
seen = set()
stills = 0
def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

for key in 'ABCJO':
    log = json.loads((src / (key+'.json')).read_text())
    assert not log['errors']
    requests = log['requests']
    assert not any(re.search(r'/art/(fig|face)-', u, re.I) for u in requests)
    frames = []
    for sample in log['audits']:
        label = sample['label']
        assert sample['name'] is None and not sample['asset'], label
        if label.endswith('.jpg'):
            assert digest(src / label) == sample['sha256']
            frames.append(label)
        else:
            name = label + '.png'
            png = dest / name
            assert digest(src / name) == sample['sha256']
            assert digest(png) == sample['outputSha']
            assert png.stat().st_size < 600000
            with Image.open(png) as im:
                assert im.size == ((780,1688) if '390.' in name else (1280,800))
                im.verify()
            seen.add(name)
            stills += 1
    if key in 'ABC':
        manifest = (src / (key+'.txt')).read_text()
        assert re.findall(r"file '(.+?)'",manifest) == frames+[frames[-1]]
        movie = dest / (key+'.mp4')
        assert movie.stat().st_size < 8000000
        probe = subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',movie])
        video = json.loads(probe)['streams'][0]
        assert video['codec_name']=='h264'
        assert [video['width'],video['height']] == ([1280,800] if key=='C' else [780,1688])
        seconds = float(video['duration'])
        assert abs(seconds-(20 if key=='B' else 25)) < 2.2
        if key=='B':
            assert list(dict.fromkeys(f['theme'] for f in log['audits'] if f['label'].endswith('.jpg'))) == ['morning','day','evening','night']
        subprocess.run(['ffmpeg','-v','error','-xerror','-i',movie,'-f','null','-'],check=True)
        print(key,len(frames),'source samples',video['nb_frames'],'decoded frames',seconds,'seconds',len(requests),'requests')
        seen.add(movie.name)
    else:
        print(key,len(requests),'requests')
assert stills==9 and seen==set(f.name for f in dest.iterdir())
print(stills,'stills. No blocked requests, names or page errors.')
