import unittest
import ether_local_pipeline as p
import local_text_preview as rt

class PipelineTests(unittest.TestCase):
    def test_three_stages_two_actual_model_ids(self):
        calls=[]
        def chat(model,prompt,instruction,json_mode):
            calls.append((model,prompt,json_mode))
            return ['{"route":"coding","guidance":"Return Python."}',"w * h","w * h"][len(calls)-1]
        self.assertEqual(p.pipeline("area",chat,emit=lambda x:None),"w * h")
        self.assertEqual([x[0] for x in calls],[rt.GENERAL_MODEL,rt.MODEL,rt.GENERAL_MODEL])
        self.assertIn("w * h",calls[-1][1])
    def test_bad_router_fails_closed(self):
        with self.assertRaises(ValueError):
            p.pipeline("hi",lambda *_:'{"route":"shell","guidance":"x"}',emit=lambda x:None)
    def test_invalid_plan_retries_once_same_model(self):
        calls=[]; events=[]
        def chat(model,prompt,instruction,json_mode):
            calls.append((model,json_mode))
            return ['{"route":"coding","route":"explanation","guidance":"x"}','{"route":"coding","guidance":"Check arithmetic."}',"(a+b)/2","(a+b)/2"][len(calls)-1]
        self.assertEqual(p.pipeline("mean",chat,emit=events.append),"(a+b)/2")
        self.assertEqual([x[0] for x in calls],[rt.GENERAL_MODEL,rt.GENERAL_MODEL,rt.MODEL,rt.GENERAL_MODEL])
        self.assertIn("retrying local planner once",events[0])
    def test_explicit_coding_corrects_wrong_valid_route(self):
        calls=[]; events=[]
        def chat(model,*args):
            calls.append(model)
            return ['{"route":"explanation","guidance":"Explain."}',"w*h","w*h"][len(calls)-1]
        self.assertEqual(p.pipeline("Write a Python expression for rectangle area",chat,emit=events.append),"w*h")
        self.assertTrue(any("Route: coding" in x for x in events))
        self.assertEqual(calls,[rt.GENERAL_MODEL,rt.MODEL,rt.GENERAL_MODEL])
    def test_explicit_coding_local_route_after_invalid_retries(self):
        calls=[]; events=[]
        def chat(model,*args):
            calls.append(model)
            return ['{"route":"shell","guidance":"x"}','{"route":"shell","guidance":"x"}',"(a+b)/2","(a+b)/2"][len(calls)-1]
        self.assertEqual(p.pipeline("Write a Python expression for mean",chat,emit=events.append),"(a+b)/2")
        self.assertTrue(any("invalid twice" in x for x in events))
    def test_specialist_failure_no_fallback(self):
        calls=[]
        def chat(model,*args):
            calls.append(model)
            if model==rt.MODEL:
                raise RuntimeError("unavailable")
            return '{"route":"explanation","guidance":"Explain."}'
        with self.assertRaises(RuntimeError):
            p.pipeline("hi",chat,emit=lambda x:None)
        self.assertEqual(calls,[rt.GENERAL_MODEL,rt.MODEL])

if __name__=="__main__":
    unittest.main()
