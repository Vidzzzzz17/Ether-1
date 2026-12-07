import assert from "node:assert/strict";
import test from "node:test";
import { canvasFilename } from "../lib/canvas-export.ts";

test("code and documents export with their declared language", () => {
  assert.equal(canvasFilename({title:"Code draft 1",type:"code",language:"Python3"}),"Code-draft-1.py");
  assert.equal(canvasFilename({title:"Hello.java",type:"code",language:"java"}),"Hello.java");
  assert.equal(canvasFilename({title:"Notes",type:"document",language:"md"}),"Notes.md");
});

test("model-controlled labels cannot produce a path or unknown extension", () => {
  assert.equal(canvasFilename({title:"../../Folder\\evil<script>",type:"code",language:"exe"}),"Folder-evil-script.txt");
  assert.equal(canvasFilename({title:"CON",type:"code",language:"py"}),"ether-01-CON.py");
  assert.equal(canvasFilename({title:"...",type:"text",language:"html"}),"ether-01-artifact.txt");
  assert.equal(canvasFilename({title:"x".repeat(450),type:"code",language:"ts"}),"x".repeat(64)+".ts");
});
