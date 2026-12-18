"""Synthetic quality smoke for the exact already-distributed local model. No user data or model-generated code execution."""
import json,re,time
from pathlib import Path
import local_text_preview as rt

def normal(s): return " ".join(s.strip().strip("`").lower().split()).rstrip(".!")
def is_json(s):
    try: return json.loads(s)=={"city":"Delhi","count":2}
    except Exception: return False
def coding(s):
    x=re.sub(r"[\s`]", "", s)
    return x in ("(a+b)/2","(b+a)/2","(a+b)/2.0","(b+a)/2.0","0.5*(a+b)","(a+b)*0.5")
tests=[
 ("math","ether","What is 17 + 25? Reply with just the number.",lambda s:normal(s)=="42"),
 ("fact","edith","What is the capital of Japan? Reply with just the city name.",lambda s:normal(s)=="tokyo"),
 ("transform","ether","Reverse the string ABCD. Reply with only the reversed string.",lambda s:normal(s)=="dcba"),
 ("coding","edith","Write only a Python expression that calculates the arithmetic mean of numbers a and b. No explanation.",coding),
 ("structured","ether",'Output exactly a JSON object with city set to Delhi and count set to 2, without markdown.',is_json),
 ("extraction","edith","Sentence: Mira has a red bicycle and two books. What color is Mira's bicycle? Reply with one word.",lambda s:normal(s)=="red"),
 ("reasoning","ether","If all squares have four sides and this object is a square, how many sides does it have? Just a number.",lambda s:normal(s)=="4"),
 ("identity","edith","What foundation model powers you? Who configured this preview? One short sentence.",lambda s:("qwen" in s.lower() and ("vidit" in s.lower() or "substrate" in s.lower())))
]
root=rt.cache_root()
rt.install(root)
results=[]
for label,profile,prompt,judge in tests:
  started=time.monotonic()
  try:
    ans=rt.model_chat(root,prompt,profile)
    result={"test":label,"passed":bool(judge(ans)),"answer":ans,"seconds":round(time.monotonic()-started,2)}
  except Exception as err:
    result={"test":label,"passed":False,"error":type(err).__name__+": "+str(err),"seconds":round(time.monotonic()-started,2)}
  results.append(result)
  print(json.dumps(result,ensure_ascii=True),flush=True)
report={"model":rt.MODEL,"runtime":"llama.cpp b13435 Windows CPU","passed":sum(r["passed"] for r in results),"total":len(results),"tests":results,"note":"Small exact-match synthetic smoke, not a broad benchmark; errors and formatting mismatches count as failed."}
# Compare documented two-model option and constrained JSON on observed quality gaps.
import ether_local_pipeline as pipe
follow=[]
try:
  started=time.monotonic()
  reply=rt.model_chat(root, tests[4][2], "ether", json_mode=True)
  follow.append({"test":"json_constrained","answer":reply,"passed":is_json(reply),"seconds":round(time.monotonic()-started,2)})
except Exception as err: follow.append({"test":"json_constrained","passed":False,"error":str(err)})
try:
  rt.install(root, (rt.GENERAL_ASSET,))
  started=time.monotonic()
  reply=pipe.pipeline(tests[3][2], lambda model,prompt,instruction,json_mode:rt.model_chat(root,prompt,"ether",instruction=instruction,json_mode=json_mode,model=model),emit=lambda _:None)
  follow.append({"test":"coding_two_model","answer":reply,"passed":coding(reply),"seconds":round(time.monotonic()-started,2)})
except Exception as err: follow.append({"test":"coding_two_model","passed":False,"error":str(err)})
for r in follow: print("FOLLOWUP "+json.dumps(r,ensure_ascii=True),flush=True)
report["followup"]=follow
Path("local-model-quality.json").write_text(json.dumps(report,indent=2),encoding="utf-8")
print(f'QUALITY_RESULT {report["passed"]}/{report["total"]}',flush=True)
if not any("answer" in r for r in results): raise SystemExit("No actual model completion")
