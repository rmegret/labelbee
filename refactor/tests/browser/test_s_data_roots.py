"""ADR 0020: which symlinks the dev webapp follows under /data/ (tests/webapp/serve.py, LABELBEE_DATA_ROOTS).
No browser. Everything is in temporary folders: a copy of serve.py, an allowed extra folder and a forbidden one."""
import http.client
import json
import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.parse
from pathlib import Path

import pytest

SERVE = Path(__file__).resolve().parents[3] / "tests" / "webapp" / "serve.py"


def _tree(tmp):
    web, allowed, extra2, other = tmp / "app" / "tests" / "webapp", tmp / "allowed root", tmp / "allowed2", tmp / "other"
    data = web / "data"
    for d in (data / "plain", data / "_saved", allowed / "sub dir", extra2, other / "dir", tmp / "app" / "labelbee" / "static"):
        d.mkdir(parents=True)
    shutil.copy(SERVE, web / "serve.py")
    (data / "plain" / "a.txt").write_text("plain")
    (data / "_saved" / "1.json").write_text(json.dumps({"id": 1, "data_type": "event"}))
    (allowed / "video file.mp4").write_bytes(b"0123456789")
    (allowed / "sub dir" / "b.txt").write_text("allowed")
    (extra2 / "c.txt").write_text("second")
    (other / "secret.txt").write_text("secret")
    (other / "dir" / "d.txt").write_text("secret")
    (tmp / "app" / "labelbee" / "static" / "s.txt").write_text("static")
    os.symlink(other / "secret.txt", tmp / "app" / "labelbee" / "static" / "out.txt")
    os.symlink(allowed, data / "linked dir")
    os.symlink(allowed / "video file.mp4", data / "linked file.mp4")
    os.symlink(extra2, data / "second")
    os.symlink("plain", data / "inner")
    os.symlink(other, data / "bad_dir")
    os.symlink(other / "secret.txt", data / "bad_file.txt")
    os.symlink(other / "secret.txt", allowed / "back_out.txt")            # a link inside an allowed folder, pointing out
    os.symlink(other / "dir", allowed / "back_out_dir")
    os.symlink(data / "_saved", data / "to_saved")                        # three ways around the _saved block
    os.symlink(data / "_saved" / "1.json", data / "saved_file.json")
    os.symlink(web, allowed / "to_webapp")
    os.symlink(data / "plain" / "a.txt", data / "_saved" / "out_of_saved.txt")
    return web, [allowed, extra2]


class Server:
    def __init__(self, web, log, roots):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        env = {k: v for k, v in os.environ.items() if k != "LABELBEE_DATA_ROOTS"}
        if roots is not None:
            env["LABELBEE_DATA_ROOTS"] = os.pathsep.join(str(r) for r in roots)
        self.log = log
        self.proc = subprocess.Popen([sys.executable, str(web / "serve.py"), "--port", str(self.port), "--quiet"],
                                     stdout=subprocess.DEVNULL, stderr=open(log, "w"), env=env)
        for _ in range(100):
            try:
                self.get("/_dev/status")
                return
            except OSError:
                time.sleep(0.1)
        self.proc.terminate()
        pytest.fail("the dev webapp did not start: " + log.read_text())

    def get(self, path, headers=None):
        """(status, headers, body) of a request sent as written: no normalization of the path"""
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request("GET", path, headers=headers or {})
        r = c.getresponse()
        out = (r.status, dict(r.getheaders()), r.read())
        c.close()
        return out

    def listing(self, rel=""):
        status, _, body = self.get("/api/v1/rawdata/" + rel)
        assert status == 200, (rel, status)
        j = json.loads(body)
        return {f["filename"]: f for f in j["files"]}, {d["filename"]: d for d in j["dirs"]}

    def stop(self):
        self.proc.terminate()
        self.proc.wait(timeout=5)


@pytest.fixture
def servers(tmp_path):
    web, roots = _tree(tmp_path)
    started = []

    def start(with_roots=True):
        s = Server(web, tmp_path / ("log%d.txt" % len(started)), roots if with_roots else None)
        started.append(s)
        return s

    yield start
    for s in started:
        s.stop()


