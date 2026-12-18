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
