"""Exercise the prebuilt cloud and checker images using disposable Docker containers and volumes."""
import concurrent.futures
from contextlib import contextmanager
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
from pathlib import Path
import secrets
import socket
import ssl
import subprocess
import tempfile
import threading
import time
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
CLOUD = "archboard-cloud:local-qa"
CHECKER = "archboard-checker:local-qa"
LAB = json.loads((ROOT / "challenges/labs/survive-a-zone.lab.json").read_text(encoding="utf-8"))
SOLUTION = json.loads((ROOT / "challenges/labs/survive-a-zone.lab.solution.json").read_text(encoding="utf-8"))
TAG = "archboard-qa-" + secrets.token_hex(4)
LABEL = "com.archboard.local-qa"
CONTAINERS = []
VOLUMES = []


def docker(*args, stdin=None):
    return subprocess.run(["docker", *args], input=stdin, text=True, encoding="utf-8",
                          capture_output=True, check=True, timeout=90).stdout.strip()


def create_volume(suffix):
    name = TAG + "-" + suffix
    docker("volume", "create", "--label", f"{LABEL}={TAG}", name)
    VOLUMES.append(name)
    return name


def start(suffix, image, *options):
    name = TAG + "-" + suffix
    docker("run", "-d", "--name", name, "--label", f"{LABEL}={TAG}", *options, image)
    CONTAINERS.append(name)
    return name


def port(name, internal):
    return int(docker("port", name, f"{internal}/tcp").rsplit(":", 1)[1])


def internal_script(name, script):
    return json.loads(docker("exec", "-i", name, "node", "--input-type=module", "-", stdin=script))


def request(url, *, payload=None, headers=None, context=None, method=None):
    headers = dict(headers or {})
    if payload is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=json.dumps(payload).encode() if payload is not None else None,
                                 headers=headers, method=method)
    try:
        result = urllib.request.urlopen(req, timeout=8, context=context)
    except urllib.error.HTTPError as problem:
        result = problem
    with result as response:
        body = response.read()
        try:
            parsed = json.loads(body)
        except ValueError:
            parsed = body.decode("utf-8")
        return response.status, parsed


def wait_ready(fn):
    end = time.monotonic() + 20
    while time.monotonic() < end:
        try:
            if fn():
                return
        except (OSError, subprocess.CalledProcessError, ValueError):
            pass
        time.sleep(0.25)
    raise RuntimeError("The service did not start.")


def check(label, condition):
    if not condition:
        raise AssertionError(label)
    print("PASS " + label, flush=True)


def insert_fixture(container):
    # The dev-only endpoint listens inside this test container and has no published port.
    script = """
const origin = 'http://127.0.0.1:8788';
const headers = { origin, 'content-type': 'application/json' };
const diagram = %s;
const testers = [];
for (let i = 0; i < 24; i++) {
  const created = await fetch(origin + '/auth/dev', { method: 'POST', headers, body: JSON.stringify({ name: 'Docker fixture ' + i }) });
  if (!created.ok) throw new Error('Test account failed');
  const cookie = created.headers.get('set-cookie').split(';')[0];
  const saved = await fetch(origin + '/api/diagrams', { method: 'POST', headers: { ...headers, cookie }, body: JSON.stringify({ diagram }) });
  if (saved.status !== 201) throw new Error('Could not save test diagram');
  const row = await saved.json();
  testers.push({ id: row.id, cookie });
}
console.log(JSON.stringify(testers));
""" % json.dumps(SOLUTION)
    return internal_script(container, script)


def inspect_fixture(container, fixture):
    script = """
const { cookie, id } = %s;
const response = await fetch('http://127.0.0.1:8788/api/diagrams/' + id, { headers: { cookie } });
const row = await response.json();
console.log(JSON.stringify({ status: response.status, title: row.diagram?.title, version: row.version }));
""" % json.dumps(fixture)
    return internal_script(container, script)


