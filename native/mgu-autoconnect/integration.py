import json, pathlib, socket, subprocess, tempfile, threading
binary = pathlib.Path("build/mgu-autoconnect").resolve()
def run(wifi, expected, accepted=True):
    with tempfile.TemporaryDirectory() as tmp:
        status=pathlib.Path(tmp)/"status.json"; status.write_text(json.dumps({"wifi":wifi}))
        endpoint=str(pathlib.Path(tmp)/"ctl.sock")
        with socket.socket(socket.AF_UNIX) as server:
            server.bind(endpoint); server.listen(); server.settimeout(2)
            got=[]
            def listener():
                try:
                    with server.accept()[0] as conn:
                        got.append(json.loads(conn.makefile("rb").readline()))
                        conn.sendall(json.dumps({"ok":accepted}).encode()+b"\n")
                except TimeoutError: pass
            t=threading.Thread(target=listener); t.start()
            proc=subprocess.run([str(binary),"--once","--status",str(status),"--socket",endpoint],capture_output=True,timeout=5)
            t.join()
            assert got==([expected] if expected else []),(got,expected)
            assert proc.returncode==(0 if accepted else 1),proc.stderr
base={"enabled":True,"backend":"car-supplicant","link":"idle","saved":["Pixel \"Hotspot\" ✅"],"paused":"carplay"}
run(base,{"op":"wifi-connect","ssid":base["saved"][0]})
run(dict(base,link="online"),{"op":"wifi-scan"})
run(dict(base,link="connected"),{"op":"wifi-scan"})
run(dict(base,enabled=False),None)
run(dict(base,link="connecting"),None)
run(dict(base,link="online"),{"op":"wifi-scan"},False)
print("Unix control protocol integration tests passed")
