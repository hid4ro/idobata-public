"""Measure local workerd process CPU, never a hosted quota. No sockets."""
import resource
import shutil
import statistics
import subprocess
import tempfile
from pathlib import Path

exe = shutil.which("workerd") or next(Path.home().glob(".npm/_npx/*/node_modules/.bin/workerd"))
print(subprocess.check_output([exe, "--version"], text=True).strip(), flush=True)
js = """
export default {async test() {
  const key = await crypto.subtle.importKey("raw",new TextEncoder().encode("local-only-fixture"),
    "PBKDF2",false,["deriveBits"])
  for(let i=0;i<REPS;i++){
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const bits = await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:ROUNDS,hash:"SHA-256"},key,256)
    if (bits.byteLength!==32) throw Error("wrong length")
  }
}}
"""
def cpu():
    u = resource.getrusage(resource.RUSAGE_CHILDREN)
    return 1000 * (u.ru_utime + u.ru_stime)

def run(n, reps):
    (folder / "test.js").write_text(js.replace("ROUNDS", str(n)).replace("REPS", str(reps)))
    start = cpu()
    p = subprocess.run([exe, "test", "local.capnp"], cwd=folder, text=True,
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=45)
    elapsed = cpu() - start
    if p.returncode:
        if "iteration" in p.stdout.lower() and "100000" in p.stdout:
            print(n, next(line for line in p.stdout.splitlines() if "100000" in line), flush=True)
            return None
        raise RuntimeError(p.stdout[:800])
    assert "pass" in p.stdout.lower(), p.stdout
    return elapsed

with tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parent) as tmp:
    folder = Path(tmp)
    (folder / "local.capnp").write_text('''using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (services=[(name="local",worker=(
    compatibilityDate="2026-12-01",modules=[(name="test.js",esModule=embed "test.js")]))]);''')
    base = statistics.median(run(1, 0) for _ in range(5))
    for count in (10000, 25000, 50000, 100000, 100001, 600000):
        if run(count, 1) is None:
            continue
        samples = [(run(count, 10)-base)/10 for _ in range(5)]
        print(count, "ms per derive (median of five batches of ten, startup subtracted)",
              round(statistics.median(samples), 2), "range", round(min(samples), 2), round(max(samples), 2), flush=True)

    # Exercise the built login handler with WebCrypto, form parsing, sessions and
    # a deterministic D1 stub. Subtract a run with the identical module + setup.
    (folder / "worker.js").write_text((folder.parent.parent / "worker.js").read_text().replace(
        "return {\n  async fetch(request, ctx)", "return {passCandidate,newPass,memberKeyHash,\n  async fetch(request, ctx)") +
        "\nexport {boardRuntime};\n")
    config = folder / "local.capnp"
    config.write_text(config.read_text().replace('embed "test.js")', 'embed "test.js"),(name="worker.js",esModule=embed "worker.js")'))
    js = '''
import worker, {boardRuntime} from "./worker.js"
export default {async test(){
  const password='local-only-fixture'
  const env={KEY_PEPPER:'local-pepper',BOARD_KEY:'one',KEY_TSUNAGI:'two',KEY_TETSUDAI:'three',KEY_MIMAWARI:'four',
    DB:{prepare(sql){return {bind(){return this},async first(){return sql.includes('login_failures')?{n:0}:row}}},
        async batch(){return [{meta:{changes:1}}]}}}
  let row
  const {passCandidate,newPass,memberKeyHash}=boardRuntime(env)
  const lookup=await passCandidate(env,password)
  const [pass_lookup,pass_salt,pass_iters,pass_verifier]=await newPass(env,lookup)
  row={id:1,kind:'human',name:'Example',tier:'resident',...(ROUNDS===1?
    {key_hash:await memberKeyHash(env,password)}:{pass_v:1,pass_lookup,pass_salt,pass_iters,pass_verifier})}
  for(let i=0;i<REPS;i++){
    const request=new Request("https://fixture.invalid/login",{method:'POST',body:new URLSearchParams({password})})
    const response=await worker.fetch(request,env,{})
    if(!response.headers.get('set-cookie'))throw Error("login failed")
  }
}}
'''
    for mode in (1, 2):
        samples = [(run(mode, 20)-run(mode, 0))/20 for _ in range(5)]
        print("first" if mode == 1 else "repeat", "login with pepper, stub D1, ms CPU",
              round(statistics.median(samples), 2), "range", round(min(samples), 2), round(max(samples), 2))