def _quoted(uri):
    return urllib.parse.quote(uri, safe="/%")          # what a browser does with the listing's URIs


def test_s1_links_into_allowed_folders_are_listed_and_served(servers):
    s = servers()
    files, dirs = s.listing()
    assert sorted(files) == ["linked file.mp4"]
    assert sorted(dirs) == ["inner/", "linked dir/", "plain/", "second/"]
    assert files["linked file.mp4"]["download_uri"] == "/data/linked file.mp4"        # the link name, not the target
    assert dirs["linked dir/"]["uri"] == "api/v1/rawdata/linked dir"
    sub_files, sub_dirs = s.listing(_quoted("linked dir"))
    assert sorted(sub_files) == ["video file.mp4"] and sorted(sub_dirs) == ["sub dir/"]   # back_out* and to_webapp omitted
    deep, _ = s.listing(_quoted(sub_dirs["sub dir/"]["uri"][len("api/v1/rawdata/"):]))
    assert s.get(_quoted(deep["b.txt"]["download_uri"]))[2] == b"allowed"
    assert s.get("/data/second/c.txt")[2] == b"second"
    assert s.get("/data/inner/a.txt")[2] == b"plain"
    status, headers, body = s.get(_quoted(files["linked file.mp4"]["download_uri"]), {"Range": "bytes=2-5"})
    assert (status, body, headers["Content-Range"]) == (206, b"2345", "bytes 2-5/10")


def test_s2_without_the_setting_only_the_data_folder_is_allowed(servers):
    s = servers(with_roots=False)
    files, dirs = s.listing()
    assert sorted(files) == [] and sorted(dirs) == ["inner/", "plain/"]
    assert s.get("/data/inner/a.txt")[0] == 200
    for path in ("/data/second/c.txt", "/data/linked%20file.mp4", "/data/linked%20dir/sub%20dir/b.txt"):
        assert s.get(path)[0] == 404, path


def test_s3_blocked_links_are_refused_and_logged(servers):
    s = servers()
    for path in ("/data/bad_file.txt", "/data/bad_dir/secret.txt", "/data/linked%20dir/back_out.txt",
                 "/data/linked%20dir/back_out_dir/d.txt", "/api/v1/rawdata/bad_dir", "/api/v1/rawdata/linked%20dir/back_out_dir"):
        status, _, body = s.get(path)
        assert status == 404 and b"other" not in body, path
    s.listing()
    log = s.log.read_text()
    assert "blocked link /data/bad_file.txt -> " in log and "other/secret.txt" in log and "LABELBEE_DATA_ROOTS" in log
    assert "blocked link /data/bad_dir -> " in log


def test_s4_dot_dot_is_refused_even_where_it_would_stay_inside(servers):
    s = servers()
    for path in ("/data/../serve.py", "/data/plain/../plain/a.txt", "/data/%2e%2e/serve.py", "/data/%2E%2E%2Fserve.py",
                 "/data/plain%2f..%2f..%2fserve.py", "/data/second/../other/secret.txt", "/data/linked%20dir/../other/secret.txt",
                 "/data/%252e%252e/serve.py", "/data/a%00b", "/api/v1/rawdata/..", "/api/v1/rawdata/plain/%2e%2e",
                 "/api/v1/rawdata/second/../other"):
        assert s.get(path)[0] == 404, path


def test_s5_saved_annotations_cannot_be_reached_through_a_link(servers):
    s = servers()
    for path in ("/data/_saved/1.json", "/data/_saved/out_of_saved.txt", "/data/to_saved/1.json", "/data/saved_file.json",
                 "/data/linked%20dir/to_webapp/data/_saved/1.json", "/data/linked%20dir/to_webapp/data/to_saved/1.json",
                 "/api/v1/rawdata/_saved", "/api/v1/rawdata/to_saved"):
        assert s.get(path)[0] == 404, path
    files, dirs = s.listing()
    assert "saved_file.json" not in files and "to_saved/" not in dirs and "_saved/" not in dirs


def test_s6_static_files_keep_their_rule(servers):
    s = servers()
    assert s.get("/s.txt")[2] == b"static"
    assert s.get("/out.txt")[0] == 404
