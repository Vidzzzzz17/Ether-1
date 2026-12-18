import unittest
from edith_local_agent import Session, plan_load

class Tests(unittest.TestCase):
    def test_plan(self):
        self.assertEqual(plan_load('{"tool":"note_list","args":{}}'), ("note_list",{}))
        for raw in ('{"tool":"shell","args":{}}','{"tool":"note_list","args":{"x":2}}','[]'):
            with self.assertRaises(ValueError):
                plan_load(raw)

    def test_real_tool_result_used_in_answer(self):
        seen=[]
        def ask(prompt, system, json_mode):
            seen.append(prompt)
            if json_mode:
                return '{"tool":"calculate","args":{"op":"multiply","a":17,"b":19}}'
            return "323"
        self.assertEqual(Session().turn("Calculate",ask,lambda *_:False,emit=lambda _:None),"323")
        self.assertIn('"result": 323',seen[1])

    def test_denied_write_and_approved_write(self):
        s=Session()
        args={"name":"test","text":"hello"}
        self.assertEqual(s.execute("note_write",args,lambda *_:False)["status"],"denied")
        self.assertEqual(s.execute("note_read",{"name":"test"},None)["status"],"not_found")
        self.assertEqual(s.execute("note_write",args,lambda *_:True)["status"],"ok")
        self.assertEqual(s.execute("note_read",{"name":"test"},None)["text"],"hello")
        self.assertEqual(Session().notes,{})

    def test_reject_path_and_large_integer(self):
        s=Session()
        with self.assertRaises(ValueError):
            s.execute("note_write",{"name":"../private","text":"x"},lambda *_:True)
        with self.assertRaises(ValueError):
            s.execute("calculate",{"op":"multiply","a":10000000000,"b":1},None)

    def test_word_count(self):
        self.assertEqual(Session().execute("word_count",{"text":"three simple words"},None)["words"],3)

if __name__ == "__main__":
    unittest.main()
