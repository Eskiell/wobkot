from http.server import HTTPServer, SimpleHTTPRequestHandler
import json
from pathlib import Path
from socket import create_connection
from ssl import SSLContext, PROTOCOL_TLS_SERVER

ROOT = Path(__file__).resolve().parent
PAYLOAD_DIR = ROOT / 'src' / 'ps5'


def payload_path(name):
    if not isinstance(name, str) or Path(name).name != name:
        raise ValueError('Invalid payload name')
    if not name.lower().endswith('.elf') or name.lower() == 'elfldr.elf':
        raise ValueError('Select an ELF payload')
    path = (PAYLOAD_DIR / name).resolve()
    if path.parent != PAYLOAD_DIR.resolve():
        raise ValueError('Invalid payload path')
    with path.open('rb') as payload:
        if path.stat().st_size < 0x1000 or payload.read(4) != b'\x7fELF':
            raise ValueError('Payload is not an ELF')
    return path


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def json_response(self, status, data):
        body = json.dumps(data).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.split('?', 1)[0] != '/api/payloads':
            return super().do_GET()
        payloads = []
        for path in sorted(PAYLOAD_DIR.iterdir()):
            try:
                path = payload_path(path.name)
                payloads.append({'name': path.name, 'size': path.stat().st_size})
            except (ValueError, OSError):
                continue
        self.json_response(200, {'payloads': payloads, 'target': self.client_address[0]})

    def do_POST(self):
        if self.path.split('?', 1)[0] != '/api/payloads/send':
            return self.json_response(404, {'error': 'Not found'})
        if self.headers.get_content_type() != 'application/json':
            return self.json_response(415, {'error': 'Expected application/json'})
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if length < 1 or length > 4096:
                raise ValueError('Invalid request size')
            request = json.loads(self.rfile.read(length))
            if not isinstance(request, dict):
                raise ValueError('Invalid request')
            path = payload_path(request.get('name'))
        except FileNotFoundError:
            return self.json_response(404, {'error': 'Payload not found'})
        except (ValueError, OSError) as error:
            return self.json_response(400, {'error': str(error)})

        try:
            sent = 0
            with path.open('rb') as payload:
                with create_connection((self.client_address[0], 9021), timeout=10) as connection:
                    while True:
                        chunk = payload.read(0x10000)
                        if not chunk:
                            break
                        connection.sendall(chunk)
                        sent += len(chunk)
        except OSError as error:
            return self.json_response(502, {'error': f'Unable to send {path.name} to elfldr: {error}'})
        self.json_response(200, {'name': path.name, 'bytes': sent})


def main():
    context = SSLContext(PROTOCOL_TLS_SERVER)
    context.load_cert_chain(str(ROOT / 'localhost.pem'))
    httpd = HTTPServer(('0.0.0.0', 443), Handler)
    httpd.socket = context.wrap_socket(httpd.socket, server_side=True)
    print('running server !!')
    httpd.serve_forever()


if __name__ == '__main__':
    main()