@contextmanager
def tls_proxy(target_port, tls_port):
    with tempfile.TemporaryDirectory(prefix="archboard-tls-") as location:
        cert = Path(location) / "cert.pem"
        key = Path(location) / "key.pem"
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256", "-days", "1",
                        "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
                        "-keyout", str(key), "-out", str(cert)], capture_output=True, check=True, timeout=30)

        class Proxy(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def relay(self):
                upstream = http.client.HTTPConnection("127.0.0.1", target_port, timeout=8)
                try:
                    body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
                    headers = {key: value for key, value in self.headers.items() if key.lower() != "connection"}
                    headers["X-Forwarded-Proto"] = "https"
                    upstream.request(self.command, self.path, body or None, headers=headers)
                    response = upstream.getresponse()
                    payload = response.read()
                    self.send_response(response.status)
                    for key, value in response.getheaders():
                        if key.lower() not in ("connection", "transfer-encoding", "content-length"):
                            self.send_header(key, value)
                    self.send_header("Content-Length", str(len(payload)))
                    self.end_headers()
                    self.wfile.write(payload)
                finally:
                    upstream.close()

            do_GET = do_POST = do_PUT = relay

        server = ThreadingHTTPServer(("127.0.0.1", tls_port), Proxy)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        server.socket = context.wrap_socket(server.socket, server_side=True)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield ssl.create_default_context(cafile=str(cert))
        finally:
            server.shutdown()
            server.server_close()
            thread.join()


def process_sample(container):
    result = docker("exec", container, "sh", "-c",
                    "head -1 /sys/fs/cgroup/cpu.stat; grep '^VmRSS:' /proc/1/status")
    cpu, rss = result.splitlines()
    return int(cpu.split()[1]), int(rss.split()[1]) * 1024


def measure(container, http_port, testers):
    # Measure the real authenticated SQLite list route with dedicated fixtures, away from the user database.
    time.sleep(0.3)
    idle_cpu, resident = process_sample(container)
    idle_start = time.monotonic()
    time.sleep(3)
    idle_end, _ = process_sample(container)
    idle_cpu_per_second = (idle_end - idle_cpu) / (time.monotonic() - idle_start)
    clients, target, seconds = 12, 200, 8
    before_cpu, _ = process_sample(container)
    start_at = time.monotonic() + 0.2

    def client(index):
        connection = http.client.HTTPConnection("127.0.0.1", http_port, timeout=5)
        latencies, errors = [], []
        try:
            for n in range(index, target * seconds, clients):
                due = start_at + n / target
                time.sleep(max(0, due - time.monotonic()))
                sent_at = time.perf_counter()
                cookie = testers[(n // clients + index * 2) % len(testers)]["cookie"].replace("archboard_session", "__Host-archboard_session", 1)
                connection.request("GET", "/api/diagrams", headers={"Cookie": cookie})
                response = connection.getresponse()
                data = json.loads(response.read())
                if response.status == 200 and len(data.get("diagrams", [])) == 1:
                    latencies.append((time.perf_counter() - sent_at) * 1000)
                else:
                    errors.append(response.status)
        finally:
            connection.close()
        return latencies, errors

    with concurrent.futures.ThreadPoolExecutor(max_workers=clients) as pool:
        pending = [pool.submit(client, index) for index in range(clients)]
        time.sleep(4)
        _, active_rss = process_sample(container)
        results = [future.result() for future in pending]
    elapsed = time.monotonic() - start_at
    final_cpu, last_rss = process_sample(container)
    observed = sorted(latency for latencies, _ in results for latency in latencies)
    errors = [error for _, statuses in results for error in statuses]
    check("the measured authenticated diagrams workload returns all 1,600 responses successfully",
          len(observed) == target * seconds and not errors)
    net_cpu = final_cpu - before_cpu - idle_cpu_per_second * elapsed
    check("measured CPU time is positive after subtracting idle CPU", net_cpu > 0)
    report = {
        "workload": "GET /api/diagrams, one saved diagram per test account, HTTP loopback",
        "fixture_accounts": len(testers), "vm_model": {"vcpus": 1, "ram_mib": 256},
        "requests": len(observed), "tested_rps": round(len(observed) / elapsed, 2),
        "observed_http_p95_ms": round(observed[math.ceil(0.95 * len(observed)) - 1], 3),
        "cpu_ms_per_request_net_of_idle": round(net_cpu / len(observed) / 1000, 4),
        "sampled_peak_resident_mib": round(max(resident, active_rss, last_rss) / 1048576, 2),
        "errors": len(errors), "saturation_measured": False,
    }
    (ROOT / "artifacts/verification/application-workload-calibration.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report), flush=True)


try:
    secret = secrets.token_hex(32)
    checker = start("checker", CHECKER, "-p", "127.0.0.1::8787", "-e", f"ARCHBOARD_KEYS=qa:{secret}")
    endpoint = f"http://127.0.0.1:{port(checker, 8787)}"
    wait_ready(lambda: request(endpoint + "/v1/health")[0] == 200)
    credentials = {"Authorization": "Bearer " + secret}
    check("Docker checker refuses an unauthenticated lab request",
          request(endpoint + "/v1/check", payload={"diagram": SOLUTION, "lab": LAB})[0] == 401)
    success = request(endpoint + "/v1/check", payload={"diagram": SOLUTION, "lab": LAB}, headers=credentials)
    check("Docker checker runs both lab scenarios from the trusted definition and scores 6/6",
          success[0] == 200 and success[1]["score"] == 6 and success[1]["instances"] == 7)
    forged = json.loads(json.dumps(SOLUTION))
    forged["nodes"][2]["sim"] = {"capacity": 1000000}
    denied = request(endpoint + "/v1/check", payload={"diagram": forged, "lab": LAB}, headers=credentials)
    check("Docker checker rejects a locked capacity override", denied[0] == 200 and not denied[1]["valid"] and denied[1]["score"] == 0)
    structural = {"format": "archboard-rules", "version": 1, "rules": [LAB["checks"][2]]}
    result = request(endpoint + "/v1/check", payload={"diagram": SOLUTION, "ruleset": structural}, headers=credentials)
    check("the same Docker API continues to score a structural ruleset", result[0] == 200 and result[1]["score"] == 1)

    original = create_volume("source")
    restored = create_volume("restore")
    cloud = start("source", CLOUD, "--cpus", "1", "--memory", "256m", "-v", f"{original}:/app/data",
                  "-e", "PUBLIC_URL=http://127.0.0.1:8788/", "-e", "ARCHBOARD_DEV_LOGIN=1")
    wait_ready(lambda: internal_script(cloud, "console.log(JSON.stringify((await fetch('http://127.0.0.1:8788/api/me')).status))") == 200)
    testers = insert_fixture(cloud)
    check("a test account can create and read its diagram in the cloud Docker image", len(testers) == 24 and
          inspect_fixture(cloud, testers[0])["title"] == SOLUTION["title"])
    docker("exec", cloud, "node", "--disable-warning=ExperimentalWarning", "backup.mjs", "/app/data/backup.db")
    duplicate = subprocess.run(["docker", "exec", cloud, "node", "backup.mjs", "/app/data/backup.db"],
                               capture_output=True, timeout=15)
    check("a live SQLite backup verifies and refuses to overwrite an existing snapshot", duplicate.returncode != 0)
    docker("restart", cloud)
    wait_ready(lambda: inspect_fixture(cloud, testers[0])["status"] == 200)
    check("the data volume survives a cloud container restart", inspect_fixture(cloud, testers[0])["title"] == SOLUTION["title"])
    docker("run", "--rm", "-v", f"{original}:/original:ro", "-v", f"{restored}:/app/data", "--entrypoint", "node", CLOUD,
           "-e", "const fs = require('node:fs'); fs.copyFileSync('/original/backup.db', '/app/data/archboard.db', fs.constants.COPYFILE_EXCL)")
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        tls_port = listener.getsockname()[1]
    public = f"https://localhost:{tls_port}"
    release = start("restore", CLOUD, "--cpus", "1", "--memory", "256m", "-p", "127.0.0.1::8788",
                    "-v", f"{restored}:/app/data", "-e", f"PUBLIC_URL={public}/")
    http_port = port(release, 8788)
    wait_ready(lambda: request(f"http://127.0.0.1:{http_port}/api/me")[0] == 200)
    with tls_proxy(http_port, tls_port) as context:
        cookie = testers[0]["cookie"].replace("archboard_session", "__Host-archboard_session", 1)
        address = f"{public}/api/diagrams/{testers[0]['id']}"
        current = request(address, headers={"Cookie": cookie}, context=context)
        check("the backup restores the diagram and its authenticated owner behind localhost HTTPS",
              current[0] == 200 and current[1]["diagram"]["title"] == SOLUTION["title"])
        check("the release image serves the editor and leaves test-account login disabled",
              request(public + "/app/", context=context)[0] == 200
              and request(public + "/api/me", context=context)[1]["dev"] is False
              and request(public + "/auth/dev", payload={"name": "fixture"}, headers={"Origin": public}, context=context)[0] == 404)
        change = {"diagram": {**SOLUTION, "title": "Restored diagram updated over TLS"}, "base": current[1]["version"]}
        check("a wrong origin cannot update the restored diagram",
              request(address, payload=change, method="PUT", headers={"Cookie": cookie, "Origin": "https://other.invalid"}, context=context)[0] == 403)
        updated = request(address, payload=change, method="PUT", headers={"Cookie": cookie, "Origin": public}, context=context)
        check("online saving works over the local HTTPS reverse proxy", updated[0] == 200 and updated[1]["version"] == current[1]["version"] + 1)
    measure(release, http_port, testers)
finally:
    # Only names created above and verified with this invocation's label are eligible for cleanup.
    for name in reversed(CONTAINERS):
        if docker("inspect", "-f", '{{index .Config.Labels "' + LABEL + '"}}', name) == TAG:
            docker("rm", "-f", name)
    for name in reversed(VOLUMES):
        if docker("volume", "inspect", "-f", '{{index .Labels "' + LABEL + '"}}', name) == TAG:
            docker("volume", "rm", name)
