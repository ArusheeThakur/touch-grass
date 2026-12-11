"""Static server for the project plus a tiny frame sink for the showcase export.

  python3 tools/export_server.py [port]      (default 8138), then open
  http://localhost:8138/?demo and run  await TG.export()  in the console.

The page POSTs raw RGBA frames (bottom-up, as glReadPixels returns them); they are piped
straight into ffmpeg (from imageio-ffmpeg, or ffmpeg on PATH) and encoded to
renders/<out> as 1920x1080 H.264 at the page's frame rate, so the file is exactly
frames / fps seconds long.
"""
import json, os, shutil, subprocess, sys
from http.server import HTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlparse, parse_qs

ROOT = Path(__file__).resolve().parent.parent
FFMPEG = os.environ.get('FFMPEG') or shutil.which('ffmpeg')
if not FFMPEG:
    try:
        import imageio_ffmpeg
        FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        pass

job = {}


class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, fmt, *args):
        if not self.path.startswith('/export/frame'):
            super().log_message(fmt, *args)

    def reply(self, obj):
        b = json.dumps(obj).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_POST(self):
        u = urlparse(self.path)
        body = self.rfile.read(int(self.headers.get('Content-Length', 0)))
        if u.path == '/export/status':
            return self.reply({'frames': job.get('frames', 0), 'active': 'proc' in job and job['proc'].poll() is None})
        if u.path == '/export/start':
            q = {k: v[0] for k, v in parse_qs(u.query).items()}
            if job.get('proc') and job['proc'].poll() is None:
                job['proc'].kill()
            out = ROOT / 'renders' / Path(q.get('out', 'showcase.mp4')).name
            w, h, fps = int(q['w']), int(q['h']), int(q['fps'])
            cmd = [FFMPEG, '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{w}x{h}', '-r', str(fps), '-i', '-',
                   '-vf', 'vflip,scale=1920:1080:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '14',
                   '-profile:v', 'high', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
                   '-r', str(fps), '-movflags', '+faststart', str(out)]
            job.update(proc=subprocess.Popen(cmd, stdin=subprocess.PIPE), out=out, frames=0, fps=fps)
            return self.reply({'ok': True})
        if u.path == '/export/frame':
            # frames must arrive in order; a resumed page asks /export/status where to continue
            i = int(parse_qs(u.query).get('i', [job['frames']])[0])
            if i != job['frames']:
                return self.reply({'n': job['frames'], 'skipped': True})
            job['proc'].stdin.write(body)
            job['frames'] += 1
            return self.reply({'n': job['frames']})
        if u.path == '/export/end':
            job['proc'].stdin.close()
            code = job['proc'].wait()
            return self.reply({'ok': code == 0, 'file': str(job['out'].relative_to(ROOT)), 'frames': job['frames'],
                               'seconds': job['frames'] / job['fps']})
        if u.path == '/export/still':   # verification stills -> renders/checks/
            q = {k: v[0] for k, v in parse_qs(u.query).items()}
            d = ROOT / 'renders' / 'checks'
            d.mkdir(parents=True, exist_ok=True)
            (d / Path(q['name']).name).write_bytes(body)
            return self.reply({'ok': True})
        self.send_error(404)


if __name__ == '__main__':
    port = int(sys.argv[1] if len(sys.argv) > 1 else os.environ.get('PORT', 8138))
    print(f'serving {ROOT} on http://localhost:{port}  (ffmpeg: {FFMPEG})', flush=True)
    HTTPServer(('127.0.0.1', port), H).serve_forever()
